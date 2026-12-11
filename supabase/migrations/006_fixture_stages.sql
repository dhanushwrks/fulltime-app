-- Pool A / Pool B, semis, final, and knockout rounds.
-- Also allows fixture_type "pools" if 005 already created the older check.

alter table public.tournaments
  add column if not exists start_date date,
  add column if not exists location text,
  add column if not exists fixture_type text not null default 'round_robin';

alter table public.tournaments drop constraint if exists tournaments_fixture_type_known;
alter table public.tournaments
  add constraint tournaments_fixture_type_known
  check (fixture_type in ('round_robin', 'knockout', 'pools'));

alter table public.matches
  add column if not exists stage text;

alter table public.matches drop constraint if exists matches_stage_known;
alter table public.matches
  add constraint matches_stage_known
  check (stage is null or stage in ('pool_a', 'pool_b', 'semi', 'final', 'knockout'));
