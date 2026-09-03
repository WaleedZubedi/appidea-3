-- App update config. Client reads this on launch to decide whether to show
-- the "please update" modal. Single-row-per-platform table (platform text unique).
--   min_version   → users below this see a HARD (non-dismissible) prompt
--   latest_version → users below this + at or above min see a SOFT prompt
--   message       → optional custom body copy (nullable → use default)
-- Publicly readable; nothing sensitive here.
create table if not exists public.app_config (
  platform text primary key check (platform in ('ios','android','all')),
  min_version text not null,
  latest_version text not null,
  message text,
  updated_at timestamptz not null default now()
);

alter table public.app_config enable row level security;

drop policy if exists "app_config public read" on public.app_config;
create policy "app_config public read" on public.app_config
  for select to anon, authenticated using (true);

-- Seed with current live version so nobody sees a prompt right now.
insert into public.app_config (platform, min_version, latest_version)
values ('all', '1.0.4', '1.0.4')
on conflict (platform) do nothing;
