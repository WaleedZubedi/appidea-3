-- ============================================================================
-- 0047: per-action mood model
--
-- User-facing rules (Waleed spec, 2026-08-24):
--   * 8 care actions (feed, water, books, scroll, pet, shower, stretch, sun)
--     each own an independent bar 0..12.5 "mood contribution".
--   * mood = sum of all 8 bars, capped 0..100. Each rail button's ring visually
--     shows v * 8 (i.e. 12.5 mood -> ring reads 100%).
--   * every tap adds +0.2 mood to that action (its v goes up by 0.2 up to 12.5).
--   * per-action cooldown grows linearly with v: 1h at empty -> 6h at full.
--   * gentle decay: 0.15 mood/day per action (~total 1.2/day, matches old feel).
--   * hello/hug/other non-rail kinds: preserved side effects (streak, bond,
--     dialog, gift push) but do NOT touch care_levels; is_daily gives +1.0 mood
--     as a small daily reward, split evenly across the 8 bars (+0.125 each).
--
-- Data model: bixi_state.care_levels jsonb keyed by kind:
--   { "feed": {"v": 3.2, "at": "2026-08-24T..."}, ... 8 keys ... }
--
-- Backwards compat: feed/water columns and pair_members.bond stay. Old client
-- reads bixi_state.mood exactly as before (server continues to maintain it),
-- so pre-OTA users won't crash; they'll just see the new mood values.
-- ============================================================================

-- --- 1. schema -------------------------------------------------------------
alter table public.bixi_state
  add column if not exists care_levels jsonb not null default '{}'::jsonb;

-- --- 2. constants (extends _bixi_const) ------------------------------------
create or replace function public._bixi_const()
returns jsonb
language sql
immutable
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'gain_daily', 2, 'gain_perm', 1,
    'sad_hours', 24, 'dormant_solo_h', 48, 'dormant_paired_h', 24,
    'window_h', 24, 'ceil_solo', 70, 'ceil_paired', 100,
    'secret_at', 80, 'dance_at', 90, 'graduation', 100,
    'feed_refill', 1, 'water_refill', 1,
    'feed_decay', 2, 'water_decay', 2,
    'vital_cooldown_h', 1, 'pet_cooldown_h', 1,
    'bond_daily', 5, 'bond_pet', 1, 'bond_decay', 2, 'bond_absence_penalty', 2,
    'bond_max', 100, 'both_here_bump', 1,
    'w_feed', 0.30, 'w_water', 0.30, 'w_bond', 0.40,
    'starved_at', 15, 'revive_vital', 25,
    'hatch_vital', 60, 'bloom_vital', 70, 'bond_start', 20,
    -- new: per-action mood model
    'care_kinds',        jsonb_build_array('feed','water','books','scroll','pet','shower','stretch','sun'),
    'care_gain',         0.2,   -- +mood per tap
    'care_cap',          12.5,  -- max v per action (8 * 12.5 = 100 mood)
    'care_cd_min_h',     1.0,   -- cooldown at v=0
    'care_cd_max_h',     6.0,   -- cooldown at v=cap
    'care_decay_per_day', 0.15, -- per action, total ~1.2/day across 8
    'care_daily_bonus',  1.0    -- is_daily bump split evenly across 8 (0.125 each)
  );
$function$;

-- --- 3. decay helper -------------------------------------------------------
-- Returns a decayed copy of care_levels evaluated at `p_now`. Each action's v
-- drops by care_decay_per_day * hours_since_at / 24, clamped to 0. If `at` is
-- missing we treat now as the last-update time (no decay for freshly-seeded).
create or replace function public._decay_care(p_levels jsonb, p_now timestamptz)
returns jsonb
language plpgsql
immutable
set search_path to 'public'
as $$
declare
  k jsonb := _bixi_const();
  kinds jsonb := k->'care_kinds';
  decay_per_day numeric := (k->>'care_decay_per_day')::numeric;
  out_j jsonb := '{}'::jsonb;
  kind text;
  entry jsonb;
  v_num numeric;
  at_ts timestamptz;
  h numeric;
  new_v numeric;
