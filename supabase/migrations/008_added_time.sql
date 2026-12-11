-- Stoppage added during each half, and the seconds already played when the
-- second half continues from the end of the first. Run once in the Supabase
-- SQL editor. New columns with a constant default are metadata-only.

alter table public.matches
  add column if not exists played_seconds integer not null default 0;

alter table public.matches
  add column if not exists first_added integer;

alter table public.matches
  add column if not exists second_added integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'matches_played_seconds_range'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_played_seconds_range check (played_seconds between 0 and 20000);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'matches_first_added_range'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_first_added_range check (first_added is null or first_added between 0 and 30);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'matches_second_added_range'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_second_added_range check (second_added is null or second_added between 0 and 30);
  end if;
end $$;
