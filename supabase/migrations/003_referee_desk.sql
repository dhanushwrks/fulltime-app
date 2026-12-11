-- Referee desk: pause the clock, abandon a match, substitutions, and second yellows.
-- The substitution limit is tournaments.sub_count from 002_match_extra_and_roster.sql
-- (default 7). Starters are tournaments.player_count (default 11).
-- Run this in the Supabase SQL editor after that roster migration.

alter table public.matches
  add column if not exists paused_at timestamptz;

alter table public.matches
  add column if not exists home_xi bigint[];

alter table public.matches
  add column if not exists away_xi bigint[];

alter table public.match_events
  add column if not exists replacement_player_id bigint;

create index if not exists match_events_replacement_player_id_idx
  on public.match_events (replacement_player_id);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'match_events_replacement_player_id_fkey'
      and conrelid = 'public.match_events'::regclass
  ) then
    alter table public.match_events
      add constraint match_events_replacement_player_id_fkey
      foreign key (replacement_player_id) references public.players (id) on delete restrict;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'match_events_substitution_shape'
      and conrelid = 'public.match_events'::regclass
  ) then
    alter table public.match_events
      add constraint match_events_substitution_shape check (
        (
          kind = 'substitution'
          and replacement_player_id is not null
          and replacement_player_id <> player_id
        )
        or (kind <> 'substitution' and replacement_player_id is null)
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'matches_home_xi_size'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_home_xi_size check (
        home_xi is null or cardinality(home_xi) between 1 and 11
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'matches_away_xi_size'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_away_xi_size check (
        away_xi is null or cardinality(away_xi) between 1 and 11
      );
  end if;
end $$;

alter table public.matches drop constraint if exists matches_status_known;

alter table public.matches
  add constraint matches_status_known check (
    status in (
      'scheduled',
      'first_half',
      'halftime',
      'second_half',
      'extra_first',
      'extra_halftime',
      'extra_second',
      'finished',
      'abandoned'
    )
  );

alter table public.match_events drop constraint if exists match_events_kind_known;

alter table public.match_events
  add constraint match_events_kind_known check (
    kind in ('goal', 'yellow', 'red', 'second_yellow', 'substitution')
  );
