import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { addDays, isScheduledOn, parseDateKey, toDateKey } from './dates';
import { normalizeRepeatInterval, type Habit } from './types';

/**
 * Native (Android/iOS app) alarm notifications via Capacitor
 * LocalNotifications. These fire on the lock screen while the app is
 * closed/sleeping — the thing a PWA cannot do on iPhone.
 *
 * Strategy: on every sync we cancel all pending notifications we own and
 * re-schedule the next 7 days of reminder slots (reminder time + repeat
 * interval slots, max 12/day/habit, same-day only). Completed habits get
 * no further slots today. Sync runs whenever habits/completions/settings
 * change, on login, and on app resume, so the 7-day window keeps rolling
 * forward and marking a habit done silences its remaining repeats.
 *
 * iOS keeps at most 64 pending local notifications per app, so the total
 * is capped at 60 (soonest first) on every platform for consistency.
 *
 * On the web/PWA every function here is a no-op: Web Push + the in-app
 * alarm remain in charge there.
 */

const CHANNEL_ID = 'habitflow_alarms';
const SOUND = 'alarm.wav';
const DAYS_AHEAD = 7;
const MAX_SLOTS_PER_DAY = 12;
const MAX_PENDING = 60;

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/** Stable 31-bit positive id from a string key (Android needs int ids). */
function notificationId(key: string): number {
  let hash = 5381;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) + hash + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 2_000_000_000;
}

let channelReady = false;

async function ensureChannel(): Promise<void> {
  if (channelReady || Capacitor.getPlatform() !== 'android') return;
  // Importance 5 = heads-up + sound on lock screen. The channel's sound and
  // vibration are fixed at creation time on Android; if these ever change,
  // bump CHANNEL_ID so existing installs pick up the new settings.
  await LocalNotifications.createChannel({
    id: CHANNEL_ID,
    name: 'Habit alarms',
    description: 'Alarm reminders for your habits, with sound and vibration',
    importance: 5,
    visibility: 1, // public: full text on the lock screen
    vibration: true,
    lights: true,
    lightColor: '#6c4cf1',
    sound: SOUND,
  });
  channelReady = true;
}

export interface NativeAlarmPermissionResult {
  /** Notification permission granted (alarms can be shown). */
  granted: boolean;
  /** Raw display permission: granted | denied | prompt | prompt-with-rationale. */
  display: string;
  /** Android exact-alarm setting: granted | denied | not-applicable. */
  exact: string;
  /** Error message if something threw — surfaced in UI, never swallowed. */
  error: string | null;
}

async function exactAlarmStatus(): Promise<string> {
  if (Capacitor.getPlatform() !== 'android') return 'not-applicable';
  try {
    const status = await LocalNotifications.checkExactNotificationSetting();
    return status.exact_alarm;
  } catch {
    return 'unknown';
  }
}

