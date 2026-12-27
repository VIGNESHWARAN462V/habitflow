-- HabitFlow custom repeat intervals — run this ONCE on the existing
-- Supabase project (SQL Editor -> New query -> paste -> Run), after
-- supabase/repeat-interval.sql. It is idempotent, so re-running is safe.
--
-- Widens habits.repeat_interval_minutes from the preset-only values
-- (0 / 30 / 60 / 120) to any custom value: 0 = never repeat, otherwise
-- repeat every 5-720 minutes until the habit is marked done.

alter table public.habits
  drop constraint if exists habits_repeat_interval_minutes_check;

alter table public.habits
  add constraint habits_repeat_interval_minutes_check
  check (repeat_interval_minutes = 0 or repeat_interval_minutes between 5 and 720);
