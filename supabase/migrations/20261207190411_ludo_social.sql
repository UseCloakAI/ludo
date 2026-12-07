-- Social: username search, direct messages, disappearing snaps, block / report / moderation.
-- Clients never touch these tables: the `account` edge function (service role) does every read and write and
-- enforces who may message whom, blocks, mutes and rate limits. RLS is on with no policies (service role only).
-- Snap images live in the private `snaps` storage bucket (10 MB cap, JPEG/WebP only). A snap is opened once:
-- the function serves the bytes and the file is purged shortly after (kept only if the viewer reports it).

alter table public.profiles
  add column if not exists social_find boolean not null default true,              -- shows up in username search
  add column if not exists social_dm text not null default 'everyone'
    check (social_dm in ('everyone', 'known', 'nobody'));                          -- who can start a chat

-- Snaps (one row per image). state: pending (slot reserved, upload not confirmed) -> sent -> viewed (file purged
-- at purge_at) -> gone; or expired (never opened in time); held (reported: kept for moderators).
create table public.snaps (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references auth.users(id) on delete cascade,
  recipient uuid not null references auth.users(id) on delete cascade,
  state text not null default 'pending' check (state in ('pending', 'sent', 'viewed', 'gone', 'expired', 'held')),
  bytes int check (bytes between 1 and 10485760),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  viewed_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  purge_at timestamptz
);
create index snaps_active on public.snaps (sender) where state in ('pending', 'sent');
create index snaps_sweep on public.snaps (state, expires_at);

create table public.dm_messages (
  id bigint generated always as identity primary key,
  sender uuid not null references auth.users(id) on delete cascade,
  recipient uuid not null references auth.users(id) on delete cascade,
  body text check (char_length(body) between 1 and 500),
  snap_id uuid references public.snaps(id) on delete set null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  removed boolean not null default false,
  check (sender <> recipient)
);
create index dm_in on public.dm_messages (recipient, created_at desc);
create index dm_out on public.dm_messages (sender, created_at desc);
create index dm_unread on public.dm_messages (recipient) where read_at is null;

create table public.social_blocks (
  blocker uuid not null references auth.users(id) on delete cascade,
  blocked uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);
create index social_blocks_rev on public.social_blocks (blocked);

create table public.social_reports (
  id bigint generated always as identity primary key,
  reporter uuid references auth.users(id) on delete set null,
  target uuid references auth.users(id) on delete set null,
  target_name text not null default '',
  reason text not null check (reason in ('bullying', 'inappropriate', 'spam', 'scam', 'other')),
  note text not null default '' check (char_length(note) <= 300),
  message_id bigint,
  message_body text,                 -- a copy, so removal or deletion doesn't erase the evidence
  snap_id uuid,
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  action text,
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index social_reports_open on public.social_reports (created_at) where status = 'open';

alter table public.snaps enable row level security;
alter table public.dm_messages enable row level security;
alter table public.social_blocks enable row level security;
alter table public.social_reports enable row level security;
revoke all on public.snaps, public.dm_messages, public.social_blocks, public.social_reports from anon, authenticated;

-- Mutes / bans from moderators (until null = permanent)
create table ludo_private.social_bans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  until timestamptz,
  reason text not null default '',
  by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Fixed-window rate limits
create table ludo_private.rate (
  user_id uuid not null,
  kind text not null,
  win timestamptz not null,
  n int not null default 0,
  primary key (user_id, kind, win)
);

-- Count one action; false when the window's limit is already used up.
create or replace function public.ludo_rate(p_user uuid, p_kind text, p_max int, p_secs int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_secs) * p_secs); c int;
begin
  insert into ludo_private.rate as r (user_id, kind, win, n) values (p_user, p_kind, w, 1)
  on conflict (user_id, kind, win) do update set n = r.n + 1 returning n into c;
  return c <= p_max;
end $$;

-- Reserve a snap slot: at most p_max unopened (pending or sent, not expired) per sender. Serialised per sender.
create or replace function public.ludo_snap_reserve(p_sender uuid, p_recipient uuid, p_max int, p_bytes int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c int; sid uuid;
begin
  perform pg_advisory_xact_lock(hashtext('snap:' || p_sender::text));
  select count(*) into c from public.snaps
  where sender = p_sender and expires_at > now()
    and (state = 'sent' or (state = 'pending' and created_at > now() - interval '15 minutes'));
  if c >= p_max then return null; end if;
  insert into public.snaps (sender, recipient, bytes) values (p_sender, p_recipient, p_bytes) returning id into sid;
  return sid;
end $$;

create or replace function public.ludo_social_ban(p_user uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select coalesce(until, 'infinity'::timestamptz) from ludo_private.social_bans
  where user_id = p_user and (until is null or until > now())
$$;

create or replace function public.ludo_social_mute(p_user uuid, p_until timestamptz, p_reason text, p_by uuid) returns void
language sql security definer set search_path = '' as $$
  insert into ludo_private.social_bans (user_id, until, reason, by) values (p_user, p_until, left(coalesce(p_reason, ''), 200), p_by)
  on conflict (user_id) do update set until = excluded.until, reason = excluded.reason, by = excluded.by, created_at = now()
$$;

create or replace function public.ludo_social_unmute(p_user uuid) returns void
language sql security definer set search_path = '' as $$ delete from ludo_private.social_bans where user_id = p_user $$;

create or replace function public.ludo_rate_sweep() returns void
language sql security definer set search_path = '' as $$ delete from ludo_private.rate where win < now() - interval '2 days' $$;

revoke execute on function public.ludo_rate(uuid, text, int, int), public.ludo_snap_reserve(uuid, uuid, int, int),
  public.ludo_social_ban(uuid), public.ludo_social_mute(uuid, timestamptz, text, uuid), public.ludo_social_unmute(uuid),
  public.ludo_rate_sweep() from public, anon, authenticated;
grant execute on function public.ludo_rate(uuid, text, int, int), public.ludo_snap_reserve(uuid, uuid, int, int),
  public.ludo_social_ban(uuid), public.ludo_social_mute(uuid, timestamptz, text, uuid), public.ludo_social_unmute(uuid),
  public.ludo_rate_sweep() to service_role;

-- Private bucket for snap images: 10 MB cap, images only, no storage policies (service role + signed upload URLs).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('snaps', 'snaps', false, 10485760, array['image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['image/jpeg', 'image/webp'];