/** Current native alarm permission state without prompting. */
export async function getNativeAlarmPermission(): Promise<NativeAlarmPermissionResult> {
  if (!isNativeApp()) {
    return { granted: false, display: 'unsupported', exact: 'not-applicable', error: null };
  }
  try {
    const current = await LocalNotifications.checkPermissions();
    return {
      granted: current.display === 'granted',
      display: current.display,
      exact: await exactAlarmStatus(),
      error: null,
    };
  } catch (err) {
    return {
      granted: false,
      display: 'unknown',
      exact: 'unknown',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Ask for notification permission (native only), then the Android
 * exact-alarm setting if needed. NOTE: if the user denied notifications
 * once before, Android will NOT show the prompt again — requestPermissions
 * resolves immediately with 'denied'. Callers must show Settings guidance
 * in that case (the old button silently did nothing visible).
 */
export async function requestNativeAlarmPermission(): Promise<NativeAlarmPermissionResult> {
  if (!isNativeApp()) {
    return { granted: false, display: 'unsupported', exact: 'not-applicable', error: null };
  }
  try {
    await ensureChannel();
    let current = await LocalNotifications.checkPermissions();
    if (current.display !== 'granted') {
      current = await LocalNotifications.requestPermissions();
    }
    let exact = await exactAlarmStatus();
    if (current.display === 'granted' && exact === 'denied') {
      // Opens Android Settings > Alarms & reminders for this app and
      // resolves with the resulting status when the user returns.
      const changed = await LocalNotifications.changeExactNotificationSetting();
      exact = changed.exact_alarm;
    }
    return {
      granted: current.display === 'granted',
      display: current.display,
      exact,
      error: null,
    };
  } catch (err) {
    return {
      granted: false,
      display: 'unknown',
      exact: 'unknown',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function buildNotifications(
  habits: Habit[],
  doneByHabit: Map<string, Set<string>>,
  now: Date,
): LocalNotificationSchema[] {
  const today = toDateKey(now);
  const scheduled: { at: Date; notification: LocalNotificationSchema }[] = [];

  for (const habit of habits) {
    if (!habit.reminder_enabled || !habit.reminder_time) continue;
    const [hRaw, mRaw] = habit.reminder_time.split(':').map(Number);
    if (!Number.isFinite(hRaw) || !Number.isFinite(mRaw)) continue;
    const reminderMinutes = (hRaw ?? 0) * 60 + (mRaw ?? 0);
    const interval = normalizeRepeatInterval(habit);

    for (let dayOffset = 0; dayOffset < DAYS_AHEAD; dayOffset++) {
      const dateKey = addDays(today, dayOffset);
      if (!isScheduledOn(habit, dateKey)) continue;
      // Already done that day (only today can be known) -> no more alarms.
      if (doneByHabit.get(habit.id)?.has(dateKey)) continue;

      const dayStart = parseDateKey(dateKey);
      for (let slot = 0; slot < MAX_SLOTS_PER_DAY; slot++) {
        const slotMinutes = reminderMinutes + slot * interval;
        if (slotMinutes >= 1440) break; // slots stay within the same day
        if (interval === 0 && slot > 0) break;
        const at = new Date(dayStart);
        at.setMinutes(slotMinutes, 0, 0);
        if (at.getTime() <= now.getTime() + 20_000) continue; // past/too soon

        scheduled.push({
          at,
          notification: {
            id: notificationId(`${habit.id}|${dateKey}|${habit.reminder_time}|${interval}|${slot}`),
            title: slot === 0 ? `⏰ ${habit.title}` : `⏰ Reminder: ${habit.title}`,
            body:
              slot === 0
                ? 'Time for your habit. Open HabitFlow and mark it done.'
                : 'Still not done — tap to open HabitFlow and complete it.',
            schedule: { at, allowWhileIdle: true },
            sound: SOUND, // iOS bundle sound; Android uses the channel sound
            channelId: CHANNEL_ID,
            autoCancel: true,
            extra: { habitId: habit.id, dateKey, slot },
          },
        });
      }
    }
  }

  scheduled.sort((a, b) => a.at.getTime() - b.at.getTime());
  return scheduled.slice(0, MAX_PENDING).map((s) => s.notification);
}

let syncInFlight: Promise<void> | null = null;
let syncQueued: { habits: Habit[]; doneByHabit: Map<string, Set<string>>; enabled: boolean } | null =
  null;

/**
 * Rebuild the native alarm schedule from current habits/completions.
 * Safe to call often; concurrent calls are coalesced. No-op on web.
 */
export function syncNativeAlarms(
  habits: Habit[],
  doneByHabit: Map<string, Set<string>>,
  enabled: boolean,
): Promise<void> {
  if (!isNativeApp()) return Promise.resolve();
  syncQueued = { habits, doneByHabit, enabled };
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    try {
      while (syncQueued) {
        const job = syncQueued;
        syncQueued = null;
        await ensureChannel();

        // Cancel everything pending (only this app schedules local
        // notifications, so all pending ones are ours).
        const pending = await LocalNotifications.getPending();
        if (pending.notifications.length > 0) {
          await LocalNotifications.cancel({
            notifications: pending.notifications.map((n) => ({ id: n.id })),
          });
        }
        if (!job.enabled) continue;

        const permission = await getNativeAlarmPermission();
        if (!permission.granted) continue;

        const notifications = buildNotifications(job.habits, job.doneByHabit, new Date());
        if (notifications.length > 0) {
          await LocalNotifications.schedule({ notifications });
        }
      }
    } catch {
      // Native scheduling is best-effort; never break the app over it.
    } finally {
      syncInFlight = null;
    }
  })();
  return syncInFlight;
}

/** Cancel all native alarms (e.g. on sign-out). No-op on web. */
export async function cancelNativeAlarms(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({
        notifications: pending.notifications.map((n) => ({ id: n.id })),
      });
    }
  } catch {
    // ignore
  }
}

/**
 * Call `cb` whenever the native app returns to the foreground, so the
 * 7-day schedule window rolls forward. Returns an unsubscribe function.
 */
export function onNativeResume(cb: () => void): () => void {
  if (!isNativeApp()) return () => {};
  let remove: (() => void) | null = null;
  let cancelled = false;
  void import('@capacitor/app').then(async ({ App }) => {
    const handle = await App.addListener('resume', cb);
    if (cancelled) void handle.remove();
    else remove = () => void handle.remove();
  });
  return () => {
    cancelled = true;
    remove?.();
  };
}
