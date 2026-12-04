create extension if not exists pgcrypto with schema extensions;

-- Public profile: one per account. Clients can read only their own row; all writes go through the
-- `account` edge function (service role).
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,16}$'),
  display_name text not null check (char_length(display_name) between 1 and 24),
  has_email boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "profiles: read own" on public.profiles for select to authenticated using ((select auth.uid()) = id);
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

-- Private: never exposed through the API.
create schema if not exists ludo_private;
revoke all on schema ludo_private from public, anon, authenticated;

create table ludo_private.security_answers (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot smallint not null check (slot between 1 and 3),
  question text not null,
  answer_hash text not null,
  primary key (user_id, slot)
);
create table ludo_private.lockouts (
  username text not null,
  kind text not null check (kind in ('login', 'answers')),
  fails int not null default 0,
  locked_until timestamptz,
  primary key (username, kind)
);

create or replace function ludo_private.norm(t text) returns text language sql immutable set search_path = '' as
$$ select lower(regexp_replace(btrim(coalesce(t, '')), '\s+', ' ', 'g')) $$;

-- Is this username locked out for this kind of attempt? Returns when the lock ends, or null.
create or replace function public.ludo_locked(p_username text, p_kind text) returns timestamptz
language sql security definer set search_path = '' as $$
  select locked_until from ludo_private.lockouts
  where username = lower(p_username) and kind = p_kind and locked_until > now()
$$;

-- Record an attempt: success clears the count, a failure counts and locks after p_max.
create or replace function public.ludo_attempt(p_username text, p_kind text, p_ok boolean, p_max int, p_minutes int) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare r ludo_private.lockouts;
begin
  if p_ok then
    delete from ludo_private.lockouts where username = lower(p_username) and kind = p_kind;
    return null;
  end if;
  insert into ludo_private.lockouts as l (username, kind, fails) values (lower(p_username), p_kind, 1)
  on conflict (username, kind) do update
    set fails = case when l.locked_until is not null and l.locked_until <= now() then 1 else l.fails + 1 end,
        locked_until = case when l.locked_until is not null and l.locked_until <= now() then null else l.locked_until end
  returning * into r;
  if r.fails >= p_max then
    update ludo_private.lockouts set locked_until = now() + make_interval(mins => p_minutes), fails = 0
    where username = r.username and kind = p_kind returning * into r;
  end if;
  return r.locked_until;
end $$;

create or replace function public.ludo_set_answers(p_user uuid, p_questions text[], p_answers text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare i int;
begin
  if array_length(p_questions, 1) is distinct from array_length(p_answers, 1) or coalesce(array_length(p_questions, 1), 0) not between 2 and 3 then
    raise exception 'need 2 or 3 questions';
  end if;
  delete from ludo_private.security_answers where user_id = p_user;
  for i in 1 .. array_length(p_questions, 1) loop
    if char_length(ludo_private.norm(p_answers[i])) < 2 then raise exception 'answer too short'; end if;
    insert into ludo_private.security_answers (user_id, slot, question, answer_hash)
    values (p_user, i, p_questions[i], extensions.crypt(ludo_private.norm(p_answers[i]), extensions.gen_salt('bf', 10)));
  end loop;
end $$;

create or replace function public.ludo_questions(p_username text) returns text[]
language sql security definer set search_path = '' as $$
  select array_agg(a.question order by a.slot)
  from ludo_private.security_answers a join public.profiles p on p.id = a.user_id
  where p.username = lower(p_username)
$$;

-- Check every answer (with lockout). Returns the user id when all match.
create or replace function public.ludo_check_answers(p_username text, p_answers text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid; n int; good int; lock timestamptz;
begin
  lock := public.ludo_locked(p_username, 'answers');
  if lock is not null then return jsonb_build_object('ok', false, 'locked_until', lock); end if;
  select id into uid from public.profiles where username = lower(p_username);
  select count(*), count(*) filter (where a.answer_hash = extensions.crypt(ludo_private.norm(p_answers[a.slot]), a.answer_hash))
    into n, good from ludo_private.security_answers a where a.user_id = uid;
  if uid is null or n = 0 or good <> n then
    lock := public.ludo_attempt(p_username, 'answers', false, 5, 30);
    return jsonb_build_object('ok', false, 'locked_until', lock);
  end if;
  perform public.ludo_attempt(p_username, 'answers', true, 5, 30);
  return jsonb_build_object('ok', true, 'user_id', uid);
end $$;

-- Only the server (service role) may call these.
revoke execute on function public.ludo_locked(text, text), public.ludo_attempt(text, text, boolean, int, int),
  public.ludo_set_answers(uuid, text[], text[]), public.ludo_questions(text), public.ludo_check_answers(text, text[])
  from public, anon, authenticated;
grant execute on function public.ludo_locked(text, text), public.ludo_attempt(text, text, boolean, int, int),
  public.ludo_set_answers(uuid, text[], text[]), public.ludo_questions(text), public.ludo_check_answers(text, text[])
  to service_role;
grant usage on schema ludo_private to service_role;
