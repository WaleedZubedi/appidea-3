-- ============================================================================
-- Win-back targeting (one-shot re-engagement of lapsed-but-reachable users).
-- Paired with edge function `admin-winback`. Lapsed = last real activity
-- (care OR note OR gift) is 24h–14d ago, not dormant, has a push token.
-- Claims each (last_nudged_at = now) so re-invoking sends 0 and the away cron's
-- 20h throttle won't double-hit them the same day. Applied live as `winback_targets`.
-- ============================================================================
create or replace function public.winback_targets()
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
      and greatest(
            m.last_seen_at,
            (select max(created_at) from notes where author_id = m.profile_id),
            (select max(created_at) from hugs  where from_profile = m.profile_id)
          ) between now() - interval '14 days' and now() - interval '24 hours'
      and (m.last_nudged_at is null or m.last_nudged_at < now() - interval '20 hours')
  ),
  claimed as (
    update pair_members m set last_nudged_at = now()
    from cand where m.profile_id = cand.profile_id and m.pair_id = cand.pair_id
    returning cand.profile_id, cand.push_token, cand.bixi_name
  ),
  logged as (
    insert into notif_log(profile_id, type) select claimed.profile_id, 'winback' from claimed
  )
  select c.profile_id, c.push_token, c.bixi_name from claimed c;
end;
$$;
revoke execute on function public.winback_targets() from anon, authenticated, public;
