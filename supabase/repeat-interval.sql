-- HabitFlow repeat-interval reminders — run this ONCE on the existing
-- Supabase project (SQL Editor -> New query -> paste -> Run).
-- It is idempotent, so re-running is safe.
--
-- Adds habits.repeat_interval_minutes: how often an incomplete habit's
-- reminder repeats until it is marked done.
--   0 = never repeat, 30 = every 30 minutes,
--   60 = every 1 hour (default), 120 = every 2 hours.
-- Existing habits keep their old behaviour: repeat_if_missed = true
-- becomes 60 (hourly, as before), repeat_if_missed = false becomes 0.

alter table public.habits
  add column if not exists repeat_interval_minutes integer not null default 60
  check (repeat_interval_minutes in (0, 30, 60, 120));

-- Backfill: habits that had repeating switched off must not repeat.
-- (Rows with repeat_if_missed = true already get the 60 default, and
-- rows a user later set to 30/120 keep their choice on re-runs because
-- repeat_if_missed stays true for any interval > 0.)
update public.habits
set repeat_interval_minutes = 0
where repeat_if_missed = false
  and repeat_interval_minutes <> 0;
