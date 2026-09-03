-- Google OAuth sign-in was failing at hatch with a generic "check your connection"
-- error. Root cause: linking Google to a pre-existing email account (or any
-- ancient account created before the handle_new_user trigger existed) left the
-- user with NO row in public.profiles. create_bixi then tripped the FK from
-- pair_members.profile_id -> profiles.id and threw a generic error.
--
-- Fix: backfill missing profiles, and make create_bixi self-heal for any
-- future account that ends up in the same state.

-- Backfill: any auth.users missing a profiles row gets one, using their metadata
-- (or email prefix) as the display_name.
insert into public.profiles (id, display_name)
select u.id,
       coalesce(u.raw_user_meta_data->>'name',
                u.raw_user_meta_data->>'full_name',
                split_part(u.email, '@', 1))
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- Self-heal in create_bixi: turn a hard FK failure into a smooth "just works" hatch.
create or replace function public.create_bixi(p_name text, p_kind text, p_paired boolean)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_pair uuid; v_uid uuid := auth.uid(); v_email text; v_name text;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;

  if not exists (select 1 from public.profiles where id = v_uid) then
    select email, coalesce(raw_user_meta_data->>'name', raw_user_meta_data->>'full_name', split_part(email, '@', 1))
      into v_email, v_name
      from auth.users where id = v_uid;
    insert into public.profiles (id, display_name)
      values (v_uid, coalesce(v_name, 'Keeper'))
      on conflict (id) do nothing;
  end if;

  if exists (select 1 from pair_members where profile_id = v_uid) then raise exception 'already_has_bixi'; end if;
  insert into pairs (bixi_name, relationship_kind, created_by, hatched_at)
    values (coalesce(nullif(trim(p_name), ''), 'Bixi'), nullif(p_kind, ''), v_uid, now())
    returning id into v_pair;
  insert into pair_members (pair_id, profile_id, role, last_seen_at)
    values (v_pair, v_uid, 'keeper', now());
  insert into milestones (pair_id, kind, detail) values (v_pair, 'hatch', 'Day 001');
  perform _recompute_wellbeing(v_pair);
  return v_pair;
end;
$function$;
