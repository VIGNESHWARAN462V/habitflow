import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AlarmOverlay from './components/AlarmOverlay';
import Analytics from './components/Analytics';
import AuthScreen from './components/AuthScreen';
import Awards from './components/Awards';
import CalendarView from './components/CalendarView';
import Dashboard from './components/Dashboard';
import HabitForm, { type HabitDraft } from './components/HabitForm';
import LockScreen from './components/LockScreen';
import Settings from './components/Settings';
import { isAlarmEnabled, stopAlarm, unlockAlarm } from './lib/alarm';
import { clearAppLock, isAppLockEnabled } from './lib/appLock';
import { getCurrentUser, onAuthChange, signOut } from './lib/auth';
import { isScheduledOn, todayKey } from './lib/dates';
import { cancelNativeAlarms, onNativeResume, syncNativeAlarms } from './lib/nativeAlarm';
import { store } from './lib/store';
import {
  normalizeRepeatInterval,
  type AppData,
  type Habit,
  type SessionUser,
  type StarterIdea,
  type UserSettings,
} from './lib/types';

type Tab = 'dashboard' | 'calendar' | 'analytics' | 'awards' | 'settings';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Today', icon: '🏠' },
  { id: 'calendar', label: 'Calendar', icon: '📅' },
  { id: 'analytics', label: 'Analytics', icon: '📈' },
  { id: 'awards', label: 'Awards', icon: '🏆' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
];

interface FormState {
  habit: Habit | null;
  starter: StarterIdea | null;
}

interface AlarmState {
  habitId: string;
  /** Unique key for this ring (habit + date + slot) so it rings only once. */
  slotKey: string;
  /** HH:MM (24h) shown on the alarm screen. */
  slotTime: string;
}

const ALARMED_SLOTS_KEY = 'habitflow:alarmed-slots';
/**
 * How long after a slot time the alarm may still ring when the app is
 * open (or returns to foreground). Repeat habits stay ringable until the
 * next repeat slot; no-repeat habits get a generous overdue window.
 * The old fixed 5-minute window silently missed alarms whenever iOS
 * suspended timers (screen lock / background) past those 5 minutes.
 */
const ALARM_OVERDUE_MINUTES_NO_REPEAT = 60;
const SNOOZE_MINUTES = 5;
/** Re-lock the app after this long in the background (app lock on). */
const APP_LOCK_BACKGROUND_MS = 60_000;

