import { currentStreak, longestStreak } from '../lib/dates';
import type { Habit, HabitLog } from '../lib/types';

interface Props {
  habits: Habit[];
  logs: HabitLog[];
  doneByHabit: Map<string, Set<string>>;
}

const POINTS_PER_COMPLETION = 10;
const POINTS_PER_LEVEL = 200;

interface Badge {
  id: string;
  icon: string;
  title: string;
  description: string;
  earned: boolean;
}

export default function Awards({ habits, logs, doneByHabit }: Props) {
  const points = logs.length * POINTS_PER_COMPLETION;
  const level = Math.floor(points / POINTS_PER_LEVEL) + 1;
  const intoLevel = points % POINTS_PER_LEVEL;
  const levelPercent = Math.round((intoLevel / POINTS_PER_LEVEL) * 100);

  const bestCurrent = habits.reduce(
    (max, h) => Math.max(max, currentStreak(h, doneByHabit.get(h.id) ?? new Set())),
    0,
  );
  const bestLongest = habits.reduce(
    (max, h) => Math.max(max, longestStreak(h, doneByHabit.get(h.id) ?? new Set())),
    0,
  );

  const badges: Badge[] = [
    { id: 'first', icon: '🌱', title: 'First step', description: 'Complete your first habit', earned: logs.length >= 1 },
    { id: 'streak3', icon: '🔥', title: '3-day streak', description: 'Keep any habit going for 3 days', earned: bestLongest >= 3 },
    { id: 'streak7', icon: '⚡', title: '7-day streak', description: 'A full week of consistency', earned: bestLongest >= 7 },
    { id: 'streak30', icon: '🏆', title: '30-day streak', description: 'A whole month — habit formed!', earned: bestLongest >= 30 },
    { id: 'done10', icon: '🎯', title: '10 completions', description: 'Complete habits 10 times', earned: logs.length >= 10 },
    { id: 'done50', icon: '💪', title: '50 completions', description: 'Complete habits 50 times', earned: logs.length >= 50 },
    { id: 'done100', icon: '👑', title: '100 completions', description: 'Complete habits 100 times', earned: logs.length >= 100 },
    { id: 'habits5', icon: '🧩', title: 'Habit builder', description: 'Track 5 habits at once', earned: habits.length >= 5 },
  ];

  return (
    <section className="screen">
      <h1 className="screen-title">Achievements</h1>

      <div className="card level-card">
        <div className="level-badge">Lv {level}</div>
        <div className="level-info">
          <strong>{points} points</strong>
          <span className="muted">
            {POINTS_PER_LEVEL - intoLevel} points to level {level + 1} · +{POINTS_PER_COMPLETION} per completion
          </span>
          <div className="meter">
            <div className="meter-fill" style={{ width: `${levelPercent}%` }} />
          </div>
        </div>
      </div>

      <div className="stat-grid">
        <div className="card stat-card">
          <strong>🔥 {bestCurrent}</strong>
          <span>Best current streak</span>
        </div>
        <div className="card stat-card">
          <strong>🏅 {bestLongest}</strong>
          <span>Longest streak ever</span>
        </div>
        <div className="card stat-card">
          <strong>{logs.length}</strong>
          <span>Total completions</span>
        </div>
      </div>

      <h2 className="section-title">Badges</h2>
      <div className="badge-grid">
        {badges.map((badge) => (
          <div key={badge.id} className={`card badge-card${badge.earned ? ' earned' : ' locked'}`}>
            <span className="badge-icon">{badge.icon}</span>
            <strong>{badge.title}</strong>
            <span className="muted">{badge.description}</span>
            <span className={badge.earned ? 'status-pill done' : 'status-pill'}>
              {badge.earned ? 'Earned ✓' : 'Locked'}
            </span>
          </div>
        ))}
      </div>

      {habits.length > 0 && (
        <>
          <h2 className="section-title">Streaks by habit</h2>
          <ul className="habit-list">
            {habits.map((habit) => {
              const done = doneByHabit.get(habit.id) ?? new Set<string>();
              return (
                <li key={habit.id} className="habit-card">
                  <div className="habit-main static">
                    <span className="habit-icon" style={{ background: `${habit.color}22` }}>{habit.icon}</span>
                    <span className="habit-text">
                      <strong>{habit.title}</strong>
                      <span className="muted">
                        Current 🔥 {currentStreak(habit, done)} days · Longest 🏅 {longestStreak(habit, done)} days
                      </span>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
