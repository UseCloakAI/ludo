-- Announcements: system-wide messages from Ludo's admins, shown to every player (guests too) as a notice.
-- Anyone can read live ones; only the `account` edge function (service role) writes, and it only does so
-- for a caller listed in ludo_private.admins. Admin is tied to the account id, not the username, so a
-- deleted-and-recreated "weston" is not an admin.

create table ludo_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('owner', 'admin')),
  created_at timestamptz not null default now()
);
insert into ludo_private.admins (user_id, role)
select id, 'owner' from public.profiles where username = 'weston'
on conflict do nothing;

create table public.announcements (
  id bigint generated always as identity primary key,
  severity text not null check (severity in ('info', 'general', 'critical')),
  title text not null check (char_length(title) between 1 and 80),
  body text not null default '' check (char_length(body) <= 500),
  author uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  withdrawn boolean not null default false
);
create index announcements_live on public.announcements (created_at desc) where not withdrawn;

alter table public.announcements enable row level security;
-- Players read only live announcements from the last 14 days. No insert / update / delete policies:
-- writes only through the edge function.
create policy "announcements: read live" on public.announcements for select to anon, authenticated
  using (not withdrawn and created_at > now() - interval '14 days' and (expires_at is null or expires_at > now()));
revoke all on public.announcements from anon, authenticated;
grant select (id, severity, title, body, created_at, expires_at) on public.announcements to anon, authenticated;

create or replace function public.ludo_is_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from ludo_private.admins where user_id = p_user)
$$;
revoke execute on function public.ludo_is_admin(uuid) from public, anon, authenticated;
grant execute on function public.ludo_is_admin(uuid) to service_role;

-- Private tables: RLS on, no policies (the API can't reach the schema anyway; this is belt and braces).
alter table ludo_private.security_answers enable row level security;
alter table ludo_private.lockouts enable row level security;
alter table ludo_private.admins enable row level security;
