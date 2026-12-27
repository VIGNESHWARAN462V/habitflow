export type Frequency = 'daily' | 'weekdays' | 'custom';
export type Theme = 'system' | 'dark' | 'light';

/** How often an incomplete habit's reminder repeats: 0 = never repeat. */
export type RepeatIntervalMinutes = 0 | 30 | 60 | 120;

export const REPEAT_INTERVAL_OPTIONS: { value: RepeatIntervalMinutes; label: string }[] = [
  { value: 0, label: "Don't repeat" },
  { value: 30, label: 'Every 30 minutes' },
  { value: 60, label: 'Every 1 hour' },
  { value: 120, label: 'Every 2 hours' },
];

/**
 * Resolve a habit's repeat interval, back-compatible with habits saved
 * before the column existed: repeat_if_missed=true meant hourly repeats,
 * false meant no repeat.
 */
export function normalizeRepeatInterval(habit: {
  repeat_interval_minutes?: number | null;
  repeat_if_missed?: boolean | null;
}): RepeatIntervalMinutes {
  const v = habit.repeat_interval_minutes;
  if (v === 0 || v === 30 || v === 60 || v === 120) return v;
  return habit.repeat_if_missed === false ? 0 : 60;
}

export function repeatIntervalLabel(minutes: number): string {
  switch (minutes) {
    case 30:
      return '30 minutes';
    case 60:
      return '1 hour';
    case 120:
      return '2 hours';
    default:
      return '';
  }
}

export interface Habit {
  id: string;
  user_id: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  category: string;
  frequency: Frequency;
  /** Days of week the habit runs, 0 = Sunday … 6 = Saturday. Used when frequency is 'custom'. */
  days: number[];
  start_date: string; // YYYY-MM-DD
  reminder_time: string | null; // HH:MM (24h)
  reminder_enabled: boolean;
  repeat_if_missed: boolean;
  /** Minutes between repeat reminders until done; 0 = never repeat.
   *  Kept in sync with repeat_if_missed (true when > 0). */
  repeat_interval_minutes: RepeatIntervalMinutes;
  created_at: string;
}

export interface HabitLog {
  id: string;
  user_id: string;
  habit_id: string;
  completion_date: string; // YYYY-MM-DD
  completed_at: string; // ISO timestamp
}

export interface UserSettings {
  user_id: string;
  display_name: string;
  notifications_enabled: boolean;
  theme: Theme;
  /** IANA timezone (e.g. 'Asia/Kolkata'); used to time push reminders.
   *  Optional so settings still load before the push migration runs. */
  timezone?: string;
}

export interface AppData {
  habits: Habit[];
  logs: HabitLog[];
  settings: UserSettings;
}

export interface SessionUser {
  id: string;
  email: string;
}

export const CATEGORIES = [
  'Health',
  'Fitness',
  'Learning',
  'Productivity',
  'Mindfulness',
  'Finance',
  'Social',
  'Other',
] as const;

export const HABIT_ICONS = [
  '🏃', '💧', '📚', '💻', '🌅', '🌙', '🧘', '🥗',
  '💪', '✍️', '🎸', '💰', '🧠', '🚶', '🦷', '📵',
  '🎯', '❤️', '☀️', '🍎', '🏋️', '📖', '🎨', '⏰',
];

export const HABIT_COLORS = [
  '#6c4cf1', '#0ea5e9', '#10b981', '#f59e0b',
  '#ef4444', '#ec4899', '#14b8a6', '#f97316',
];

export interface StarterIdea {
  title: string;
  description: string;
  icon: string;
  color: string;
  category: string;
  reminder_time: string;
}

export const STARTER_IDEAS: StarterIdea[] = [
  { title: 'Morning Exercise', description: 'Move your body for at least 20 minutes', icon: '🏃', color: '#10b981', category: 'Fitness', reminder_time: '06:00' },
  { title: 'Drink Water', description: 'Drink 3 litres of water through the day', icon: '💧', color: '#0ea5e9', category: 'Health', reminder_time: '10:00' },
  { title: 'Read 10 Pages', description: 'Read 10 pages of a book', icon: '📚', color: '#f59e0b', category: 'Learning', reminder_time: '20:00' },
  { title: 'Learn JavaScript', description: 'Practice JavaScript for 30 minutes', icon: '💻', color: '#6c4cf1', category: 'Learning', reminder_time: '21:00' },
  { title: 'Wake Up Early', description: 'Get out of bed at your target time', icon: '🌅', color: '#f97316', category: 'Productivity', reminder_time: '05:30' },
  { title: 'Sleep Early', description: 'Be in bed by your target time', icon: '🌙', color: '#ec4899', category: 'Health', reminder_time: '22:30' },
];

export function defaultSettings(userId: string, email: string): UserSettings {
  return {
    user_id: userId,
    display_name: email.split('@')[0] ?? '',
    notifications_enabled: true,
    theme: 'system',
  };
}
