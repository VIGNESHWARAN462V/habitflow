import { useMemo, useState } from 'react';
import { isScheduledOn, toDateKey, todayKey } from '../lib/dates';
import type { Habit } from '../lib/types';

interface Props {
  habits: Habit[];
  doneByHabit: Map<string, Set<string>>;
  /** Toggle a habit on a (past or today) date — backfilling history. */
  onToggleOnDate: (habit: Habit, dateKey: string, done: boolean) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function CalendarView({ habits, doneByHabit, onToggleOnDate }: Props) {
  const today = todayKey();
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selected, setSelected] = useState(today);

  const cells = useMemo(() => {
    const first = new Date(cursor.year, cursor.month, 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
    const result: (string | null)[] = [];
    for (let i = 0; i < startOffset; i++) result.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      result.push(toDateKey(new Date(cursor.year, cursor.month, d)));
    }
    return result;
  }, [cursor]);

  function dayStats(dateKey: string): { scheduled: number; done: number } {
    let scheduled = 0;
    let done = 0;
    for (const habit of habits) {
      if (isScheduledOn(habit, dateKey)) {
        scheduled++;
        if (doneByHabit.get(habit.id)?.has(dateKey)) done++;
      }
    }
    return { scheduled, done };
  }

  function moveMonth(delta: number) {
    setCursor((c) => {
      const d = new Date(c.year, c.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  }

  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
  const selectedHabits = habits.filter((h) => isScheduledOn(h, selected));
  const selectedLabel = new Date(`${selected}T00:00:00`).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  return (
    <section className="screen">
      <h1 className="screen-title">Calendar</h1>

      <div className="card">
        <div className="calendar-header">
          <button type="button" className="icon-btn" onClick={() => moveMonth(-1)} aria-label="Previous month">‹</button>
          <strong>{monthLabel}</strong>
          <button type="button" className="icon-btn" onClick={() => moveMonth(1)} aria-label="Next month">›</button>
        </div>
        <div className="calendar-grid calendar-weekdays">
          {WEEKDAYS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="calendar-grid">
          {cells.map((dateKey, i) => {
            if (!dateKey) return <span key={`empty-${i}`} />;
            const { scheduled, done } = dayStats(dateKey);
            const state =
              scheduled === 0 ? 'none' : done === scheduled ? 'full' : done > 0 ? 'partial' : dateKey < today ? 'missed' : 'none';
            return (
              <button
                key={dateKey}
                type="button"
                className={`calendar-day ${state}${dateKey === selected ? ' selected' : ''}${dateKey === today ? ' today' : ''}`}
                onClick={() => setSelected(dateKey)}
                aria-label={`${dateKey}: ${done} of ${scheduled} habits done`}
                aria-pressed={dateKey === selected}
              >
                {Number(dateKey.slice(8))}
              </button>
            );
          })}
        </div>
        <div className="calendar-legend">
          <span><i className="dot full" /> All done</span>
          <span><i className="dot partial" /> Some done</span>
          <span><i className="dot missed" /> Missed</span>
        </div>
      </div>

      <h2 className="section-title">{selectedLabel}</h2>
      {selected > today ? (
        <p className="card muted">This day is in the future — habits will appear here when it arrives.</p>
      ) : selectedHabits.length === 0 ? (
        <p className="card muted">No habits were scheduled on this day.</p>
      ) : (
        <ul className="habit-list">
          {selectedHabits.map((habit) => {
            const done = doneByHabit.get(habit.id)?.has(selected) ?? false;
            return (
              <li key={habit.id} className={`habit-card${done ? ' done' : ''}`}>
                <button
                  type="button"
                  className="habit-check"
                  style={{ borderColor: habit.color, background: done ? habit.color : 'transparent' }}
                  onClick={() => onToggleOnDate(habit, selected, !done)}
                  aria-label={done ? `Mark ${habit.title} not done on ${selected}` : `Mark ${habit.title} done on ${selected}`}
                  aria-pressed={done}
                >
                  {done ? '✓' : ''}
                </button>
                <div className="habit-main static">
                  <span className="habit-icon" style={{ background: `${habit.color}22` }}>{habit.icon}</span>
                  <span className="habit-text">
                    <strong>{habit.title}</strong>
                    <span className="muted">{done ? 'Completed' : 'Tap the circle to backfill'}</span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
