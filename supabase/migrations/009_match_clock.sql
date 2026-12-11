-- Half-time and full-time stamps, when extra time was added, and the
-- seconds on each goal, card, and substitution. Run once in the Supabase
-- SQL editor. This also creates the 008 columns if that script was skipped.

alter table public.matches
  add column if not exists played_seconds integer not null default 0;

alter table public.matches
  add column if not exists first_added integer;

alter table public.matches
  add column if not exists second_added integer;

alter table public.matches
  add column if not exists first_added_at integer;

alter table public.matches
  add column if not exists second_added_at integer;

alter table public.matches
  add column if not exists half_seconds integer;

alter table public.matches
  add column if not exists full_seconds integer;

alter table public.match_events
  add column if not exists clock_seconds integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'matches_played_seconds_range'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_played_seconds_range check (played_seconds between 0 and 20000);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'matches_first_added_range'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_first_added_range check (first_added is null or first_added between 0 and 30);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'matches_second_added_range'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_second_added_range check (second_added is null or second_added between 0 and 30);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'matches_clock_stamps_range'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_clock_stamps_range check (
        (first_added_at is null or first_added_at between 0 and 20000)
        and (second_added_at is null or second_added_at between 0 and 20000)
        and (half_seconds is null or half_seconds between 0 and 20000)
        and (full_seconds is null or full_seconds between 0 and 20000)
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'match_events_clock_seconds_range'
      and conrelid = 'public.match_events'::regclass
  ) then
    alter table public.match_events
      add constraint match_events_clock_seconds_range check (clock_seconds is null or clock_seconds between 0 and 20000);
  end if;
end $$;