begin
  for kind in select jsonb_array_elements_text(kinds) loop
    entry := coalesce(p_levels->kind, jsonb_build_object('v', 0, 'at', p_now));
    v_num := coalesce((entry->>'v')::numeric, 0);
    begin
      at_ts := (entry->>'at')::timestamptz;
    exception when others then
      at_ts := p_now;
    end;
    if at_ts is null then at_ts := p_now; end if;
    h := greatest(0, extract(epoch from (p_now - at_ts)) / 3600.0);
    new_v := greatest(0, v_num - decay_per_day * h / 24.0);
    out_j := out_j || jsonb_build_object(kind, jsonb_build_object('v', round(new_v::numeric, 3), 'at', at_ts));
  end loop;
  return out_j;
end;
$$;

-- --- 4. cooldown helper ----------------------------------------------------
-- Returns the seconds remaining on the graduated cooldown for a given action.
-- 0 (or negative) means it's tappable. Uses the DECAYED v (i.e., pass v that
-- has already been decayed to `p_now`).
create or replace function public._care_cd_seconds(p_v numeric, p_at timestamptz, p_now timestamptz)
returns numeric
language plpgsql
immutable
set search_path to 'public'
as $$
declare
  k jsonb := _bixi_const();
  cap numeric := (k->>'care_cap')::numeric;
  cd_min_h numeric := (k->>'care_cd_min_h')::numeric;
  cd_max_h numeric := (k->>'care_cd_max_h')::numeric;
  frac numeric;
  window_h numeric;
  elapsed_h numeric;
begin
  if p_at is null then return 0; end if;
  frac := least(1.0, greatest(0, p_v / cap));
  window_h := cd_min_h + (cd_max_h - cd_min_h) * frac;
  elapsed_h := extract(epoch from (p_now - p_at)) / 3600.0;
  return greatest(0, (window_h - elapsed_h) * 3600.0);
end;
$$;

-- --- 5. mood recompute -----------------------------------------------------
-- New formula: mood = sum(care_levels[k].v) across 8 kinds, capped by ceiling.
-- Legacy feed/water/bond stay in schema but no longer contribute directly.
create or replace function public._recompute_wellbeing(p_pair uuid)
returns numeric
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  k jsonb := _bixi_const();
  st bixi_state%rowtype;
  v_members int;
  v_ceiling numeric;
  v_total numeric := 0;
  v_secret boolean;
  v_dance boolean;
  kind text;
  levels jsonb;
begin
  select * into st from bixi_state where pair_id = p_pair for update;
  if st.pair_id is null then return null; end if;

  -- keep bond shared for legacy readers (settings, banners) - harmless.
  update pair_members set bond = sub.mx
    from (select max(bond) as mx from pair_members where pair_id = p_pair) sub
    where pair_id = p_pair and bond is distinct from sub.mx;

  select count(*) into v_members from pair_members where pair_id = p_pair;
  v_ceiling := case when v_members >= 2 or st.ever_reached_100
                    then (k->>'ceil_paired')::numeric else (k->>'ceil_solo')::numeric end;

  -- decay-then-sum each of the 8 bars
  levels := _decay_care(coalesce(st.care_levels, '{}'::jsonb), now());
  for kind in select jsonb_array_elements_text(k->'care_kinds') loop
    v_total := v_total + coalesce((levels->kind->>'v')::numeric, 0);
  end loop;

  v_total := round(v_total::numeric, 1);
  v_total := greatest(0, least(v_ceiling, v_total));
  v_secret := v_total >= (k->>'secret_at')::numeric and not ('secret1' = any(st.unlocked_secrets));
  v_dance  := v_total >= (k->>'dance_at')::numeric  and not ('dance'   = any(st.unlocked_secrets));

  if v_total = st.mood and not v_secret and not v_dance
     and levels = st.care_levels then
    return v_total;
  end if;

  update bixi_state set
    mood = v_total,
    mood_updated_at = now(),
    updated_at = now(),
    care_levels = levels,
    unlocked_secrets = (select array(select distinct unnest(
        unlocked_secrets
        || case when v_secret then array['secret1'] else array[]::text[] end
        || case when v_dance  then array['dance']   else array[]::text[] end)))
    where pair_id = p_pair;
  return v_total;
end;
$function$;

