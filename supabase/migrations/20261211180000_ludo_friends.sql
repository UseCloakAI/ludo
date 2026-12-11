-- Friends, on purpose: a player sends a request, the other accepts or declines, and only an accepted pair is friends.
-- One row per pair (lo < hi, so A→B and B→A are the same row). A decline is kept for 7 days so the same player
-- can't ask again straight away; the `account` edge function enforces that, blocks and rate limits.
-- Clients never touch this table: the edge function (service role) reads and writes it.
create table if not exists public.social_friends (
  lo uuid not null references auth.users(id) on delete cascade,
  hi uuid not null references auth.users(id) on delete cascade,
  requester uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  primary key (lo, hi),
  check (lo < hi),
  check (requester = lo or requester = hi)
);
create index if not exists social_friends_hi on public.social_friends (hi);
alter table public.social_friends enable row level security;   -- no policies: service role only
revoke all on public.social_friends from anon, authenticated;
