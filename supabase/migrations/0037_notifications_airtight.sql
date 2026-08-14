-- ============================================================================
-- Airtight re-engagement pushes (applied live as `notifications_airtight_v2`).
--
-- Fixes the false "away 30+ hours" pushes: those counted from the last CARE
-- action (last_seen_at) but the COPY claimed an absolute absence in hours, so a
-- user who opened the app (read a note, sent a gift) without tapping care still
-- got "away 31 hours — come home". The number was the lie.
--
-- New design (confirmed with product):
--   * No quiet hours, no timezone logic anywhere.
--   * AWAY  = 7h+ since last CARE action (last_seen_at), throttled ~1/day.
--             Copy is "{bixi} misses you" — cute, number-free (see functions/notify).
--   * COPARENT = solo users, every 3 days (72h), still-active (seen within 10 days).
--
-- Paired with edge function `notify` v9 and cron job `bixi-notify` (re-enabled).
-- ============================================================================

-- 1) AWAY — return shape changes (drop streak/hours), so drop + recreate.
drop function if exists public.away_nudge_targets();
create function public.away_nudge_targets()
returns table(profile_id uuid, push_token text, bixi_name text)
language plpgsql security definer set search_path = public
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
      and m.last_seen_at is not null
      and now() - m.last_seen_at > interval '7 hours'
      and (m.last_nudged_at is null or m.last_nudged_at < now() - interval '20 hours')
      and not s.dormant
  ),
  claimed as (
    update pair_members m set last_nudged_at = now()
    from cand where m.profile_id = cand.profile_id and m.pair_id = cand.pair_id
    returning cand.profile_id, cand.push_token, cand.bixi_name
  ),
  logged as (
    insert into notif_log(profile_id, type) select claimed.profile_id, 'away' from claimed
  )
  select c.profile_id, c.push_token, c.bixi_name from claimed c;
end;
$$;
revoke execute on function public.away_nudge_targets() from anon, authenticated, public;

-- 2) CO-PARENT — same signature; retune to 72h cadence, drop quiet-hours gate.
create or replace function public.coparent_nudge_targets()
returns table(profile_id uuid, push_token text, bixi_name text)
language plpgsql security definer set search_path = public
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
      and (select count(*) from pair_members mm where mm.pair_id = m.pair_id) = 1
      and m.last_seen_at is not null and m.last_seen_at > now() - interval '10 days'
      and (m.last_coparent_nudge_at is null or m.last_coparent_nudge_at < now() - interval '72 hours')
      and (m.last_nudged_at is null or m.last_nudged_at < now() - interval '6 hours')
  ),
  claimed as (
    update pair_members m set last_coparent_nudge_at = now()
    from cand where m.profile_id = cand.profile_id and m.pair_id = cand.pair_id
    returning cand.profile_id, cand.push_token, cand.bixi_name
  ),
  logged as (
    insert into notif_log(profile_id, type) select claimed.profile_id, 'coparent' from claimed
  )
  select c.profile_id, c.push_token, c.bixi_name from claimed c;
end;
$$;
revoke execute on function public.coparent_nudge_targets() from anon, authenticated, public;

-- ----------------------------------------------------------------------------
-- One-time operational steps run alongside this migration (not idempotent DDL):
--   -- first co-parent wave now: clear throttle for active solo users
--   update pair_members m set last_coparent_nudge_at = null
--   where (select count(*) from pair_members mm where mm.pair_id = m.pair_id) = 1
--     and m.last_seen_at > now() - interval '10 days';
--   -- re-enable the notify cron (was paused after the false-push incident)
--   select cron.alter_job(3, active := true);
-- ----------------------------------------------------------------------------
