-- Why a match was closed before full time.
-- Safe to re-run. Abandoned stays its own status so the table does not award points.

alter table public.matches
  add column if not exists abandon_reason text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'matches_abandon_reason_length'
      and conrelid = 'public.matches'::regclass
  ) then
    alter table public.matches
      add constraint matches_abandon_reason_length check (
        abandon_reason is null
        or char_length(abandon_reason) between 1 and 200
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
