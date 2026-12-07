-- Profile: presence (last seen + who may see it) and play time per game, for the account's profile page.
-- Clients never touch these: the `account` edge function (service role) reads and writes them.
alter table public.profiles
  add column if not exists last_seen timestamptz,                                  -- bumped by the signed-in client's slow poll
  add column if not exists social_online boolean not null default true;            -- friends can see when you're online

create table if not exists public.playtime (
  user_id uuid not null references auth.users(id) on delete cascade,
  game text not null check (game ~ '^[a-z0-9-]{1,32}$'),
  seconds bigint not null default 0 check (seconds >= 0),
  plays int not null default 0 check (plays >= 0),
  last_played timestamptz not null default now(),
  primary key (user_id, game)
);
alter table public.playtime enable row level security;   -- no policies: service role only
revoke all on public.playtime from anon, authenticated;

-- Add a report of play time (the function clamps each report).
create or replace function public.ludo_playtime_add(p_user uuid, p_game text, p_secs int, p_play boolean) returns void
language sql security definer set search_path = '' as $$
  insert into public.playtime as t (user_id, game, seconds, plays, last_played)
  values (p_user, p_game, greatest(0, p_secs), case when p_play then 1 else 0 end, now())
  on conflict (user_id, game) do update set seconds = t.seconds + greatest(0, p_secs),
    plays = t.plays + case when p_play then 1 else 0 end, last_played = now()
$$;
revoke execute on function public.ludo_playtime_add(uuid, text, int, boolean) from public, anon, authenticated;
grant execute on function public.ludo_playtime_add(uuid, text, int, boolean) to service_role;
