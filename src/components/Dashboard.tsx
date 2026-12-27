import { currentStreak, formatTime, frequencyLabel, greeting, isScheduledOn, todayKey } from '../lib/dates';
import { STARTER_IDEAS, type Habit, type StarterIdea } from '../lib/types';

interface Props {
  displayName: string;
  habits: Habit[];
  /** habitId -> set of completed date keys */
  doneByHabit: Map<string, Set<string>>;
  onToggle: (habit: Habit, done: boolean) => void;
  onEdit: (habit: Habit) => void;
  onCreate: (starter: StarterIdea | null) => void;
}

function ProgressRing({ percent }: { percent: number }) {
  const r = 52;
  const circumference = 2 * Math.PI * r;
  const filled = (percent / 100) * circumference;
  return (
    <div className="progress-ring" role="img" aria-label={`Today ${percent}% complete`}>
      <svg viewBox="0 0 120 120" width="120" height="120">
        <circle cx="60" cy="60" r={r} className="ring-track" />
        <circle
          cx="60"
          cy="60"
          r={r}
          className="ring-fill"
          strokeDasharray={`${filled} ${circumference}`}
          transform="rotate(-90 60 60)"
        />
      </svg>
      <div className="ring-label">
        <strong>{percent}%</strong>
        <span>today</span>
      </div>
    </div>
  );
}

export default function Dashboard({ displayName, habits, doneByHabit, onToggle, onEdit, onCreate }: Props) {
  const today = todayKey();
  const todays = habits
    .filter((h) => isScheduledOn(h, today))
    .sort((a, b) => (a.reminder_time ?? '99:99').localeCompare(b.reminder_time ?? '99:99'));
  const completed = todays.filter((h) => doneByHabit.get(h.id)?.has(today)).length;
  const total = todays.length;
  const remaining = total - completed;
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  const dateLabel = new Date()
    .toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
    .toUpperCase();

  return (
    <section className="screen">
      <header className="dashboard-header">
        <p className="date-label">{dateLabel}</p>
        <h1>
          {greeting()}{displayName ? `, ${displayName}` : ''}! 👋
        </h1>
        <p className="muted">Small steps create big changes.</p>
      </header>

      <div className="card progress-card">
        <ProgressRing percent={percent} />
        <div className="progress-stats">
          <div>
            <strong>{total}</strong>
            <span>Total habits</span>
          </div>
          <div>
            <strong>{completed}</strong>
            <span>Completed</span>
          </div>
          <div>
            <strong>{remaining}</strong>
            <span>Remaining</span>
          </div>
        </div>
      </div>

      {habits.length === 0 ? (
        <div className="card empty-state">
          <h2>Start your first habit 🌱</h2>
          <p className="muted">Tap an idea to prefill it, or create your own.</p>
          <div className="starter-grid">
            {STARTER_IDEAS.map((idea) => (
              <button key={idea.title} type="button" className="starter-card" onClick={() => onCreate(idea)}>
                <span className="starter-icon" style={{ background: `${idea.color}22` }}>{idea.icon}</span>
                <strong>{idea.title}</strong>
                <span className="muted">{formatTime(idea.reminder_time)}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <h2 className="section-title">Today's habits</h2>
          {todays.length === 0 && (
            <p className="card muted">No habits scheduled for today. Enjoy your rest day! 🌤️</p>
          )}
          <ul className="habit-list">
            {todays.map((habit) => {
              const done = doneByHabit.get(habit.id)?.has(today) ?? false;
              const streak = currentStreak(habit, doneByHabit.get(habit.id) ?? new Set());
              return (
                <li key={habit.id} className={`habit-card${done ? ' done' : ''}`}>
                  <button
                    type="button"
                    className="habit-check"
                    style={{ borderColor: habit.color, background: done ? habit.color : 'transparent' }}
                    onClick={() => onToggle(habit, !done)}
                    aria-label={done ? `Mark ${habit.title} not done` : `Mark ${habit.title} done`}
                    aria-pressed={done}
                  >
                    {done ? '✓' : ''}
                  </button>
                  <button type="button" className="habit-main" onClick={() => onEdit(habit)}>
                    <span className="habit-icon" style={{ background: `${habit.color}22` }}>{habit.icon}</span>
                    <span className="habit-text">
                      <strong>{habit.title}</strong>
                      <span className="muted">
                        {habit.reminder_enabled && habit.reminder_time
                          ? `⏰ ${formatTime(habit.reminder_time)} · `
                          : ''}
                        {frequencyLabel(habit)}
                        {streak > 0 ? ` · 🔥 ${streak}-day streak` : ''}
                      </span>
                    </span>
                    <span className={done ? 'status-pill done' : 'status-pill'}>
                      {done ? 'Done' : 'Pending'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <button type="button" className="btn-primary btn-block create-btn" onClick={() => onCreate(null)}>
        + Create habit
      </button>
    </section>
  );
}