function readAlarmedSlots(): Set<string> {
  try {
    const raw = window.localStorage.getItem(ALARMED_SLOTS_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function rememberAlarmedSlot(slotKey: string): void {
  try {
    const today = todayKey();
    // Keep only today's slots so the list never grows unbounded.
    const kept = [...readAlarmedSlots()].filter((k) => k.includes(`|${today}|`));
    kept.push(slotKey);
    window.localStorage.setItem(ALARMED_SLOTS_KEY, JSON.stringify(kept));
  } catch {
    // Storage unavailable — the in-memory ref still prevents re-ringing.
  }
}

function minutesToHHMM(totalMinutes: number): string {
  const m = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [data, setData] = useState<AppData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [form, setForm] = useState<FormState | null>(null);
  const [alarm, setAlarm] = useState<AlarmState | null>(null);
  /** App lock (PIN/biometric, per device) — see lib/appLock.ts. */
  const [locked, setLocked] = useState(false);
  const lockedUserIdRef = useRef<string | null>(null);
  const backgroundedAtRef = useRef<number | null>(null);
  /** habitId -> epoch ms when a snoozed alarm should ring again. */
  const snoozesRef = useRef(new Map<string, number>());
  /** Slots already rung this session (mirrors the localStorage guard). */
  const alarmedRef = useRef<Set<string> | null>(null);

  // --- Auth session ---------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    getCurrentUser()
      .then((u) => {
        if (!cancelled) {
          setUser(u);
          setAuthChecked(true);
        }
      })
      .catch(() => setAuthChecked(true));
    const unsubscribe = onAuthChange((u) => {
      setUser(u);
      setAuthChecked(true);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // --- App lock -------------------------------------------------------------
  // Lock on app start / sign-in when a PIN is set for this account on this
  // device, and re-lock after 1 minute in the background. Keyed by user id
  // so token-refresh auth events (same id, new object) don't re-lock.
  useEffect(() => {
    if (!user) {
      lockedUserIdRef.current = null;
      setLocked(false);
      return;
    }
    if (lockedUserIdRef.current !== user.id) {
      lockedUserIdRef.current = user.id;
      setLocked(isAppLockEnabled(user.id));
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const maybeRelock = () => {
      const since = backgroundedAtRef.current;
      backgroundedAtRef.current = null;
      if (
        since !== null &&
        Date.now() - since >= APP_LOCK_BACKGROUND_MS &&
        isAppLockEnabled(user.id)
      ) {
        stopAlarm();
        setAlarm(null);
        setLocked(true);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        backgroundedAtRef.current = Date.now();
      } else {
        maybeRelock();
      }
    };
    const onPageHide = () => {
      backgroundedAtRef.current = Date.now();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    const offResume = onNativeResume(maybeRelock);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      offResume();
    };
  }, [user]);

  // --- Load this user's data (authorisation: store only returns own rows) --
  useEffect(() => {
    if (!user) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoadError(null);
    store
      .load(user)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Could not load your habits.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // --- Theme ----------------------------------------------------------------
  const theme = data?.settings.theme ?? 'system';
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
  }, [theme]);

  const doneByHabit = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const log of data?.logs ?? []) {
      let set = map.get(log.habit_id);
      if (!set) {
        set = new Set();
        map.set(log.habit_id, set);
      }
      set.add(log.completion_date);
    }
    return map;
  }, [data]);

  // --- In-app alarm -----------------------------------------------------------
  // Browsers only allow sound after a user gesture, so unlock audio on the
  // first tap anywhere in the app (Settings also has an explicit button).
  useEffect(() => {
    const unlock = () => {
      if (isAlarmEnabled()) void unlockAlarm();
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Clock check: ring when a scheduled, incomplete habit's reminder slot
  // arrives while the app is open. Push notifications cover closed-app.
  useEffect(() => {
    if (!data || alarm || locked) return;
    const check = () => {
      if (!isAlarmEnabled()) return;
      if (alarmedRef.current === null) alarmedRef.current = readAlarmedSlots();
      const alarmed = alarmedRef.current;
      const now = new Date();
      const today = todayKey();
      const nowMinutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;

      for (const habit of data.habits) {
        if (!habit.reminder_enabled || !habit.reminder_time) continue;
        if (!isScheduledOn(habit, today)) continue;
        if (doneByHabit.get(habit.id)?.has(today)) continue;

        // Snoozed alarm due again?
        const snoozeUntil = snoozesRef.current.get(habit.id);
        if (snoozeUntil !== undefined) {
          if (now.getTime() >= snoozeUntil) {
            snoozesRef.current.delete(habit.id);
            const slotKey = `${habit.id}|${today}|snooze-${snoozeUntil}`;
            if (!alarmed.has(slotKey)) {
              alarmed.add(slotKey);
              rememberAlarmedSlot(slotKey);
              setAlarm({ habitId: habit.id, slotKey, slotTime: minutesToHHMM(nowMinutes) });
              return;
            }
          }
          continue; // Still snoozing — don't ring the regular slot meanwhile.
        }

        const [hRaw, mRaw] = habit.reminder_time.split(':').map(Number);
        if (!Number.isFinite(hRaw) || !Number.isFinite(mRaw)) continue;
        const reminderMinutes = (hRaw ?? 0) * 60 + (mRaw ?? 0);
        const diff = nowMinutes - reminderMinutes;
        if (diff < 0) continue;
        const interval = normalizeRepeatInterval(habit);
        const slotIndex = interval > 0 ? Math.floor(diff / interval) : 0;
        const slotMinutes = reminderMinutes + slotIndex * interval;
        if (slotMinutes >= 1440) continue; // Slots stay within the same day.
        const slotAge = diff - slotIndex * interval;
        const windowMinutes = interval > 0 ? interval : ALARM_OVERDUE_MINUTES_NO_REPEAT;
        if (slotAge >= windowMinutes) continue;
        // Include the reminder time + interval in the guard key: keying by
        // slot index alone meant editing the reminder time later the same
        // day (e.g. setting a test alarm) was suppressed as "already rung".
        const slotKey = `${habit.id}|${today}|${habit.reminder_time}|${interval}|${slotIndex}`;
        if (alarmed.has(slotKey)) continue;
        alarmed.add(slotKey);
        rememberAlarmedSlot(slotKey);
        setAlarm({
          habitId: habit.id,
          slotKey,
          slotTime: minutesToHHMM(slotMinutes),
        });
        return; // One alarm at a time; the next check queues any others.
      }
    };
    check();
    const timer = window.setInterval(check, 10_000);
    // iOS suspends timers while the PWA is backgrounded/locked, so also
    // check the moment the app returns to the foreground.
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
    };
  }, [data, doneByHabit, alarm, locked]);

  const alarmHabit = alarm ? data?.habits.find((h) => h.id === alarm.habitId) ?? null : null;

  // If the habit was deleted/completed while ringing, stop.
  useEffect(() => {
    if (alarm && data && (!alarmHabit || doneByHabit.get(alarm.habitId)?.has(todayKey()))) {
      stopAlarm();
      setAlarm(null);
    }
  }, [alarm, alarmHabit, data, doneByHabit]);

  // --- Mutations --------------------------------------------------------------
  const toggleOnDate = useCallback(
    async (habit: Habit, dateKey: string, done: boolean) => {
      if (!user || !data) return;
      // Optimistic update, then persist.
      setData((prev) => {
        if (!prev) return prev;
        const logs = prev.logs.filter(
          (l) => !(l.habit_id === habit.id && l.completion_date === dateKey),
        );
        if (done) {
          logs.push({
            id: crypto.randomUUID(),
            user_id: user.id,
            habit_id: habit.id,
            completion_date: dateKey,
            completed_at: new Date().toISOString(),
          });
        }
        return { ...prev, logs };
      });
      try {
        await store.setLog(user.id, habit.id, dateKey, done);
      } catch {
        // Reload authoritative state if the write failed.
        store.load(user).then(setData).catch(() => {});
      }
    },
    [user, data],
  );

  const saveHabit = useCallback(
    async (draft: HabitDraft, existing: Habit | null) => {
      if (!user) return;
      const habit: Habit = {
        id: existing?.id ?? crypto.randomUUID(),
        user_id: user.id,
        created_at: existing?.created_at ?? new Date().toISOString(),
        ...draft,
      };
      const saved = await store.saveHabit(habit);
      setData((prev) => {
        if (!prev) return prev;
        const habits = prev.habits.some((h) => h.id === saved.id)
          ? prev.habits.map((h) => (h.id === saved.id ? saved : h))
          : [...prev.habits, saved];
        return { ...prev, habits };
      });
    },
    [user],
  );

  const deleteHabit = useCallback(
    async (habit: Habit) => {
      if (!user) return;
      await store.deleteHabit(user.id, habit.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              habits: prev.habits.filter((h) => h.id !== habit.id),
              logs: prev.logs.filter((l) => l.habit_id !== habit.id),
            }
          : prev,
      );
    },
    [user],
  );

  const saveSettings = useCallback(async (settings: UserSettings) => {
    setData((prev) => (prev ? { ...prev, settings } : prev));
    await store.saveSettings(settings);
  }, []);

  // --- Native alarm notifications (Android/iOS app only; no-op on web) ----
  // Rebuild the lock-screen alarm schedule whenever habits, completions or
  // the notifications setting change, and again on app resume so the
  // 7-day window rolls forward. Marking a habit done cancels its
  // remaining repeats today via the same sync.
  useEffect(() => {
    if (!data) return;
    const sync = () =>
      void syncNativeAlarms(data.habits, doneByHabit, data.settings.notifications_enabled);
    sync();
    return onNativeResume(sync);
  }, [data, doneByHabit]);

  const handleSignOut = useCallback(async () => {
    stopAlarm();
    void cancelNativeAlarms();
    setAlarm(null);
    await signOut();
    setUser(null);
    setData(null);
    setTab('dashboard');
  }, []);

  /** Forgot PIN: clear this device's lock and sign out. The account
   *  password remains the root credential, so this never bricks access. */
  const handleForgotPin = useCallback(async () => {
    if (user) clearAppLock(user.id);
    setLocked(false);
    await handleSignOut();
  }, [user, handleSignOut]);

  const handleAlarmMarkDone = useCallback(() => {
    if (!alarmHabit) return;
    stopAlarm();
    snoozesRef.current.delete(alarmHabit.id);
    setAlarm(null);
    void toggleOnDate(alarmHabit, todayKey(), true);
  }, [alarmHabit, toggleOnDate]);

  const handleAlarmSnooze = useCallback(() => {
    if (!alarmHabit) return;
    stopAlarm();
    snoozesRef.current.set(alarmHabit.id, Date.now() + SNOOZE_MINUTES * 60_000);
    setAlarm(null);
  }, [alarmHabit]);

  const handleAlarmDismiss = useCallback(() => {
    // Slot was already recorded as alarmed, so it won't ring again today;
    // a later repeat-interval slot still can.
    stopAlarm();
    setAlarm(null);
  }, []);

  // --- Render -------------------------------------------------------------------
  if (!authChecked) {
    return (
      <main className="auth-screen">
        <p className="muted">Loading HabitFlow… 🌱</p>
      </main>
    );
  }

  if (!user) {
    return <AuthScreen onAuthed={setUser} />;
  }

  if (locked) {
    return (
      <LockScreen
        user={user}
        onUnlock={() => setLocked(false)}
        onForgotPin={() => void handleForgotPin()}
      />
    );
  }

  if (loadError) {
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <h1>Something went wrong</h1>
          <p className="form-error" role="alert">{loadError}</p>
          <button type="button" className="btn-primary btn-block" onClick={() => window.location.reload()}>
            Try again
          </button>
          <button type="button" className="btn-ghost btn-block" onClick={() => void handleSignOut()}>
            Sign out
          </button>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="auth-screen">
        <p className="muted">Loading your habits… 🌱</p>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <div className="app-content">
        {tab === 'dashboard' && (
          <Dashboard
            displayName={data.settings.display_name}
            habits={data.habits}
            doneByHabit={doneByHabit}
            onToggle={(habit, done) => void toggleOnDate(habit, todayKey(), done)}
            onEdit={(habit) => setForm({ habit, starter: null })}
            onCreate={(starter) => setForm({ habit: null, starter })}
          />
        )}
        {tab === 'calendar' && (
          <CalendarView
            habits={data.habits}
            doneByHabit={doneByHabit}
            onToggleOnDate={(habit, dateKey, done) => void toggleOnDate(habit, dateKey, done)}
          />
        )}
        {tab === 'analytics' && <Analytics habits={data.habits} doneByHabit={doneByHabit} />}
        {tab === 'awards' && (
          <Awards habits={data.habits} logs={data.logs} doneByHabit={doneByHabit} />
        )}
        {tab === 'settings' && (
          <Settings
            user={user}
            settings={data.settings}
            habits={data.habits}
            doneByHabit={doneByHabit}
            onSave={saveSettings}
            onSignOut={handleSignOut}
          />
        )}
      </div>

      <nav className="tab-bar" aria-label="Main">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? 'tab active' : 'tab'}
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? 'page' : undefined}
          >
            <span className="tab-icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {alarm && alarmHabit && (
        <AlarmOverlay
          habit={alarmHabit}
          slotTime={alarm.slotTime}
          onMarkDone={handleAlarmMarkDone}
          onSnooze={handleAlarmSnooze}
          onDismiss={handleAlarmDismiss}
        />
      )}

      {form && (
        <HabitForm
          habit={form.habit}
          starter={form.starter}
          onSave={(draft) => saveHabit(draft, form.habit)}
          onDelete={form.habit ? () => deleteHabit(form.habit as Habit) : null}
          onClose={() => setForm(null)}
        />
      )}
    </div>
  );
}
