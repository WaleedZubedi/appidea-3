-- ============================================================================
-- 0048: "care ready" push nudge
--
-- Fires when a user has ALL 3 care categories off cooldown (feed + water + any
-- bond action) — the server only tracks category-level timestamps
-- (last_feed_at, last_water_at, last_pet_at), so "> 2 actions unlocked" from
-- the server's angle = all 3 categories stale beyond the client cooldown (3h).
--
-- Throttled to at most once per 20h per keeper, further gated by last_nudged_at
-- so a keeper doesn't get an away + care_ready one after the other. Skips
-- dormant Bixis (those get the "fading" flow), skips inactive keepers (>7d
-- silent — they get away nudges first).
--
-- Copy lives in the `notify` edge function (v10+); this migration only wires
-- the target selection + throttle.
-- ============================================================================

alter table public.pair_members
  add column if not exists last_care_ready_nudge_at timestamptz;

create or replace function public.care_ready_targets()
returns table(profile_id uuid, push_token text, bixi_name text)
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  return query
  with cand as (
    select m.profile_id, m.pair_id, pr.push_token, p.bixi_name
    from pair_members m
    join profiles pr  on pr.id = m.profile_id
    join pairs p      on p.id = m.pair_id
    join bixi_state s on s.pair_id = m.pair_id
    where pr.push_token like 'ExponentPushToken%'
      and not s.dormant
      -- keeper is active enough to be worth pinging (opened the app recently)
      and m.last_seen_at is not null
      and m.last_seen_at > now() - interval '7 days'
      -- all 3 categories are past the 3h client cooldown
      and (m.last_feed_at  is null or m.last_feed_at  < now() - interval '3 hours')
      and (m.last_water_at is null or m.last_water_at < now() - interval '3 hours')
      and (m.last_pet_at   is null or m.last_pet_at   < now() - interval '3 hours')
      -- throttle: at most once per 20h for this specific nudge
      and (m.last_care_ready_nudge_at is null
           or m.last_care_ready_nudge_at < now() - interval '20 hours')
      -- and don't stack on top of an away/coparent ping in the last 6h
      and (m.last_nudged_at is null or m.last_nudged_at < now() - interval '6 hours')
  ),
  claimed as (
    update pair_members m
       set last_care_ready_nudge_at = now(),
           last_nudged_at = now()
    from cand
    where m.profile_id = cand.profile_id and m.pair_id = cand.pair_id
    returning cand.profile_id, cand.push_token, cand.bixi_name
  ),
  logged as (
    insert into notif_log(profile_id, type)
    select claimed.profile_id, 'care_ready' from claimed
  )
  select c.profile_id, c.push_token, c.bixi_name from claimed c;
end;
$$;
revoke execute on function public.care_ready_targets() from anon, authenticated, public;