-- --- 6. apply_care rewrite -------------------------------------------------
create or replace function public.apply_care(p_pair uuid, p_kind text, p_is_daily boolean, p_client_action_id text, p_note text)
returns bixi_state
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  k jsonb := _bixi_const();
  v_uid uuid := auth.uid();
  v_members int;
  v_paired boolean;
  v_inserted boolean := true;
  st bixi_state%rowtype;
  v_old_seen timestamptz;
  v_all_current boolean;
  v_new_cycle boolean;
  v_streak int;
  v_stage text;
  v_owner uuid;
  v_has_assignment boolean;
  v_kinds jsonb := k->'care_kinds';
  v_is_care boolean;
  v_levels jsonb;
  v_entry jsonb;
  v_v numeric;
  v_at timestamptz;
  v_cd_left numeric;
  v_gain numeric := (k->>'care_gain')::numeric;
  v_cap numeric := (k->>'care_cap')::numeric;
  v_bonus numeric;
  kind_iter text;
  v_e jsonb;
begin
  if not is_pair_member(p_pair) then raise exception 'not_a_member'; end if;

  select true, assigned_to into v_has_assignment, v_owner
    from care_assignments where pair_id = p_pair and kind = p_kind;
  if v_has_assignment and v_owner is not null and v_owner <> v_uid then
    raise exception 'not_your_task';
  end if;

  v_is_care := v_kinds ? p_kind;

  -- per-action graduated cooldown (only for the 8 rail kinds)
  if v_is_care then
    select care_levels into v_levels from bixi_state where pair_id = p_pair;
    v_levels := _decay_care(coalesce(v_levels, '{}'::jsonb), now());
    v_entry := coalesce(v_levels->p_kind, jsonb_build_object('v', 0, 'at', now()));
    v_v := coalesce((v_entry->>'v')::numeric, 0);
    begin v_at := (v_entry->>'at')::timestamptz; exception when others then v_at := now(); end;
    v_cd_left := _care_cd_seconds(v_v, v_at, now());
    if v_cd_left > 0 then
      raise exception 'cooldown_active' using detail = v_cd_left::text;
    end if;
  end if;

  begin
    insert into care_events (pair_id, profile_id, kind, is_daily, client_action_id, note)
      values (p_pair, v_uid, p_kind, coalesce(p_is_daily,false), p_client_action_id, nullif(p_note,''));
  exception when unique_violation then v_inserted := false;
  end;

  select last_seen_at into v_old_seen
    from pair_members where pair_id = p_pair and profile_id = v_uid;
  select count(*) into v_members from pair_members where pair_id = p_pair;
  v_paired := v_members >= 2;
  update pair_members set last_seen_at = now()
    where pair_id = p_pair and profile_id = v_uid;

  select * into st from bixi_state where pair_id = p_pair for update;
  if not v_inserted then return st; end if;

  if v_paired and v_old_seen is not null
     and now() - v_old_seen > make_interval(hours => (k->>'sad_hours')::int) then
    update pair_members set bond = greatest(0, bond - (k->>'bond_absence_penalty')::numeric)
      where pair_id = p_pair;
  end if;

  -- streak logic (unchanged behavior)
  v_streak := st.streak;
  select bool_and(last_seen_at is not null and last_seen_at > coalesce(st.last_streak_day_at, to_timestamp(0)))
    into v_all_current from pair_members where pair_id = p_pair;
  v_new_cycle := st.last_streak_day_at is null or now() - st.last_streak_day_at > interval '20 hours';
  if (not v_paired or v_all_current) and v_new_cycle then
    v_streak := st.streak + 1;
    update bixi_state set streak = v_streak, best_streak = greatest(best_streak, v_streak),
      total_care_days = total_care_days + 1, last_streak_day_at = now()
      where pair_id = p_pair;
  end if;

  -- APPLY THE TAP: bump this action's v by care_gain (up to care_cap).
  if v_is_care then
    v_levels := _decay_care(coalesce(st.care_levels, '{}'::jsonb), now());
    v_entry := coalesce(v_levels->p_kind, jsonb_build_object('v', 0, 'at', now()));
    v_v := least(v_cap, coalesce((v_entry->>'v')::numeric, 0) + v_gain);
    v_levels := v_levels || jsonb_build_object(p_kind, jsonb_build_object('v', round(v_v::numeric, 3), 'at', now()));

    -- daily bonus: split care_daily_bonus evenly across 8 kinds
    if coalesce(p_is_daily, false) then
      v_bonus := (k->>'care_daily_bonus')::numeric / jsonb_array_length(v_kinds);
      for kind_iter in select jsonb_array_elements_text(v_kinds) loop
        v_e := coalesce(v_levels->kind_iter, jsonb_build_object('v', 0, 'at', now()));
        v_levels := v_levels || jsonb_build_object(kind_iter, jsonb_build_object(
          'v', round(least(v_cap, coalesce((v_e->>'v')::numeric, 0) + v_bonus)::numeric, 3),
          'at', coalesce((v_e->>'at')::timestamptz, now())
        ));
      end loop;
    end if;

    update bixi_state set care_levels = v_levels where pair_id = p_pair;
  end if;

  -- legacy meter updates preserved (feed/water/bond) so old readers stay happy
  if p_kind = 'feed' then
    update bixi_state set feed = least(100, feed + (k->>'feed_refill')::numeric) where pair_id = p_pair;
    update pair_members set last_feed_at = now() where pair_id = p_pair and profile_id = v_uid;
  elsif p_kind = 'water' then
    update bixi_state set water = least(100, water + (k->>'water_refill')::numeric) where pair_id = p_pair;
    update pair_members set last_water_at = now() where pair_id = p_pair and profile_id = v_uid;
  else
    update pair_members set bond = least((k->>'bond_max')::numeric, bond + (k->>'bond_pet')::numeric)
      where pair_id = p_pair;
    update pair_members set last_pet_at = now() where pair_id = p_pair and profile_id = v_uid;
  end if;

  select streak into v_streak from bixi_state where pair_id = p_pair;
  v_stage := _stage_for(v_streak, v_paired);
  if _stage_idx(v_stage) > _stage_idx(st.growth_stage) then
    update bixi_state set growth_stage = v_stage,
      has_companion = has_companion or v_stage = 'fullbloom',
      unlocked_secrets = case when v_stage = 'fullbloom'
        then (select array(select distinct unnest(unlocked_secrets || array['companion'])))
        else unlocked_secrets end
      where pair_id = p_pair;
    insert into milestones (pair_id, kind, detail) values (p_pair, 'growth', v_stage);
  end if;
  if v_streak >= (k->>'graduation')::int and v_paired then
    update bixi_state set ever_reached_100 = true where pair_id = p_pair;
  end if;

  perform _recompute_wellbeing(p_pair);
  select * into st from bixi_state where pair_id = p_pair;
  return st;
