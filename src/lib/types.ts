export type Frequency = 'daily' | 'weekdays' | 'custom';
export type Theme = 'system' | 'dark' | 'light';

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
