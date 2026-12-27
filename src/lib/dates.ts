import type { Habit } from './types';

/** Local-time YYYY-MM-DD for a Date (avoids UTC off-by-one issues). */
export function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayKey(): string {
  return toDateKey(new Date());
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function addDays(key: string, n: number): string {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + n);
  return toDateKey(d);
}

/** Is the habit scheduled on this date? */
export function isScheduledOn(habit: Habit, dateKey: string): boolean {
  if (dateKey < habit.start_date) return false;
  const dow = parseDateKey(dateKey).getDay();
  switch (habit.frequency) {
    case 'daily':
      return true;
    case 'weekdays':
      return dow >= 1 && dow <= 5;
    case 'custom':
      return habit.days.includes(dow);
  }
}

export function frequencyLabel(habit: Habit): string {
  if (habit.frequency === 'daily') return 'Every day';
  if (habit.frequency === 'weekdays') return 'Weekdays';
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return habit.days
    .slice()
    .sort((a, b) => a - b)
    .map((d) => names[d])
    .join(' · ');
}

/** "21:00" -> "9:00 PM" */
export function formatTime(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(':').map(Number);
  const h = hRaw ?? 0;
  const m = mRaw ?? 0;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Current streak: consecutive scheduled days completed, counting back from
 * today. If today is scheduled but not done yet, the streak is measured up
 * to yesterday so it doesn't look broken before the day ends.
 */
export function currentStreak(habit: Habit, done: Set<string>, today = todayKey()): number {
  let cursor = today;
  if (isScheduledOn(habit, cursor) && !done.has(cursor)) {
    cursor = addDays(cursor, -1);
  }
  let streak = 0;
  // Walk back at most ~5 years to stay safe.
  for (let i = 0; i < 1830; i++) {
    if (cursor < habit.start_date) break;
    if (isScheduledOn(habit, cursor)) {
      if (done.has(cursor)) streak++;
      else break;
    }
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function longestStreak(habit: Habit, done: Set<string>, today = todayKey()): number {
  let best = 0;
  let run = 0;
  let cursor = habit.start_date;
  for (let i = 0; i < 3650 && cursor <= today; i++) {
    if (isScheduledOn(habit, cursor)) {
      if (done.has(cursor)) {
        run++;
        if (run > best) best = run;
      } else if (cursor !== today) {
        run = 0;
      }
    }
    cursor = addDays(cursor, 1);
  }
  return best;
}

/** Completion rate (0–1) for a habit over the last `windowDays` scheduled days. */
export function completionRate(
  habit: Habit,
  done: Set<string>,
  windowDays: number,
  today = todayKey(),
): { rate: number; doneCount: number; scheduledCount: number } {
  let doneCount = 0;
  let scheduledCount = 0;
  for (let i = 0; i < windowDays; i++) {
    const key = addDays(today, -i);
    if (isScheduledOn(habit, key)) {
      scheduledCount++;
      if (done.has(key)) doneCount++;
    }
  }
  return {
    rate: scheduledCount === 0 ? 0 : doneCount / scheduledCount,
    doneCount,
    scheduledCount,
  };
}
