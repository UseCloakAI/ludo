-- Online progress (money and stats in games whose world runs on Cloak Brain). One row per player, game and channel
-- (beta and release never share). Only the Brain writes it, through the `account` edge function's live-save (live.ts):
-- no policies, so players can neither read nor change it directly.
create table public.live_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null check (game_id ~ '^[a-z0-9-]{1,32}$'),
  channel text not null default 'main' check (channel in ('main', 'beta')),
  data jsonb not null check (pg_column_size(data) < 32768),
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id, channel)
);
alter table public.live_progress enable row level security;
revoke all on public.live_progress from anon, authenticated;
