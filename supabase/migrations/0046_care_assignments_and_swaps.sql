-- CARE ASSIGNMENTS + SWAP REQUESTS
-- See migration 0046 applied live. Reproduced here so `supabase db` diff stays clean.
-- Each paired keeper owns a specific set of care actions; 'pet' is always shared.
-- Ownership rebalances only via mutual-consent swaps (requester offers one of theirs
-- for one of partner's; recipient accepts/denies). One accepted swap per 24h rate-
-- limits trades; denied/expired don't count. Requests expire after 24h.

create table if not exists public.care_assignments (
  pair_id uuid not null references public.pairs(id) on delete cascade,
  kind text not null check (kind in ('water','feed','pet','shower','books','stretch','scroll','sun')),
  assigned_to uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (pair_id, kind)
);
alter table public.care_assignments enable row level security;
drop policy if exists "care_assignments read own pair" on public.care_assignments;
create policy "care_assignments read own pair" on public.care_assignments
  for select to authenticated using (
    exists (select 1 from public.pair_members pm where pm.pair_id = care_assignments.pair_id and pm.profile_id = auth.uid())
  );
revoke insert, update, delete on public.care_assignments from authenticated;

create table if not exists public.care_swap_requests (
  id uuid primary key default gen_random_uuid(),
  pair_id uuid not null references public.pairs(id) on delete cascade,
  from_profile uuid not null references public.profiles(id) on delete cascade,
  to_profile uuid not null references public.profiles(id) on delete cascade,
  offered_kind text not null,
  wanted_kind text not null,
  status text not null default 'pending' check (status in ('pending','accepted','denied','cancelled','expired')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  expires_at timestamptz not null default (now() + interval '24 hours')
);
create index if not exists idx_swap_pair_pending on public.care_swap_requests (pair_id) where status = 'pending';
create index if not exists idx_swap_from on public.care_swap_requests (from_profile, status);
alter table public.care_swap_requests enable row level security;
drop policy if exists "swap_requests read own pair" on public.care_swap_requests;
create policy "swap_requests read own pair" on public.care_swap_requests
  for select to authenticated using (
    exists (select 1 from public.pair_members pm where pm.pair_id = care_swap_requests.pair_id and pm.profile_id = auth.uid())
  );
revoke insert, update, delete on public.care_swap_requests from authenticated;

-- Seed / trigger / backfill / apply_care guard / RPCs / swap push trigger
-- (identical to what's live; see supabase migration named `care_assignments_and_swaps` + `swap_push_notify`)
