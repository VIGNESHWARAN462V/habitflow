import { useEffect, useState } from 'react';
import {
  isAlarmEnabled,
  isAlarmUnlocked,
  playTestAlarm,
  setAlarmEnabled,
  stopAlarm,
} from '../lib/alarm';
import {
  clearAppLock,
  getAppLockConfig,
  isBiometricAvailable,
  isBiometricSupportedPlatform,
  isValidPin,
  setAppLockPin,
  setBiometricUnlock,
  verifyAppLockPin,
} from '../lib/appLock';
import { DEMO_MODE } from '../lib/auth';
import {
  getPushState,
  subscribeToPush,
  unsubscribeFromPush,
  type PushState,
} from '../lib/push';
import { addDays, formatTime, isScheduledOn, todayKey } from '../lib/dates';
import {
  getNativeAlarmPermission,
  isNativeApp,
  onNativeResume,
  requestNativeAlarmPermission,
  syncNativeAlarms,
  type NativeAlarmPermissionResult,
} from '../lib/nativeAlarm';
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
  const [nativePerm, setNativePerm] = useState<NativeAlarmPermissionResult | null>(null);
  const [nativePermBusy, setNativePermBusy] = useState(false);
  useEffect(() => {
    if (!isNativeApp()) return;
    let cancelled = false;
    const refresh = () => {
      void getNativeAlarmPermission().then((result) => {
        if (!cancelled) setNativePerm(result);
      });
    };
    refresh();
    const unsubscribe = onNativeResume(refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  async function allowNativeAlarms() {
    setNativePermBusy(true);
    try {
      const result = await requestNativeAlarmPermission();
      setNativePerm(result);
      if (result.granted) {
        await syncNativeAlarms(habits, doneByHabit, settings.notifications_enabled);
      }
    } finally {
      setNativePermBusy(false);
    }
  }
  const [alarmOn, setAlarmOn] = useState(isAlarmEnabled());
  const [alarmReady, setAlarmReady] = useState(isAlarmUnlocked());
  const [alarmBlocked, setAlarmBlocked] = useState(false);
  const [alarmTesting, setAlarmTesting] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  // App lock (PIN + optional biometric, per device)
  const [lockConfig, setLockConfig] = useState(() => getAppLockConfig(user.id));
  const [lockMode, setLockMode] = useState<'idle' | 'set' | 'change' | 'disable'>('idle');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [lockError, setLockError] = useState<string | null>(null);
  const [lockBusy, setLockBusy] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  useEffect(() => {
    let cancelled = false;
    isBiometricAvailable().then((available) => {
      if (!cancelled) setBiometricAvailable(available);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function resetLockForm() {
    setLockMode('idle');
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setLockError(null);
  }

  async function submitLockForm() {
    setLockError(null);
    setLockBusy(true);
    try {
      if (lockMode === 'set' || lockMode === 'change') {
        if (lockMode === 'change' && !(await verifyAppLockPin(user.id, currentPin))) {
          setLockError('Current PIN is incorrect.');
          return;
        }
        if (!isValidPin(newPin)) {
          setLockError('New PIN must be 4 to 6 digits.');
          return;
        }
        if (newPin !== confirmPin) {
          setLockError('New PIN and confirmation do not match.');
          return;
        }
        await setAppLockPin(user.id, newPin);
      } else if (lockMode === 'disable') {
        if (!(await verifyAppLockPin(user.id, currentPin))) {
          setLockError('PIN is incorrect.');
          return;
        }
        clearAppLock(user.id);
      }
      setLockConfig(getAppLockConfig(user.id));
      resetLockForm();
    } finally {
      setLockBusy(false);
    }
  }

  function toggleBiometric(enabled: boolean) {
    setBiometricUnlock(user.id, enabled);
    setLockConfig(getAppLockConfig(user.id));
  }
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
            {nativePerm?.granted ? (
              <p className="alarm-confirm" role="status">
                ✓ Alarm notifications allowed
                {nativePerm.exact === 'denied'
                  ? ' — but exact alarms are off, so timing may be delayed. Tap below to open Alarms & reminders settings.'
                  : ' — alarms will ring on your lock screen at the set time.'}
              </p>
            ) : nativePerm?.display === 'denied' ? (
              <p className="alarm-blocked" role="alert">
                Notifications are blocked for HabitFlow, so Android will not show the
                Allow prompt again. Open phone Settings → Apps → HabitFlow →
                Notifications → turn on Allow notifications. Also check Settings →
                Apps → HabitFlow → Alarms &amp; reminders → Allow. Then come back
                here — this screen updates automatically.
              </p>
            ) : null}
            {nativePerm?.error && (
              <p className="alarm-blocked" role="alert">
                Could not check alarm permission: {nativePerm.error}
              </p>
            )}
            <button
              type="button"
              className="btn-primary"
              disabled={nativePermBusy}
              onClick={() => void allowNativeAlarms()}
            >
              {nativePermBusy
                ? 'Checking…'
                : nativePerm?.granted
                  ? nativePerm.exact === 'denied'
                    ? 'Allow exact alarms (Alarms & reminders)'
                    : '✓ Alarm notifications allowed — tap to re-check'
                  : 'Allow alarm notifications'}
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
        <h2 className="card-title">Security 🔒</h2>
        <p className={`alarm-status ${lockConfig ? 'is-on' : 'is-off'}`} role="status">
          <span className="status-dot" aria-hidden="true" />
          {lockConfig ? 'App lock is ON' : 'App lock is OFF'}
        </p>
        <p className="muted">
          App lock asks for a PIN{isBiometricSupportedPlatform() ? ' (or Face ID / fingerprint)' : ''}{' '}
          when HabitFlow opens and after 1 minute in the background, so nobody who picks
          up your phone can see your habits. It is stored only on this device — your PIN
          is never sent anywhere. Forgot it? Sign out from the lock screen and sign back
          in with your account password.
        </p>

        {lockConfig && isBiometricSupportedPlatform() && (
          <label className="switch-row">
            <span>Face ID / fingerprint unlock</span>
            <span className="switch-control">
              <span className={`switch-state ${lockConfig.biometric ? 'is-on' : 'is-off'}`}>
                {lockConfig.biometric ? 'ON' : 'OFF'}
              </span>
              <input
                type="checkbox"
                checked={lockConfig.biometric}
                disabled={!biometricAvailable && !lockConfig.biometric}
                onChange={(e) => toggleBiometric(e.target.checked)}
                aria-label={`Face ID or fingerprint unlock, currently ${lockConfig.biometric ? 'on' : 'off'}`}
              />
            </span>
          </label>
        )}
        {lockConfig && isBiometricSupportedPlatform() && !biometricAvailable && (
          <p className="muted">
            No Face ID / fingerprint is set up on this device yet — add one in your phone
            settings to use biometric unlock. PIN unlock still works.
          </p>
        )}

        {lockMode === 'idle' && (
          <div className="lock-actions">
            {!lockConfig && (
              <button type="button" className="btn-primary" onClick={() => setLockMode('set')}>
                Set app lock PIN
              </button>
            )}
            {lockConfig && (
              <>
                <button type="button" className="btn-ghost" onClick={() => setLockMode('change')}>
                  Change PIN
                </button>
                <button type="button" className="btn-ghost" onClick={() => setLockMode('disable')}>
                  Turn off app lock
                </button>
              </>
            )}
          </div>
        )}

        {lockMode !== 'idle' && (
          <div className="lock-form">
            {(lockMode === 'change' || lockMode === 'disable') && (
              <label>
                Current PIN
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="Current PIN"
                />
              </label>
            )}
            {(lockMode === 'set' || lockMode === 'change') && (
              <>
                <label>
                  New PIN (4–6 digits)
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="New PIN"
                  />
                </label>
                <label>
                  Confirm new PIN
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Confirm PIN"
                  />
                </label>
              </>
            )}
            {lockError && <p className="form-error" role="alert">{lockError}</p>}
            <div className="lock-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => void submitLockForm()}
                disabled={lockBusy}
              >
                {lockBusy
                  ? 'Please wait…'
                  : lockMode === 'set'
                    ? 'Turn on app lock'
                    : lockMode === 'change'
                      ? 'Change PIN'
                      : 'Turn off app lock'}
              </button>
              <button type="button" className="btn-ghost" onClick={resetLockForm} disabled={lockBusy}>
                Cancel
              </button>
            </div>
          </div>
        )}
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
