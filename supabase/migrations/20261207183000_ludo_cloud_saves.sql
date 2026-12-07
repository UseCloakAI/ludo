-- Cloud saves: one row per (account, slot). A slot is Ludo's settings ('ludo'), a game's save (its id), or the
-- account's library ('library'). Clients never touch the table: the `account` edge function (service role)
-- reads it and writes through ludo_save_put, which only lands a write made against the current revision
-- (or a forced one), so two computers can't silently overwrite each other. The overwritten copy stays in `prev`.
create table public.saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot text not null check (slot ~ '^[a-z0-9-]{1,32}$'),
  data jsonb not null,
  rev int not null default 1,
  device text not null default '' check (char_length(device) <= 80),
  updated_at timestamptz not null default now(),
  prev jsonb,
  prev_at timestamptz,
  primary key (user_id, slot)
);
alter table public.saves enable row level security;   -- no policies: service role only
revoke all on public.saves from anon, authenticated;

-- Write a slot. p_base = the revision the client last saw (0: it saw none); null forces the write.
-- Returns o_ok = false with the cloud's revision when the cloud has moved on.
create or replace function public.ludo_save_put(p_user uuid, p_slot text, p_data jsonb, p_base int, p_device text)
returns table (o_ok boolean, o_rev int, o_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare cur public.saves;
begin
  select * into cur from public.saves s where s.user_id = p_user and s.slot = p_slot for update;
  if not found then
    if p_base is not null and p_base <> 0 then return query select false, 0, null::timestamptz; return; end if;
    if (select count(*) from public.saves s where s.user_id = p_user) >= 32 then raise exception 'too many save slots'; end if;
    insert into public.saves (user_id, slot, data, device) values (p_user, p_slot, p_data, left(coalesce(p_device, ''), 80))
    on conflict do nothing;
    if not found then return query select false, 1, now(); return; end if;   -- another computer got there first
    return query select true, 1, now(); return;
  end if;
  if p_base is not null and p_base <> cur.rev then return query select false, cur.rev, cur.updated_at; return; end if;
  update public.saves s set data = p_data, rev = cur.rev + 1, device = left(coalesce(p_device, ''), 80), updated_at = now(),
    prev = cur.data, prev_at = cur.updated_at
  where s.user_id = p_user and s.slot = p_slot;
  return query select true, cur.rev + 1, now();
end $$;
revoke execute on function public.ludo_save_put(uuid, text, jsonb, int, text) from public, anon, authenticated;
