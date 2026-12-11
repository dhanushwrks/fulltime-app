-- Per-match extra time, plus the tournament roster size (starters + subs).
-- Run once in the Supabase SQL editor. Adding these columns with a constant
-- default is metadata-only on current Postgres.

alter table public.matches
  add column if not exists extra_minutes integer not null default 0;

alter table public.tournaments
  add column if not exists player_count integer not null default 11;

alter table public.tournaments
  add column if not exists sub_count integer not null default 7;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'matches_extra_minutes_range'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_extra_minutes_range check (extra_minutes between 0 and 30);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'tournaments_player_count_range'
      and conrelid = 'public.tournaments'::regclass
  ) then
    alter table public.tournaments
      add constraint tournaments_player_count_range check (player_count between 1 and 11);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'tournaments_sub_count_range'
      and conrelid = 'public.tournaments'::regclass
  ) then
    alter table public.tournaments
      add constraint tournaments_sub_count_range check (sub_count between 0 and 12);
  end if;
end $$;

-- The whistle used to read tournaments.extra_minutes. Copy that onto matches
-- that still have the new default, so a tournament already in extra time keeps it.
update public.matches as match
set extra_minutes = tournament.extra_minutes
from public.tournaments as tournament
where match.tournament_id = tournament.id
  and match.extra_minutes = 0
  and tournament.extra_minutes > 0;
