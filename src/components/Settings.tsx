import { useEffect, useState } from 'react';
import {
  isAlarmEnabled,
  isAlarmUnlocked,
  playTestAlarm,
  setAlarmEnabled,
  stopAlarm,
} from '../lib/alarm';
import { DEMO_MODE } from '../lib/auth';
import {
  getPushState,
  subscribeToPush,
  unsubscribeFromPush,
  type PushState,
} from '../lib/push';
import { addDays, formatTime, isScheduledOn, todayKey } from '../lib/dates';
import { isNativeApp, requestNativeAlarmPermission } from '../lib/nativeAlarm';
import {
  normalizeRepeatInterval,
  type Habit,
  type SessionUser,
  type Theme,
  type UserSettings,
} from '../lib/types';

interface Props {
  user: SessionUser;
  settings: UserSettings;
  habits: Habit[];
  doneByHabit: Map<string, Set<string>>;
  onSave: (settings: UserSettings) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export default function Settings({ user, settings, habits, doneByHabit, onSave, onSignOut }: Props) {
  const [displayName, setDisplayName] = useState(settings.display_name);
  const [saved, setSaved] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    'Notification' in window ? Notification.permission : 'unsupported',
  );
  const [pushState, setPushState] = useState<PushState | 'loading'>('loading');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [alarmOn, setAlarmOn] = useState(isAlarmEnabled());
  const [alarmReady, setAlarmReady] = useState(isAlarmUnlocked());
  const [alarmBlocked, setAlarmBlocked] = useState(false);
  const [alarmTesting, setAlarmTesting] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  // Next in-app alarm slot, so the user can verify the alarm is armed.
  const nextAlarm = (() => {
    const now = new Date(nowTick);
    const today = todayKey();
    const nowMinutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    let best: { title: string; dayOffset: number; minutes: number; overdue: boolean } | null = null;
    for (const habit of habits) {
      if (!habit.reminder_enabled || !habit.reminder_time) continue;
      const [hRaw, mRaw] = habit.reminder_time.split(':').map(Number);
      if (!Number.isFinite(hRaw) || !Number.isFinite(mRaw)) continue;
      const start = (hRaw ?? 0) * 60 + (mRaw ?? 0);
      const interval = normalizeRepeatInterval(habit);
      for (let dayOffset = 0; dayOffset < 8; dayOffset++) {
        const dateKey = addDays(today, dayOffset);
        if (!isScheduledOn(habit, dateKey)) continue;
        if (dayOffset === 0 && doneByHabit.get(habit.id)?.has(today)) break;
        // First slot not yet past (today), or the day's first slot.
        let slot = start;
        let overdue = false;
        if (dayOffset === 0 && nowMinutes > start) {
          if (interval > 0) {
            slot = start + Math.floor((nowMinutes - start) / interval) * interval;
            overdue = slot < nowMinutes; // current repeat slot, rings while open
            if (slot >= 1440) continue;
          } else if (nowMinutes - start < 60) {
            overdue = true;
          } else {
            continue; // today's slot long past; look at later days
          }
        }
        const candidate = { title: habit.title, dayOffset, minutes: slot, overdue };
        if (
          !best ||
          candidate.dayOffset < best.dayOffset ||
          (candidate.dayOffset === best.dayOffset && candidate.minutes < best.minutes)
        ) {
          best = candidate;
        }
        break; // earliest day for this habit found
      }
    }
    return best;
  })();
  const nextAlarmText = !alarmOn
    ? 'Next alarm: none — alarm is OFF'
    : nextAlarm
      ? `Next alarm: ${nextAlarm.title} at ${formatTime(
          `${String(Math.floor(nextAlarm.minutes / 60)).padStart(2, '0')}:${String(
            nextAlarm.minutes % 60,
          ).padStart(2, '0')}`,
        )} ${
          nextAlarm.dayOffset === 0
            ? nextAlarm.overdue
              ? 'today (due now — keep the app open)'
              : 'today'
            : nextAlarm.dayOffset === 1
              ? 'tomorrow'
              : `in ${nextAlarm.dayOffset} days`
        }`
      : 'Next alarm: none — set a reminder time on a habit';

