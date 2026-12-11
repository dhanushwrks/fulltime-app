-- When the second half kicks off. The running clock restarts at the half
-- length, while half time keeps the time it was actually called.
-- Run once in the Supabase SQL editor.

alter table public.matches
  add column if not exists second_started_at timestamptz;
