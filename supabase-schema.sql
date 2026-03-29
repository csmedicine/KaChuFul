create extension if not exists pgcrypto;

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  join_code text not null unique,
  created_by uuid not null,
  status text not null default 'lobby' check (status in ('lobby', 'bidding', 'revealed', 'scoring', 'finished')),
  current_round_index integer not null default 0,
  total_rounds integer not null default 10,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  display_name text not null,
  auth_user_id uuid not null,
  joined_at timestamptz not null default timezone('utc', now()),
  unique (game_id, auth_user_id)
);

create table if not exists public.bets (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  round_index integer not null,
  player_id uuid not null references public.players(id) on delete cascade,
  bid integer not null check (bid >= 0 and bid <= 13),
  submitted_at timestamptz not null default timezone('utc', now()),
  unique (game_id, round_index, player_id)
);

create table if not exists public.round_results (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  round_index integer not null,
  player_id uuid not null references public.players(id) on delete cascade,
  won integer not null check (won >= 0 and won <= 13),
  score integer not null check (score >= 0),
  recorded_at timestamptz not null default timezone('utc', now()),
  unique (game_id, round_index, player_id)
);

alter table public.games enable row level security;
alter table public.players enable row level security;
alter table public.bets enable row level security;
alter table public.round_results enable row level security;

drop policy if exists "games are readable" on public.games;
create policy "games are readable"
on public.games
for select
to anon, authenticated
using (true);

drop policy if exists "hosts create games" on public.games;
create policy "hosts create games"
on public.games
for insert
to anon, authenticated
with check (created_by = auth.uid());

drop policy if exists "hosts update their games" on public.games;
create policy "hosts update their games"
on public.games
for update
to anon, authenticated
using (created_by = auth.uid())
with check (created_by = auth.uid());

drop policy if exists "players are readable" on public.players;
create policy "players are readable"
on public.players
for select
to anon, authenticated
using (true);

drop policy if exists "players join as themselves" on public.players;
create policy "players join as themselves"
on public.players
for insert
to anon, authenticated
with check (auth_user_id = auth.uid());

drop policy if exists "players update themselves" on public.players;
create policy "players update themselves"
on public.players
for update
to anon, authenticated
using (auth_user_id = auth.uid())
with check (auth_user_id = auth.uid());

drop policy if exists "host reads bets" on public.bets;
create policy "host reads bets"
on public.bets
for select
to anon, authenticated
using (
  exists (
    select 1
    from public.games g
    where g.id = bets.game_id
      and g.created_by = auth.uid()
  )
);

drop policy if exists "players read revealed bets or their own" on public.bets;
create policy "players read revealed bets or their own"
on public.bets
for select
to anon, authenticated
using (
  exists (
    select 1
    from public.players p
    where p.id = bets.player_id
      and p.auth_user_id = auth.uid()
  )
  or exists (
    select 1
    from public.games g
    where g.id = bets.game_id
      and g.status <> 'bidding'
  )
);

drop policy if exists "players submit own bets" on public.bets;
create policy "players submit own bets"
on public.bets
for insert
to anon, authenticated
with check (
  exists (
    select 1
    from public.players p
    where p.id = bets.player_id
      and p.game_id = bets.game_id
      and p.auth_user_id = auth.uid()
  )
);

drop policy if exists "players update own bets" on public.bets;
create policy "players update own bets"
on public.bets
for update
to anon, authenticated
using (
  exists (
    select 1
    from public.players p
    where p.id = bets.player_id
      and p.game_id = bets.game_id
      and p.auth_user_id = auth.uid()
  )
)
with check (
  exists (
    select 1
    from public.players p
    where p.id = bets.player_id
      and p.game_id = bets.game_id
      and p.auth_user_id = auth.uid()
  )
);

drop policy if exists "results are readable" on public.round_results;
create policy "results are readable"
on public.round_results
for select
to anon, authenticated
using (true);

drop policy if exists "host records results" on public.round_results;
create policy "host records results"
on public.round_results
for insert
to anon, authenticated
with check (
  exists (
    select 1
    from public.games g
    where g.id = round_results.game_id
      and g.created_by = auth.uid()
  )
);

drop policy if exists "host updates results" on public.round_results;
create policy "host updates results"
on public.round_results
for update
to anon, authenticated
using (
  exists (
    select 1
    from public.games g
    where g.id = round_results.game_id
      and g.created_by = auth.uid()
  )
)
with check (
  exists (
    select 1
    from public.games g
    where g.id = round_results.game_id
      and g.created_by = auth.uid()
  )
);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'games'
  ) then
    alter publication supabase_realtime add table public.games;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'players'
  ) then
    alter publication supabase_realtime add table public.players;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'bets'
  ) then
    alter publication supabase_realtime add table public.bets;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'round_results'
  ) then
    alter publication supabase_realtime add table public.round_results;
  end if;
end $$;
