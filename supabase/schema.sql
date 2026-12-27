-- HabitFlow database schema for Supabase.
--
-- Run this once in your Supabase project: SQL Editor -> New query -> paste
-- this file -> Run.
--
-- Authentication is handled by Supabase Auth (auth.users). Authorisation is
-- enforced here with Row Level Security: every table carries user_id, RLS is
-- enabled, and the policies below mean a signed-in user can only select,
-- insert, update and delete rows that belong to them. The anon key shipped
-- in the web app is safe to expose because RLS is what protects the data.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.habits (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text not null default '',
  icon text not null default '🎯',
  color text not null default '#6c4cf1',
  category text not null default 'Other',
  frequency text not null default 'daily'
    check (frequency in ('daily', 'weekdays', 'custom')),
  days integer[] not null default '{0,1,2,3,4,5,6}',
  start_date date not null default current_date,
  reminder_time time,
  reminder_enabled boolean not null default false,
  repeat_if_missed boolean not null default true,
  repeat_interval_minutes integer not null default 60
    check (repeat_interval_minutes = 0 or repeat_interval_minutes between 5 and 720),
  created_at timestamptz not null default now()
);

create table if not exists public.habit_logs (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  habit_id uuid not null references public.habits (id) on delete cascade,
  completion_date date not null,
  completed_at timestamptz not null default now(),
  unique (habit_id, completion_date)
);

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  notifications_enabled boolean not null default true,
  theme text not null default 'system'
    check (theme in ('system', 'dark', 'light'))
);

create index if not exists habits_user_id_idx on public.habits (user_id);
create index if not exists habit_logs_user_id_idx on public.habit_logs (user_id);
create index if not exists habit_logs_habit_id_idx on public.habit_logs (habit_id);

-- ---------------------------------------------------------------------------
-- Row Level Security: users can only access their own rows
-- ---------------------------------------------------------------------------

alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;
alter table public.user_settings enable row level security;

-- habits
drop policy if exists "habits_select_own" on public.habits;
create policy "habits_select_own" on public.habits
  for select using (auth.uid() = user_id);

drop policy if exists "habits_insert_own" on public.habits;
create policy "habits_insert_own" on public.habits
  for insert with check (auth.uid() = user_id);

drop policy if exists "habits_update_own" on public.habits;
create policy "habits_update_own" on public.habits
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "habits_delete_own" on public.habits;
create policy "habits_delete_own" on public.habits
  for delete using (auth.uid() = user_id);

-- habit_logs
drop policy if exists "habit_logs_select_own" on public.habit_logs;
create policy "habit_logs_select_own" on public.habit_logs
  for select using (auth.uid() = user_id);

drop policy if exists "habit_logs_insert_own" on public.habit_logs;
create policy "habit_logs_insert_own" on public.habit_logs
  for insert with check (auth.uid() = user_id);

drop policy if exists "habit_logs_update_own" on public.habit_logs;
create policy "habit_logs_update_own" on public.habit_logs
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "habit_logs_delete_own" on public.habit_logs;
create policy "habit_logs_delete_own" on public.habit_logs
  for delete using (auth.uid() = user_id);

-- user_settings
drop policy if exists "user_settings_select_own" on public.user_settings;
create policy "user_settings_select_own" on public.user_settings
  for select using (auth.uid() = user_id);

drop policy if exists "user_settings_insert_own" on public.user_settings;
create policy "user_settings_insert_own" on public.user_settings
  for insert with check (auth.uid() = user_id);

drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own" on public.user_settings
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "user_settings_delete_own" on public.user_settings;
create policy "user_settings_delete_own" on public.user_settings
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Web Push notifications (real reminders when the app is closed)
-- Existing projects: run supabase/push-setup.sql instead of this whole file.
-- ---------------------------------------------------------------------------

alter table public.user_settings
  add column if not exists timezone text not null default 'Asia/Kolkata';

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text unique not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select using (auth.uid() = user_id);

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions
  for insert with check (auth.uid() = user_id);

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own" on public.push_subscriptions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions
  for delete using (auth.uid() = user_id);

-- Reminder send log: RLS enabled with NO user policies (service role only).
create table if not exists public.reminder_sends (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null references public.habits (id) on delete cascade,
  user_id uuid not null,
  sent_date date not null,
  kind text not null default 'reminder',
  created_at timestamptz not null default now(),
  unique (habit_id, sent_date, kind)
);

alter table public.reminder_sends enable row level security;

-- Every-minute cron calling the send-reminders Edge Function.
-- Replace <PROJECT_REF>, <ANON_KEY> and <CRON_SECRET> before running
-- (see supabase/push-setup.sql for details).
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('habitflow-reminders')
where exists (select 1 from cron.job where jobname = 'habitflow-reminders');

select cron.schedule(
  'habitflow-reminders',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <ANON_KEY>',
      'x-cron-secret', '<CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);

-- ---------------------------------------------------------------------------
-- Repeat-interval reminders (existing projects: supabase/repeat-interval.sql,
-- then supabase/custom-interval.sql for custom values)
-- 0 = never repeat; otherwise repeat every that many minutes (5-720,
-- presets 30/60/120 or a custom value) until done.
-- ---------------------------------------------------------------------------

alter table public.habits
  add column if not exists repeat_interval_minutes integer not null default 60
  check (repeat_interval_minutes = 0 or repeat_interval_minutes between 5 and 720);

update public.habits
set repeat_interval_minutes = 0
where repeat_if_missed = false
  and repeat_interval_minutes <> 0;

-- Custom repeat intervals: widen the original preset-only check.
alter table public.habits
  drop constraint if exists habits_repeat_interval_minutes_check;
alter table public.habits
  add constraint habits_repeat_interval_minutes_check
  check (repeat_interval_minutes = 0 or repeat_interval_minutes between 5 and 720);
