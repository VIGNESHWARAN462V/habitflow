// HabitFlow send-reminders Edge Function (Deno).
//
// Called every minute by pg_cron (see supabase/push-setup.sql). For each
// habit with reminders enabled, it checks in the owner's timezone whether
// the reminder time just arrived (5-minute window), the habit is scheduled
// today, not yet completed, and not already reminded today — then sends a
// Web Push to every device the user subscribed. Habits then repeat every
// repeat_interval_minutes (presets 30/60/120 or any custom 5-720; 0 =
// never) until marked done, capped at 48 repeats per day (so short custom
// intervals keep nudging for hours) and stopping at local midnight.
//
// Required secrets (Edge Functions -> Secrets):
//   CRON_SECRET        shared secret; pg_cron sends it as x-cron-secret
//   VAPID_PUBLIC_KEY   same value as the app's VITE_VAPID_PUBLIC_KEY
//   VAPID_PRIVATE_KEY  private half of the VAPID key pair (never in the app)
//   VAPID_SUBJECT      contact URI, e.g. mailto:you@example.com
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from 'npm:@supabase/supabase-js@2';
// @ts-ignore - web-push ships its own types via @types/web-push; Deno uses the runtime module.
import webpush from 'npm:web-push@3.6.7';

const APP_URL = 'https://vigneshwaran462v.github.io/habitflow/';
const DEFAULT_TIMEZONE = 'Asia/Kolkata';
const WINDOW_MINUTES = 5;
const MAX_REPEATS_PER_DAY = 48;

interface Habit {
  id: string;
  user_id: string;
  title: string;
  description: string;
  icon: string;
  frequency: 'daily' | 'weekdays' | 'custom';
  days: number[];
  start_date: string;
  reminder_time: string | null;
  repeat_if_missed: boolean;
  repeat_interval_minutes: number | null;
}

