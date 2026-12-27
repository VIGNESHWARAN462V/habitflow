import { useState } from 'react';
import { DEMO_MODE } from '../lib/auth';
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
            ? 'This browser does not support notifications. In-app reminder banners will still appear.'
            : permission === 'granted'
              ? 'Browser notifications are allowed. Reminders fire while HabitFlow is open.'
              : permission === 'denied'
                ? 'Browser notifications are blocked in your browser settings. In-app banners will still appear.'
                : 'Allow browser notifications so reminders can pop up while HabitFlow is open.'}
        </p>
        {permission === 'default' && (
          <button type="button" className="btn-ghost" onClick={requestPermission}>
            Allow notifications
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
