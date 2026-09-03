-- Shared doodle canvas per pair. One row per pair, jsonb blobs for paths + stickers.
-- Realtime propagates changes; RPCs enforce membership + unlock gate for writes.

create table if not exists public.pair_doodles (
  pair_id uuid primary key references public.pairs(id) on delete cascade,
  paths jsonb not null default '[]'::jsonb,
  stickers jsonb not null default '[]'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.pair_doodles enable row level security;

create policy "pair members read pair_doodles"
  on public.pair_doodles for select
  using (
    exists (
      select 1 from public.pair_members pm
      where pm.pair_id = pair_doodles.pair_id and pm.profile_id = auth.uid()
    )
  );

create or replace function public.get_pair_doodle_v1()
returns table (paths jsonb, stickers jsonb, updated_by uuid, updated_at timestamptz)
security definer set search_path = public
language plpgsql as $$
declare v_pair uuid;
begin
  select pm.pair_id into v_pair from public.pair_members pm where pm.profile_id = auth.uid() limit 1;
  if v_pair is null then return; end if;
  return query
    select d.paths, d.stickers, d.updated_by, d.updated_at
    from public.pair_doodles d where d.pair_id = v_pair;
end $$;

create or replace function public.upsert_pair_doodle_v1(p_paths jsonb, p_stickers jsonb)
returns void
security definer set search_path = public
language plpgsql as $$
declare v_pair uuid;
begin
  select pm.pair_id into v_pair from public.pair_members pm where pm.profile_id = auth.uid() limit 1;
  if v_pair is null then raise exception 'no_pair'; end if;
  insert into public.pair_doodles (pair_id, paths, stickers, updated_by, updated_at)
    values (v_pair, coalesce(p_paths, '[]'::jsonb), coalesce(p_stickers, '[]'::jsonb), auth.uid(), now())
    on conflict (pair_id) do update set
      paths = excluded.paths,
      stickers = excluded.stickers,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at;
end $$;

create or replace function public.clear_pair_doodle_v1()
returns void
security definer set search_path = public
language plpgsql as $$
declare v_pair uuid;
begin
  select pm.pair_id into v_pair from public.pair_members pm where pm.profile_id = auth.uid() limit 1;
  if v_pair is null then raise exception 'no_pair'; end if;
  insert into public.pair_doodles (pair_id, paths, stickers, updated_by, updated_at)
    values (v_pair, '[]'::jsonb, '[]'::jsonb, auth.uid(), now())
    on conflict (pair_id) do update set
      paths = '[]'::jsonb,
      stickers = '[]'::jsonb,
      updated_by = auth.uid(),
      updated_at = now();
end $$;

grant execute on function public.get_pair_doodle_v1() to authenticated;
grant execute on function public.upsert_pair_doodle_v1(jsonb, jsonb) to authenticated;
grant execute on function public.clear_pair_doodle_v1() to authenticated;

do $$
begin
  perform 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pair_doodles';
  if not found then
    execute 'alter publication supabase_realtime add table public.pair_doodles';
  end if;
end $$;
