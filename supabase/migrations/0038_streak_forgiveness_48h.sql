-- ============================================================================
-- Streak forgiveness. The streak now survives up to 48h without a keeper action
-- (was 30h) — a silent "one missed day is forgiven" so a good streak doesn't
-- shatter over a single busy day. ONLY the streak-death window changes; the
-- increment logic (>=20h cycle + both-keepers-current, in apply_care) is untouched,
-- so streaks can't inflate. Client mirror: STREAK_BREAK display in (tabs)/index.tsx
-- (the heart) also uses 48h. Applied live as `streak_forgiveness_48h`.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.recompute_pair(p_pair uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k jsonb := _bixi_const(); st bixi_state%rowtype;
        v_members int; v_paired boolean; v_hours numeric; v_neglect_h numeric;
        v_last_seen timestamptz; v_starved boolean; v_some_absent boolean; v_daily_lapsed boolean;
        v_pair_seen timestamptz; v_bixi text;
begin
  if auth.uid() is not null and not is_pair_member(p_pair) then raise exception 'not_a_member'; end if;
  select * into st from bixi_state where pair_id = p_pair for update;
  if st.pair_id is null then return; end if;
  select count(*) into v_members from pair_members where pair_id = p_pair;
  v_paired := v_members >= 2;

  v_hours := extract(epoch from (now() - st.vitals_updated_at)) / 3600.0;
  if v_hours > 0 then
    update bixi_state set
      feed  = greatest(0, feed  - (k->>'feed_decay')::numeric  * v_hours / 24.0),
      water = greatest(0, water - (k->>'water_decay')::numeric * v_hours / 24.0),
      vitals_updated_at = now()
      where pair_id = p_pair;
    select max(last_seen_at) into v_pair_seen from pair_members where pair_id = p_pair;
    v_pair_seen := coalesce(v_pair_seen, (select hatched_at from pairs where id = p_pair));
    if v_pair_seen is not null and now() - v_pair_seen > interval '24 hours' then
      update pair_members set bond = greatest(0, bond - (k->>'bond_decay')::numeric * v_hours / 24.0)
        where pair_id = p_pair;
    end if;
  end if;

  perform _recompute_wellbeing(p_pair);
  select * into st from bixi_state where pair_id = p_pair;

  -- wake from dormancy once he's been fed & watered back up
  if st.dormant and st.feed >= (k->>'revive_vital')::numeric and st.water >= (k->>'revive_vital')::numeric then
    update bixi_state set dormant = false, revive_pending = '{}', updated_at = now() where pair_id = p_pair;
    st.dormant := false;
  end if;

  select max(last_seen_at) into v_last_seen from pair_members where pair_id = p_pair;
  v_last_seen := coalesce(v_last_seen, (select hatched_at from pairs where id = p_pair));
  v_neglect_h := extract(epoch from (now() - coalesce(v_last_seen, now()))) / 3600.0;
  v_starved := st.feed < (k->>'starved_at')::numeric and st.water < (k->>'starved_at')::numeric;
  select bool_or(last_seen_at is null or now() - last_seen_at > make_interval(hours => (k->>'sad_hours')::int))
    into v_some_absent from pair_members where pair_id = p_pair;

  if not st.dormant and v_starved and (
       (not v_paired and v_neglect_h > (k->>'dormant_solo_h')::numeric)
    or (v_paired and v_some_absent)
  ) then
    update bixi_state set dormant = true, updated_at = now(),
      revive_pending = case when v_paired
        then (select array_agg(profile_id) from pair_members where pair_id = p_pair) else '{}' end
      where pair_id = p_pair;
    -- push: Bixi just went dormant (fires once, on the transition)
    select coalesce(bixi_name,'Bixi') into v_bixi from pairs where id = p_pair;
    perform send_push(
      (select array_agg(profile_id) from pair_members where pair_id = p_pair),
      v_bixi,
      v_bixi || ' has gone dormant 😴 feed and water him to wake him',
      jsonb_build_object('type','dormant')
    );
  end if;

  if st.streak > 0 then
    -- streak forgiveness: dies after 48h with NO action from a keeper (was 30h) —
    -- one missed day is silently forgiven so a good streak doesn't shatter over a
    -- single busy day.
    select bool_or(now() - coalesce(last_seen_at, joined_at) > interval '48 hours')
      into v_daily_lapsed from pair_members where pair_id = p_pair;
    if v_daily_lapsed then update bixi_state set streak = 0, updated_at = now() where pair_id = p_pair; end if;
  end if;
end; $function$;
