-- HabitFlow Web Push setup — run this ONCE on the existing Supabase project
-- (SQL Editor -> New query -> paste -> Run). It is idempotent, so re-running
-- is safe. For a brand-new project, supabase/schema.sql already includes
-- everything except the pg_cron schedule at the bottom.
--
-- BEFORE RUNNING: replace the three placeholders in the cron section:
--   <PROJECT_REF>  your Supabase project ref (e.g. begjskncrekjlcndxlqc)
--   <ANON_KEY>     your project's anon public key (Settings -> API)
--   <CRON_SECRET>  a long random secret you invent; set the SAME value as
--                  the CRON_SECRET secret on the send-reminders Edge
--                  Function so only this cron job can trigger it.

-- ---------------------------------------------------------------------------
-- Timezone per user (reminders fire in the owner's local time)
-- ---------------------------------------------------------------------------

alter table public.user_settings
  add column if not exists timezone text not null default 'Asia/Kolkata';

-- ---------------------------------------------------------------------------
-- Push subscriptions (one row per device/browser)
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Reminder send log (dedupe: one 'reminder' + one 'repeat' per habit/day)
-- RLS is enabled with NO user policies: only the service role (the Edge
-- Function) can read/write it. Regular users get no access at all.
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Schedule: call the send-reminders Edge Function every minute.
-- The function itself decides which habits are due (owner timezone,
-- scheduled today, not completed, not already sent).
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Remove any previous version of the job so re-running stays idempotent.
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
