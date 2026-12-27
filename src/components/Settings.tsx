import { useEffect, useState } from 'react';
import { DEMO_MODE } from '../lib/auth';
import {
  getPushState,
  subscribeToPush,
  unsubscribeFromPush,
  type PushState,
} from '../lib/push';
import type { SessionUser, Theme, UserSettings } from '../lib/types';

interface Props {
  user: SessionUser;
  settings: UserSettings;
  onSave: (settings: UserSettings) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export default function Settings({ user, settings, onSave, onSignOut }: Props) {
  const [displayName, setDisplayName] = useState(settings.display_name);
  const [saved, setSaved] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    'Notification' in window ? Notification.permission : 'unsupported',
  );
  const [pushState, setPushState] = useState<PushState | 'loading'>('loading');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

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
