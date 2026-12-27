import { supabase } from './supabase';
import {
  defaultSettings,
  normalizeRepeatInterval,
  type AppData,
  type Habit,
  type HabitLog,
  type SessionUser,
  type UserSettings,
} from './types';

/**
 * Data layer. Every record carries user_id; in Supabase mode the RLS
 * policies in supabase/schema.sql guarantee a user can only read/write
 * their own rows. In demo mode each user's data is kept under a separate
 * localStorage key (`habitflow:data:<userId>`), fully isolated per account.
 */

export interface Store {
  load(user: SessionUser): Promise<AppData>;
  saveHabit(habit: Habit): Promise<Habit>;
  deleteHabit(userId: string, habitId: string): Promise<void>;
  /** Mark a habit done/undone on a date. Returns the log when marking done. */
  setLog(userId: string, habitId: string, dateKey: string, done: boolean): Promise<HabitLog | null>;
  saveSettings(settings: UserSettings): Promise<void>;
}

// ---------------------------------------------------------------------------
// Local demo store
// ---------------------------------------------------------------------------

/** Fill in repeat_interval_minutes for habits saved before it existed,
 *  and keep repeat_if_missed in sync (true when interval > 0). */
function normalizeHabit(habit: Habit): Habit {
  const interval = normalizeRepeatInterval(habit);
  return { ...habit, repeat_interval_minutes: interval, repeat_if_missed: interval > 0 };
}

function dataKey(userId: string): string {
  return `habitflow:data:${userId}`;
}

function readLocal(user: SessionUser): AppData {
  try {
    const raw = localStorage.getItem(dataKey(user.id));
    if (raw) {
      const data = JSON.parse(raw) as AppData;
      data.habits = (data.habits ?? []).map(normalizeHabit);
      return data;
    }
  } catch {
    /* fall through to fresh data */
  }
  return { habits: [], logs: [], settings: defaultSettings(user.id, user.email) };
}

function writeLocal(userId: string, data: AppData): void {
  localStorage.setItem(dataKey(userId), JSON.stringify(data));
}

const localStore: Store = {
  async load(user) {
    return readLocal(user);
  },
  async saveHabit(rawHabit) {
    const habit = normalizeHabit(rawHabit);
    const user = { id: habit.user_id, email: '' };
    const data = readLocal(user);
    const idx = data.habits.findIndex((h) => h.id === habit.id);
    if (idx >= 0) data.habits[idx] = habit;
    else data.habits.push(habit);
    writeLocal(habit.user_id, data);
    return habit;
  },
  async deleteHabit(userId, habitId) {
    const data = readLocal({ id: userId, email: '' });
    data.habits = data.habits.filter((h) => h.id !== habitId);
    data.logs = data.logs.filter((l) => l.habit_id !== habitId);
    writeLocal(userId, data);
  },
  async setLog(userId, habitId, dateKey, done) {
    const data = readLocal({ id: userId, email: '' });
    data.logs = data.logs.filter(
      (l) => !(l.habit_id === habitId && l.completion_date === dateKey),
    );
    let log: HabitLog | null = null;
    if (done) {
      log = {
        id: crypto.randomUUID(),
        user_id: userId,
        habit_id: habitId,
        completion_date: dateKey,
        completed_at: new Date().toISOString(),
      };
      data.logs.push(log);
    }
    writeLocal(userId, data);
    return log;
  },
  async saveSettings(settings) {
    const data = readLocal({ id: settings.user_id, email: '' });
    data.settings = settings;
    writeLocal(settings.user_id, data);
  },
};

// ---------------------------------------------------------------------------
// Supabase store
// ---------------------------------------------------------------------------

function requireSupabase() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

const supabaseStore: Store = {
  async load(user) {
    const db = requireSupabase();
    const [habitsRes, logsRes, settingsRes] = await Promise.all([
      db.from('habits').select('*').eq('user_id', user.id).order('created_at'),
      db.from('habit_logs').select('*').eq('user_id', user.id),
      db.from('user_settings').select('*').eq('user_id', user.id).maybeSingle(),
    ]);
    if (habitsRes.error) throw new Error(habitsRes.error.message);
    if (logsRes.error) throw new Error(logsRes.error.message);
    if (settingsRes.error) throw new Error(settingsRes.error.message);

    let settings = settingsRes.data as UserSettings | null;
    if (!settings) {
      settings = defaultSettings(user.id, user.email);
      const { error } = await db.from('user_settings').insert(settings);
      if (error) throw new Error(error.message);
    }
    // Keep the user's timezone current so push reminders fire at the right
    // local time. Tolerant: if the timezone column doesn't exist yet (push
    // migration not run), this update fails quietly and nothing breaks.
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && settings.timezone !== tz) {
        const { error } = await db
          .from('user_settings')
          .update({ timezone: tz })
          .eq('user_id', user.id);
        if (!error) settings = { ...settings, timezone: tz };
      }
    } catch {
      /* timezone is best-effort */
    }
    return {
      habits: ((habitsRes.data ?? []) as Habit[]).map(normalizeHabit),
      logs: (logsRes.data ?? []) as HabitLog[],
      settings,
    };
  },
  async saveHabit(rawHabit) {
    const db = requireSupabase();
    const habit = normalizeHabit(rawHabit);
    const { data, error } = await db
      .from('habits')
      .upsert(habit)
      .select()
      .single();
    if (!error) return normalizeHabit(data as Habit);
    // Tolerant fallback: if the repeat_interval_minutes column doesn't
    // exist yet (migration not run), save without it rather than failing.
    if (!/repeat_interval_minutes/.test(error.message)) {
      throw new Error(error.message);
    }
    const { repeat_interval_minutes: _omit, ...legacy } = habit;
    const retry = await db.from('habits').upsert(legacy).select().single();
    if (retry.error) throw new Error(retry.error.message);
    return normalizeHabit({ ...(retry.data as Habit), repeat_interval_minutes: habit.repeat_interval_minutes });
  },
  async deleteHabit(userId, habitId) {
    const db = requireSupabase();
    const { error } = await db
      .from('habits')
      .delete()
      .eq('id', habitId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
  },
  async setLog(userId, habitId, dateKey, done) {
    const db = requireSupabase();
    if (!done) {
      const { error } = await db
        .from('habit_logs')
        .delete()
        .eq('user_id', userId)
        .eq('habit_id', habitId)
        .eq('completion_date', dateKey);
      if (error) throw new Error(error.message);
      return null;
    }
    const log: HabitLog = {
      id: crypto.randomUUID(),
      user_id: userId,
      habit_id: habitId,
      completion_date: dateKey,
      completed_at: new Date().toISOString(),
    };
    const { data, error } = await db
      .from('habit_logs')
      .upsert(log, { onConflict: 'habit_id,completion_date' })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as HabitLog;
  },
  async saveSettings(settings) {
    const db = requireSupabase();
    const { error } = await db.from('user_settings').upsert(settings);
    if (error) throw new Error(error.message);
  },
};

export const store: Store = supabase ? supabaseStore : localStore;
