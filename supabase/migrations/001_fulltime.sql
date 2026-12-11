-- Fulltime scoring schema. Viewers (anon and signed-in) can read.
-- Only admins, marked in app_metadata.role, can write.

create table public.tournaments (
  id bigint generated always as identity primary key,
  name text not null,
  half_minutes integer not null default 45,
  extra_minutes integer not null default 0,
  rounds integer not null default 1,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint tournaments_name_len check (char_length(btrim(name)) between 1 and 80),
  constraint tournaments_half_minutes_range check (half_minutes between 1 and 45),
  constraint tournaments_extra_minutes_range check (extra_minutes between 0 and 30),
  constraint tournaments_rounds_range check (rounds between 1 and 8)
);

create table public.teams (
  id bigint generated always as identity primary key,
  tournament_id bigint not null references public.tournaments (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint teams_name_len check (char_length(btrim(name)) between 1 and 60),
  constraint teams_name_unique unique (tournament_id, name)
);

create index teams_tournament_id_idx on public.teams (tournament_id);

create table public.players (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams (id) on delete cascade,
  name text not null,
  shirt_number integer,
  created_at timestamptz not null default now(),
  constraint players_name_len check (char_length(btrim(name)) between 1 and 60),
  constraint players_shirt_range check (shirt_number is null or shirt_number between 1 and 99),
  constraint players_shirt_unique unique (team_id, shirt_number)
);

create index players_team_id_idx on public.players (team_id);

create table public.matches (
  id bigint generated always as identity primary key,
  tournament_id bigint not null references public.tournaments (id) on delete cascade,
  round integer not null,
  home_team_id bigint not null references public.teams (id) on delete cascade,
  away_team_id bigint not null references public.teams (id) on delete cascade,
  status text not null default 'scheduled',
  started_at timestamptz,
  phase_started_at timestamptz,
  created_at timestamptz not null default now(),
  constraint matches_round_positive check (round >= 1),
  constraint matches_distinct_teams check (home_team_id <> away_team_id),
  constraint matches_status_known check (
    status in (
      'scheduled',
      'first_half',
      'halftime',
      'second_half',
      'extra_first',
      'extra_halftime',
      'extra_second',
      'finished'
    )
  )
);

create index matches_tournament_id_idx on public.matches (tournament_id);
create index matches_home_team_id_idx on public.matches (home_team_id);
create index matches_away_team_id_idx on public.matches (away_team_id);

create table public.match_events (
  id bigint generated always as identity primary key,
  match_id bigint not null references public.matches (id) on delete cascade,
  player_id bigint not null references public.players (id) on delete restrict,
  team_id bigint not null references public.teams (id) on delete cascade,
  kind text not null,
  minute integer,
  created_at timestamptz not null default now(),
  constraint match_events_kind_known check (kind in ('goal', 'yellow', 'red')),
  constraint match_events_minute_range check (minute is null or minute between 0 and 150)
);

create index match_events_match_id_idx on public.match_events (match_id);
create index match_events_player_id_idx on public.match_events (player_id);
create index match_events_team_id_idx on public.match_events (team_id);
create index match_events_player_kind_idx on public.match_events (player_id, kind);

create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin',
    false
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

alter table public.tournaments enable row level security;
alter table public.teams enable row level security;
alter table public.players enable row level security;
alter table public.matches enable row level security;
alter table public.match_events enable row level security;

create policy tournaments_select on public.tournaments
  for select to anon, authenticated
  using (true);

create policy tournaments_insert on public.tournaments
  for insert to authenticated
  with check ((select public.is_admin()));

create policy tournaments_update on public.tournaments
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy tournaments_delete on public.tournaments
  for delete to authenticated
  using ((select public.is_admin()));

create policy teams_select on public.teams
  for select to anon, authenticated
  using (true);

create policy teams_insert on public.teams
  for insert to authenticated
  with check ((select public.is_admin()));

create policy teams_update on public.teams
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy teams_delete on public.teams
  for delete to authenticated
  using ((select public.is_admin()));

create policy players_select on public.players
  for select to anon, authenticated
  using (true);

create policy players_insert on public.players
  for insert to authenticated
  with check ((select public.is_admin()));

create policy players_update on public.players
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy players_delete on public.players
  for delete to authenticated
  using ((select public.is_admin()));

create policy matches_select on public.matches
  for select to anon, authenticated
  using (true);

create policy matches_insert on public.matches
  for insert to authenticated
  with check ((select public.is_admin()));

create policy matches_update on public.matches
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy matches_delete on public.matches
  for delete to authenticated
  using ((select public.is_admin()));

create policy match_events_select on public.match_events
  for select to anon, authenticated
  using (true);

create policy match_events_insert on public.match_events
  for insert to authenticated
  with check ((select public.is_admin()));

create policy match_events_update on public.match_events
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy match_events_delete on public.match_events
  for delete to authenticated
  using ((select public.is_admin()));

grant select on public.tournaments, public.teams, public.players, public.matches, public.match_events
  to anon, authenticated;

grant insert, update, delete on public.tournaments, public.teams, public.players, public.matches, public.match_events
  to authenticated;

grant select, insert, update, delete on public.tournaments, public.teams, public.players, public.matches, public.match_events
  to service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'matches'
    ) then
      alter publication supabase_realtime add table public.matches;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'match_events'
    ) then
      alter publication supabase_realtime add table public.match_events;
    end if;
  end if;
end $$;
