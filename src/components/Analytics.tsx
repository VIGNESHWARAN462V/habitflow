import { useMemo } from 'react';
import { addDays, completionRate, currentStreak, isScheduledOn, todayKey } from '../lib/dates';
import type { Habit } from '../lib/types';

interface Props {
  habits: Habit[];
  doneByHabit: Map<string, Set<string>>;
}

export default function Analytics({ habits, doneByHabit }: Props) {
  const today = todayKey();

  const last7 = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const key = addDays(today, i - 6);
      let scheduled = 0;
      let done = 0;
      for (const habit of habits) {
        if (isScheduledOn(habit, key)) {
          scheduled++;
          if (doneByHabit.get(habit.id)?.has(key)) done++;
        }
      }
      const label = new Date(`${key}T00:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' });
      return { key, label, scheduled, done, percent: scheduled === 0 ? 0 : Math.round((done / scheduled) * 100) };
    });
  }, [habits, doneByHabit, today]);

  const perHabit = habits.map((habit) => {
    const done = doneByHabit.get(habit.id) ?? new Set<string>();
    return {
      habit,
      week: completionRate(habit, done, 7, today),
      month: completionRate(habit, done, 30, today),
      streak: currentStreak(habit, done, today),
    };
  });

  const best = perHabit
    .filter((p) => p.month.scheduledCount > 0)
    .sort((a, b) => b.month.rate - a.month.rate)[0];

  const weekTotals = perHabit.reduce(
    (acc, p) => ({ done: acc.done + p.week.doneCount, scheduled: acc.scheduled + p.week.scheduledCount }),
    { done: 0, scheduled: 0 },
  );
  const monthTotals = perHabit.reduce(
    (acc, p) => ({ done: acc.done + p.month.doneCount, scheduled: acc.scheduled + p.month.scheduledCount }),
    { done: 0, scheduled: 0 },
  );
  const weekPercent = weekTotals.scheduled === 0 ? 0 : Math.round((weekTotals.done / weekTotals.scheduled) * 100);
  const monthPercent = monthTotals.scheduled === 0 ? 0 : Math.round((monthTotals.done / monthTotals.scheduled) * 100);
  const bestDay = last7.filter((d) => d.scheduled > 0).sort((a, b) => b.percent - a.percent)[0];

  if (habits.length === 0) {
    return (
      <section className="screen">
        <h1 className="screen-title">Analytics</h1>
        <p className="card muted">Create a habit first — your progress charts will appear here. 📈</p>
      </section>
    );
  }

  return (
    <section className="screen">
      <h1 className="screen-title">Analytics</h1>

      <div className="stat-grid">
        <div className="card stat-card">
          <strong>{weekPercent}%</strong>
          <span>This week</span>
          <span className="muted">{weekTotals.done}/{weekTotals.scheduled} done</span>
        </div>
        <div className="card stat-card">
          <strong>{monthPercent}%</strong>
          <span>Last 30 days</span>
          <span className="muted">{monthTotals.done}/{monthTotals.scheduled} done</span>
        </div>
        <div className="card stat-card">
          <strong>{best ? `${best.habit.icon} ${best.habit.title}` : '—'}</strong>
          <span>Best habit</span>
          <span className="muted">{best ? `${Math.round(best.month.rate * 100)}% this month` : ''}</span>
        </div>
      </div>

      <div className="card">
        <h2 className="card-title">Last 7 days</h2>
        <div className="bar-chart" role="img" aria-label="Daily completion percentage for the last 7 days">
          {last7.map((day) => (
            <div key={day.key} className="bar-col">
              <span className="bar-value">{day.scheduled === 0 ? '–' : `${day.percent}%`}</span>
              <div className="bar-track">
                <div className="bar-fill" style={{ height: `${day.percent}%` }} />
              </div>
              <span className="bar-label">{day.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h2 className="card-title">Per habit</h2>
        <ul className="analytics-list">
          {perHabit.map(({ habit, week, month, streak }) => (
            <li key={habit.id}>
              <span className="habit-icon" style={{ background: `${habit.color}22` }}>{habit.icon}</span>
              <div className="analytics-habit">
                <strong>{habit.title}</strong>
                <div className="meter">
                  <div className="meter-fill" style={{ width: `${Math.round(month.rate * 100)}%`, background: habit.color }} />
                </div>
                <span className="muted">
                  Week {Math.round(week.rate * 100)}% · Month {Math.round(month.rate * 100)}%
                  {streak > 0 ? ` · 🔥 ${streak}-day streak` : ''}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="card insights">
        <h2 className="card-title">Insights 💡</h2>
        <ul>
          {best && (
            <li>
              <strong>{best.habit.title}</strong> is your strongest habit at{' '}
              {Math.round(best.month.rate * 100)}% over the last 30 days. Keep it going!
            </li>
          )}
          {bestDay && bestDay.percent > 0 && (
            <li>
              Your best day this week hit <strong>{bestDay.percent}%</strong> completion.
            </li>
          )}
          {weekPercent >= 80 ? (
            <li>Excellent consistency this week — you're building real momentum. 🚀</li>
          ) : weekPercent >= 50 ? (
            <li>Good progress. Completing one extra habit a day would push you past 80%.</li>
          ) : (
            <li>Small steps: pick your easiest habit and protect its streak first.</li>
          )}
        </ul>
      </div>
    </section>
  );
}
