-- ============================================================================
-- 0049: functional note-report flow
--
-- Before this: the Report button in the notes UI fired a PostHog event and
-- hid the note LOCALLY on one device only. Nothing persisted, no way for the
-- app owner to see reports. Apple UGC 1.2 gap.
--
-- Now:
--   * notes.hidden_at nullable timestamptz — set once ANY report lands, and
--     the client filters it out of both keepers' views immediately.
--   * note_reports table — one row per report (reporter, note, reason, ts).
--     resolved_at set when the admin decides.
--   * report_note(p_note_id, p_reason) — public RPC any pair member can call.
--     Records + auto-hides. Author can't report their own note.
--   * admin_is() / admin_list_reports() / admin_delete_note(p_note_id) —
--     SECURITY DEFINER, gated by a hardcoded admin uid list (Waleed's
--     personal account for now). Bypasses the pair-scoped RLS so reports
--     from any pair are visible from the admin UI.
--
-- Admin UI: an in-app REPORTS section in AdminPanel.tsx (Waleed's own device).
-- One-tap "delete" removes the note and marks its reports resolved.
-- ============================================================================

-- 1) hide-on-server flag on notes
alter table public.notes
  add column if not exists hidden_at timestamptz;

-- 2) reports table
create table if not exists public.note_reports (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.notes(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolver_id uuid references public.profiles(id) on delete set null,
  action text -- 'deleted' | 'dismissed'
);
create index if not exists note_reports_open_idx
  on public.note_reports (created_at desc)
  where resolved_at is null;
create unique index if not exists note_reports_reporter_once
  on public.note_reports (note_id, reporter_id);

alter table public.note_reports enable row level security;
-- No default read/write policies: writes go through report_note(), reads
-- through admin_list_reports() (both SECURITY DEFINER). Deny by default.

-- 3) admin gate
create or replace function public.admin_is()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select auth.uid() = any (array[
    'b0dea9f7-5111-48bd-9690-144a0f46cb9b' -- waleedzubedi28@gmail.com
  ]::uuid[]);
$$;
revoke execute on function public.admin_is() from anon, public;
grant execute on function public.admin_is() to authenticated;

-- 4) public: file a report + auto-hide the note. Uses SECURITY DEFINER so it
-- can set notes.hidden_at without the reporter needing UPDATE on notes.
create or replace function public.report_note(p_note_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_note notes%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select * into v_note from notes where id = p_note_id;
  if v_note.id is null then raise exception 'note_not_found'; end if;
  if not is_pair_member(v_note.pair_id) then raise exception 'not_a_member'; end if;
  if v_note.author_id = v_uid then raise exception 'cannot_report_own_note'; end if;

  begin
    insert into note_reports (note_id, reporter_id, reason)
      values (p_note_id, v_uid, nullif(trim(coalesce(p_reason, '')), ''));
  exception when unique_violation then
    -- reporter already flagged this note; still make sure it's hidden
    null;
  end;

  if v_note.hidden_at is null then
    update notes set hidden_at = now() where id = p_note_id;
  end if;
end;
$$;
revoke execute on function public.report_note(uuid, text) from anon, public;
grant execute on function public.report_note(uuid, text) to authenticated;

-- 5) admin: list open reports with note text + authors
create or replace function public.admin_list_reports()
returns table(
  report_id uuid,
  note_id uuid,
  note_body text,
  note_created_at timestamptz,
  note_hidden_at timestamptz,
  author_id uuid,
  author_name text,
  reporter_id uuid,
  reporter_name text,
  reason text,
  reported_at timestamptz,
  pair_id uuid,
  bixi_name text
)
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not admin_is() then raise exception 'not_admin'; end if;
  return query
    select r.id, n.id, n.body, n.created_at, n.hidden_at,
           n.author_id, ap.display_name,
           r.reporter_id, rp.display_name,
           r.reason, r.created_at,
           n.pair_id, p.bixi_name
      from note_reports r
      join notes n     on n.id = r.note_id
      join pairs p     on p.id = n.pair_id
      join profiles ap on ap.id = n.author_id
      join profiles rp on rp.id = r.reporter_id
     where r.resolved_at is null
     order by r.created_at desc;
end;
$$;
revoke execute on function public.admin_list_reports() from anon, public;
grant execute on function public.admin_list_reports() to authenticated;

-- 6) admin: hard-delete the note + mark all its reports resolved
create or replace function public.admin_delete_note(p_note_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_uid uuid := auth.uid();
begin
  if not admin_is() then raise exception 'not_admin'; end if;
  update note_reports
     set resolved_at = now(), resolver_id = v_uid, action = 'deleted'
   where note_id = p_note_id and resolved_at is null;
  delete from notes where id = p_note_id;
end;
$$;
revoke execute on function public.admin_delete_note(uuid) from anon, public;
grant execute on function public.admin_delete_note(uuid) to authenticated;

-- 7) admin: dismiss a report (keeps the note) — for false alarms
create or replace function public.admin_dismiss_report(p_report_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_uid uuid := auth.uid();
begin
  if not admin_is() then raise exception 'not_admin'; end if;
  update note_reports
     set resolved_at = now(), resolver_id = v_uid, action = 'dismissed'
   where id = p_report_id and resolved_at is null;
  -- if this was the ONLY open report on the note, un-hide it
  update notes n
     set hidden_at = null
   where n.id = (select note_id from note_reports where id = p_report_id)
     and n.hidden_at is not null
     and not exists (
       select 1 from note_reports r2
        where r2.note_id = n.id and r2.resolved_at is null
     );
end;
$$;
revoke execute on function public.admin_dismiss_report(uuid) from anon, public;
grant execute on function public.admin_dismiss_report(uuid) to authenticated;
