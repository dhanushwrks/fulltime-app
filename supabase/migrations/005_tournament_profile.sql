-- Tournament home: start date, location, and how fixtures are built.
-- Status (upcoming, in progress, completed) is derived from the matches.

alter table public.tournaments
  add column if not exists start_date date,
  add column if not exists location text,
  add column if not exists fixture_type text not null default 'round_robin';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournaments_location_len'
      and conrelid = 'public.tournaments'::regclass
  ) then
    alter table public.tournaments
      add constraint tournaments_location_len
      check (location is null or char_length(btrim(location)) between 1 and 80);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'tournaments_fixture_type_known'
      and conrelid = 'public.tournaments'::regclass
  ) then
    alter table public.tournaments
      add constraint tournaments_fixture_type_known
      check (fixture_type in ('round_robin', 'knockout', 'pools'));
  end if;
end $$;
