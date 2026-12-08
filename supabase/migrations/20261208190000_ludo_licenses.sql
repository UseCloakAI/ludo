-- Game licenses: a game listed in `products` is only delivered to accounts holding a license for it.
-- Builds live in the private `games` storage bucket (uploaded by each game repo's CI, never public):
--   games/<id>/ludo.json          the current build's manifest (files: path -> [size, sha256])
--   games/<id>/blobs/<sha256>     each file, named by its hash (unchanged files are never re-uploaded)
-- The `account` edge function (service role) checks the license and hands out short-lived signed links
-- for the blobs. Clients never touch these tables or the bucket directly.
create table public.products (
  game_id text primary key check (game_id ~ '^[a-z0-9-]{1,32}$'),
  title text not null,
  price_cents int not null default 0 check (price_cents >= 0),   -- 0 = free: "Get" adds the license
  currency text not null default 'usd',
  active boolean not null default true,                         -- false: no new licenses (owners keep theirs)
  created_at timestamptz not null default now()
);
create table public.licenses (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null references public.products(game_id),
  source text not null check (source in ('free', 'purchase', 'grant')),
  ref text,                                                     -- payment / grant reference
  granted_by uuid,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, game_id)
);
alter table public.products enable row level security;   -- no policies: service role only
alter table public.licenses enable row level security;
revoke all on public.products, public.licenses from anon, authenticated;

insert into public.products (game_id, title, price_cents) values ('vela-keys', 'The Vela Keys', 0)
on conflict do nothing;

-- Private bucket for game builds: no storage policies, so only the service role (and the S3 keys the game
-- repos' CI uses) can read or write it. 50 MB per file.
insert into storage.buckets (id, name, public, file_size_limit)
values ('games', 'games', false, 52428800)
on conflict (id) do nothing;