  useEffect(() => {
    let cancelled = false;
    getPushState()
      .then((state) => {
        if (!cancelled) setPushState(state);
      })
      .catch(() => {
        if (!cancelled) setPushState('unsupported');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function togglePush() {
    setPushBusy(true);
    setPushError(null);
    try {
      const next =
        pushState === 'subscribed'
          ? await unsubscribeFromPush(user.id)
          : await subscribeToPush(user.id);
      setPushState(next);
      if ('Notification' in window) setPermission(Notification.permission);
      if (next === 'subscribed') await update({ notifications_enabled: true });
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setPushState(await getPushState().catch(() => 'unsupported' as PushState));
    } finally {
      setPushBusy(false);
    }
  }

  function toggleAlarm(enabled: boolean) {
    setAlarmOn(enabled);
    setAlarmEnabled(enabled);
    if (!enabled) {
      setAlarmBlocked(false);
      stopAlarm();
    }
  }

  async function enableAndTestAlarm() {
    toggleAlarm(true);
    setAlarmTesting(true);
    const unlocked = await playTestAlarm(2000);
    setAlarmReady(unlocked);
    setAlarmBlocked(!unlocked);
    window.setTimeout(() => setAlarmTesting(false), 2000);
  }

  async function update(patch: Partial<UserSettings>) {
    await onSave({ ...settings, ...patch });
  }

  async function saveName() {
    await update({ display_name: displayName.trim() });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2000);
  }

  async function requestPermission() {
    if (!('Notification' in window)) return;
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === 'granted') {
      await update({ notifications_enabled: true });
      new Notification('HabitFlow reminders on 🌱', {
        body: 'We will nudge you when a habit reminder time arrives.',
      });
    }
  }

  return (
    <section className="screen">
      <h1 className="screen-title">Profile & settings</h1>

      <div className="card settings-card">
        <h2 className="card-title">Profile</h2>
        <label>
          Display name
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
        <p className="muted">Signed in as {user.email}</p>
        <button type="button" className="btn-primary" onClick={saveName}>
          {saved ? 'Saved ✓' : 'Save profile'}
        </button>
      </div>

      <div className="card settings-card">
        <h2 className="card-title">Notifications</h2>
        <label className="switch-row">
          <span>Smart reminders</span>
          <input
            type="checkbox"
            checked={settings.notifications_enabled}
            onChange={(e) => void update({ notifications_enabled: e.target.checked })}
          />
        </label>
        <p className="muted">
          {permission === 'unsupported'
            ? 'This browser does not support notifications, so push reminders cannot arrive on this device.'
            : permission === 'granted'
              ? 'Notifications are allowed. With push enabled below, reminders arrive at the time you set, even when HabitFlow is closed.'
              : permission === 'denied'
                ? 'Notifications are blocked in your browser settings. Allow them so push reminders can arrive at the set time.'
                : 'Enable push below so reminders arrive as notifications at the time you set for each habit.'}
        </p>
        {permission === 'default' && (
          <button type="button" className="btn-ghost" onClick={requestPermission}>
            Allow notifications
          </button>
        )}

        {isNativeApp() ? (
          <>
            <h3 className="card-subtitle">Alarm notifications (this app) ⏰</h3>
            <p className="muted">
              This native app rings habit alarms on your lock screen with sound and
              vibration at the time you set — even while sleeping or when the app is
              closed — and repeats at your chosen interval until you mark the habit
              done. Keep Smart reminders on above and allow notifications (and
              &quot;Alarms &amp; reminders&quot; on Android) for exact timing.
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => void requestNativeAlarmPermission()}
            >
              Allow alarm notifications
            </button>
          </>
        ) : (
          <>
          <h3 className="card-subtitle">Push notifications</h3>
          <p className="muted">
            {pushState === 'loading'
              ? 'Checking push notification status…'
              : pushState === 'subscribed'
                ? 'Push is on for this device. Habit reminders will arrive at their set time, even when HabitFlow is closed.'
                : pushState === 'demo'
                  ? 'Push notifications need a real Supabase account, so they are not available in demo mode.'
                  : pushState === 'ios-install-required'
                    ? 'On iPhone, push works only from the installed app: tap Share → Add to Home Screen, open HabitFlow from your Home Screen, then enable push here. (Requires iOS 16.4 or later.)'
                    : pushState === 'unsupported'
                      ? 'This browser does not support push notifications. Try Chrome on Android, or add HabitFlow to your Home Screen on iPhone (iOS 16.4+).'
                      : pushState === 'denied'
                        ? 'Notifications are blocked for HabitFlow. Allow them in your browser or phone settings, then come back here.'
                        : 'Turn on push to get habit reminders at their set time, even when HabitFlow is closed. On iPhone, add HabitFlow to your Home Screen first.'}
          </p>
          <p className="muted">
            Reminders vibrate strongly on Android and stay on screen until you open them. On
            iPhone, web apps can't play a custom alarm sound — iOS uses your notification sound
            and vibration settings, so check Settings → Sounds &amp; Haptics and keep HabitFlow
            notification Sounds on.
          </p>
          {pushError && <p className="muted">{pushError}</p>}
          {(pushState === 'default' || pushState === 'not-subscribed' || pushState === 'subscribed') && (
            <button
              type="button"
              className={pushState === 'subscribed' ? 'btn-ghost' : 'btn-primary'}
              onClick={() => void togglePush()}
              disabled={pushBusy}
            >
              {pushBusy
                ? 'Please wait…'
                : pushState === 'subscribed'
                  ? 'Disable push on this device'
                  : 'Enable push notifications'}
            </button>
          )}
          </>
        )}

        <h3 className="card-subtitle">Alarm sound (in-app) ⏰</h3>
        <p className={`alarm-status ${alarmOn ? 'is-on' : 'is-off'}`} role="status">
          <span className="status-dot" aria-hidden="true" />
          {alarmOn ? 'Alarm is ON' : 'Alarm is OFF'}
        </p>
        <label className="switch-row">
          <span>Ring alarm when app is open</span>
          <span className="switch-control">
            <span className={`switch-state ${alarmOn ? 'is-on' : 'is-off'}`}>
              {alarmOn ? 'ON' : 'OFF'}
            </span>
            <input
              type="checkbox"
              checked={alarmOn}
              onChange={(e) => toggleAlarm(e.target.checked)}
              aria-label={`Ring alarm when app is open, currently ${alarmOn ? 'on' : 'off'}`}
            />
          </span>
        </label>
        <p className="muted">
          You get both: when HabitFlow is <strong>open</strong>, a full-screen alarm rings with
          sound and vibration at the habit's reminder time (Mark done / Snooze 5 min /
          Dismiss). When the app is <strong>closed</strong>, you get the push notification
          above instead — iPhone web apps can't ring a true alarm while closed.
        </p>
        <p className="alarm-confirm" role="status">
          ⏰ {nextAlarmText}
        </p>
        {alarmOn && alarmReady && (
          <p className="alarm-confirm" role="status">
            ✓ Alarm sound is enabled on this device
          </p>
        )}
        {alarmBlocked && !alarmReady && (
          <p className="alarm-blocked" role="alert">
            Sound blocked — tap the button again and check silent mode / volume.
          </p>
        )}
        <button
          type="button"
          className={alarmOn && alarmReady ? 'btn-ghost' : 'btn-primary'}
          onClick={() => void enableAndTestAlarm()}
          disabled={alarmTesting}
        >
          {alarmTesting
            ? '🔔 Ringing…'
            : alarmOn && alarmReady
              ? '✓ Alarm sound enabled — tap to test again'
              : 'Enable alarm sound & test'}
        </button>
      </div>

      <div className="card settings-card">
        <h2 className="card-title">Theme</h2>
        <div className="segmented">
          {(['system', 'light', 'dark'] as Theme[]).map((t) => (
            <button
              key={t}
              type="button"
              className={settings.theme === t ? 'active' : ''}
              onClick={() => void update({ theme: t })}
              aria-pressed={settings.theme === t}
            >
              {t === 'system' ? 'System' : t === 'light' ? 'Light ☀️' : 'Dark 🌙'}
            </button>
          ))}
        </div>
      </div>

      <div className="card settings-card">
        <h2 className="card-title">Account</h2>
        <p className="muted">
          {DEMO_MODE
            ? 'Demo mode: this account and its data live only in this browser. Connect Supabase (see README) for accounts that sync across devices.'
            : 'Your account is secured by Supabase Auth, and your habits are private to you (Row Level Security).'}
        </p>
        <button type="button" className="btn-danger" onClick={() => void onSignOut()}>
          Sign out
        </button>
      </div>
    </section>
  );
}
