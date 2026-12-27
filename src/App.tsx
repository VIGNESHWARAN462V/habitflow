import { useCallback, useEffect, useMemo, useState } from 'react';
import Analytics from './components/Analytics';
import AuthScreen from './components/AuthScreen';
import Awards from './components/Awards';
import CalendarView from './components/CalendarView';
import Dashboard from './components/Dashboard';
import HabitForm, { type HabitDraft } from './components/HabitForm';
import Settings from './components/Settings';
import { getCurrentUser, onAuthChange, signOut } from './lib/auth';
import { todayKey } from './lib/dates';
import { store } from './lib/store';
import {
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

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [data, setData] = useState<AppData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [form, setForm] = useState<FormState | null>(null);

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

  const handleSignOut = useCallback(async () => {
    await signOut();
    setUser(null);
    setData(null);
    setTab('dashboard');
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
