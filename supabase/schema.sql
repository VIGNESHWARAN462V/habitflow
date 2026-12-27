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