interface Subscription {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface LocalNow {
  dateKey: string; // YYYY-MM-DD in the timezone
  dayOfWeek: number; // 0 = Sunday
  minutes: number; // minutes since local midnight
}

function localNow(timeZone: string, now: Date): LocalNow {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const weekdays: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  return {
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
    dayOfWeek: weekdays[get('weekday')] ?? 0,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

/** Mirrors isScheduledOn() in src/lib/dates.ts. */
function isScheduledOn(habit: Habit, local: LocalNow): boolean {
  if (local.dateKey < habit.start_date) return false;
  switch (habit.frequency) {
    case 'daily':
      return true;
    case 'weekdays':
      return local.dayOfWeek >= 1 && local.dayOfWeek <= 5;
    case 'custom':
      return (habit.days ?? []).includes(local.dayOfWeek);
    default:
      return false;
  }
}

function reminderMinutes(reminderTime: string): number | null {
  const [h, m] = reminderTime.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) {
    return json({ error: 'unauthorized' }, 401);
  }

  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:vigneshwarans4444@gmail.com';
  if (!vapidPublic || !vapidPrivate) {
    return json({ error: 'VAPID keys not configured' }, 500);
  }
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  );

  const summary = {
    checked: 0,
    due: 0,
    sent: 0,
    repeatsSent: 0,
    skippedCompleted: 0,
    skippedAlreadySent: 0,
    noSubscriptions: 0,
    deadSubscriptionsRemoved: 0,
    errors: 0,
  };

  try {
    const { data: habits, error: habitsError } = await supabase
      .from('habits')
      .select('id,user_id,title,description,icon,frequency,days,start_date,reminder_time,repeat_if_missed,repeat_interval_minutes')
      .eq('reminder_enabled', true)
      .not('reminder_time', 'is', null);
    if (habitsError) throw habitsError;
    const allHabits = (habits ?? []) as Habit[];
    summary.checked = allHabits.length;
    if (allHabits.length === 0) return json(summary);

    // Owner timezones (fallback Asia/Kolkata).
    const ownerIds = [...new Set(allHabits.map((h) => h.user_id))];
    const { data: settingsRows } = await supabase
      .from('user_settings')
      .select('user_id,timezone,notifications_enabled')
      .in('user_id', ownerIds);
    const timezoneByUser = new Map<string, string>();
    const notificationsOff = new Set<string>();
    for (const row of settingsRows ?? []) {
      if (row.timezone) timezoneByUser.set(row.user_id, row.timezone);
      if (row.notifications_enabled === false) notificationsOff.add(row.user_id);
    }

    const now = new Date();
    const localByTimezone = new Map<string, LocalNow>();
    const localFor = (tz: string): LocalNow => {
      let local = localByTimezone.get(tz);
      if (!local) {
        try {
          local = localNow(tz, now);
        } catch {
          local = localNow(DEFAULT_TIMEZONE, now);
        }
        localByTimezone.set(tz, local);
      }
      return local;
    };

    // Work out which habits are due a reminder right now: the initial
    // 'reminder' at reminder_time, then 'repeat-1', 'repeat-2', ... every
    // repeat_interval_minutes while still incomplete (same local day).
    interface Due {
      habit: Habit;
      kind: string;
      dateKey: string;
    }
    const due: Due[] = [];
    for (const habit of allHabits) {
      try {
        if (notificationsOff.has(habit.user_id)) continue;
        const local = localFor(timezoneByUser.get(habit.user_id) ?? DEFAULT_TIMEZONE);
        if (!isScheduledOn(habit, local)) continue;
        const at = reminderMinutes(habit.reminder_time ?? '');
        if (at === null) continue;
        const diff = local.minutes - at;
        if (diff < 0) continue;
        // Back-compat: rows from before the column existed fall back to
        // repeat_if_missed (true = hourly, false = never).
        const rawInterval = habit.repeat_interval_minutes;
        const interval =
          typeof rawInterval === 'number' &&
          Number.isFinite(rawInterval) &&
          (rawInterval === 0 || (rawInterval >= 5 && rawInterval <= 720))
            ? Math.round(rawInterval)
            : habit.repeat_if_missed
              ? 60
              : 0;
        if (diff < WINDOW_MINUTES) {
          due.push({ habit, kind: 'reminder', dateKey: local.dateKey });
        } else if (interval > 0) {
          const n = Math.floor(diff / interval);
          if (
            n >= 1 &&
            n <= MAX_REPEATS_PER_DAY &&
            diff >= n * interval &&
            diff < n * interval + WINDOW_MINUTES
          ) {
            due.push({ habit, kind: `repeat-${n}`, dateKey: local.dateKey });
          }
        }
      } catch {
        summary.errors++;
      }
    }
    summary.due = due.length;
    if (due.length === 0) return json(summary);

    const dueHabitIds = due.map((d) => d.habit.id);
    const dueDates = [...new Set(due.map((d) => d.dateKey))];
    const dueUserIds = [...new Set(due.map((d) => d.habit.user_id))];

    const [{ data: logs }, { data: sends }, { data: subs }] = await Promise.all([
      supabase
        .from('habit_logs')
        .select('habit_id,completion_date')
        .in('habit_id', dueHabitIds)
        .in('completion_date', dueDates),
      supabase
        .from('reminder_sends')
        .select('habit_id,sent_date,kind')
        .in('habit_id', dueHabitIds)
        .in('sent_date', dueDates),
      supabase
        .from('push_subscriptions')
        .select('id,user_id,endpoint,p256dh,auth')
        .in('user_id', dueUserIds),
    ]);

    const completed = new Set((logs ?? []).map((l) => `${l.habit_id}|${l.completion_date}`));
    const alreadySent = new Set(
      (sends ?? []).map((s) => `${s.habit_id}|${s.sent_date}|${s.kind}`),
    );
    const subsByUser = new Map<string, Subscription[]>();
    for (const sub of (subs ?? []) as Subscription[]) {
      const list = subsByUser.get(sub.user_id) ?? [];
      list.push(sub);
      subsByUser.set(sub.user_id, list);
    }

    for (const { habit, kind, dateKey } of due) {
      try {
        if (completed.has(`${habit.id}|${dateKey}`)) {
          summary.skippedCompleted++;
          continue;
        }
        if (alreadySent.has(`${habit.id}|${dateKey}|${kind}`)) {
          summary.skippedAlreadySent++;
          continue;
        }
        const subscriptions = subsByUser.get(habit.user_id) ?? [];
        if (subscriptions.length === 0) {
          summary.noSubscriptions++;
          continue;
        }

        // Claim the send first (unique habit+date+kind) so overlapping
        // cron runs can't double-notify.
        const { error: claimError } = await supabase.from('reminder_sends').insert({
          habit_id: habit.id,
          user_id: habit.user_id,
          sent_date: dateKey,
          kind,
        });
        if (claimError) {
          summary.skippedAlreadySent++;
          continue;
        }

        const payload = JSON.stringify({
          title: `${habit.icon || '🌱'} ${habit.title}`,
          body:
            kind.startsWith('repeat')
              ? `Still pending: ${habit.title}. A quick check-in keeps your streak alive!`
              : habit.description
                ? `${habit.description} — time for your habit!`
                : `Time for ${habit.title}. Small steps create big changes.`,
          url: APP_URL,
          habitId: habit.id,
        });

        let delivered = 0;
        for (const sub of subscriptions) {
          try {
            await webpush.sendNotification(
              { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              payload,
              // High urgency: push services deliver immediately and wake
              // the device instead of batching; keep for 1 hour if offline.
              { TTL: 3600, urgency: 'high' },
            );
            delivered++;
          } catch (err) {
            const statusCode = (err as { statusCode?: number })?.statusCode;
            if (statusCode === 404 || statusCode === 410) {
              // Subscription expired/unsubscribed: clean it up.
              await supabase.from('push_subscriptions').delete().eq('id', sub.id);
              summary.deadSubscriptionsRemoved++;
            } else {
              summary.errors++;
              console.error('push failed', habit.id, statusCode, String(err));
            }
          }
        }
        if (delivered > 0) {
          if (kind.startsWith('repeat')) summary.repeatsSent++;
          else summary.sent++;
        }
      } catch (err) {
        summary.errors++;
        console.error('habit reminder failed', habit.id, String(err));
      }
    }

    return json(summary);
  } catch (err) {
    console.error('send-reminders failed', String(err));
    return json({ error: String(err), ...summary }, 500);
  }
});
