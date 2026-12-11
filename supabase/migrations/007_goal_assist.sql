-- Optional assist on a goal. The scorer stays required. The assist can be empty.
-- Safe to re-run.

alter table public.match_events
  add column if not exists assist_player_id bigint;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'match_events_assist_player_id_fkey'
      and conrelid = 'public.match_events'::regclass
  ) then
    alter table public.match_events
      add constraint match_events_assist_player_id_fkey
      foreign key (assist_player_id) references public.players (id) on delete restrict;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'match_events_assist_shape'
      and conrelid = 'public.match_events'::regclass
  ) then
    alter table public.match_events
      add constraint match_events_assist_shape check (
        assist_player_id is null
        or (kind = 'goal' and assist_player_id <> player_id)
      );
  end if;
end $$;
