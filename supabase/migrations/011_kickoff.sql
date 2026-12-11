-- Optional kickoff time for a fixture. The clock still starts when the referee kicks off.
-- Run once in the Supabase SQL editor.

alter table public.matches
  add column if not exists kickoff_at timestamptz;