end;
$function$;

-- --- 7. backfill existing rows --------------------------------------------
-- For each bixi_state, seed care_levels by mapping current legacy meters:
--   feed action  = feed / 100 * cap  (at = vitals_updated_at)
--   water action = water / 100 * cap (at = vitals_updated_at)
--   each of 6 bond actions = max(bond)/100 * cap (at = vitals_updated_at)
-- This preserves each user's current mood roughly (their sum should ~= old mood).
do $$
declare
  k jsonb := _bixi_const();
  cap numeric := (k->>'care_cap')::numeric;
  r record;
  seed jsonb;
  bond_avg numeric;
  at_ts timestamptz;
  bond_kind text;
begin
  for r in select pair_id, feed, water, vitals_updated_at from bixi_state where care_levels = '{}'::jsonb loop
    at_ts := coalesce(r.vitals_updated_at, now());
    select coalesce(max(bond), 0) into bond_avg from pair_members where pair_id = r.pair_id;
    seed := jsonb_build_object(
      'feed',  jsonb_build_object('v', round((coalesce(r.feed,0)/100.0 * cap)::numeric, 3),  'at', at_ts),
      'water', jsonb_build_object('v', round((coalesce(r.water,0)/100.0 * cap)::numeric, 3), 'at', at_ts)
    );
    for bond_kind in select unnest(array['books','scroll','pet','shower','stretch','sun']) loop
      seed := seed || jsonb_build_object(bond_kind, jsonb_build_object(
        'v', round((coalesce(bond_avg,0)/100.0 * cap)::numeric, 3),
        'at', at_ts
      ));
    end loop;
    update bixi_state set care_levels = seed where pair_id = r.pair_id;
    perform _recompute_wellbeing(r.pair_id);
  end loop;
end;
$$;
