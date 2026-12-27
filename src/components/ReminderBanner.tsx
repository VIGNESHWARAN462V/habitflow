import { formatTime } from '../lib/dates';
import { normalizeRepeatInterval, repeatIntervalLabel, type Habit } from '../lib/types';

interface Props {
  habit: Habit;
  onMarkDone: (habit: Habit) => void;
  onRemindLater: (habit: Habit) => void;
}

/** Smart in-app reminder shown when a habit's reminder time has passed. */
export default function ReminderBanner({ habit, onMarkDone, onRemindLater }: Props) {
  const interval = normalizeRepeatInterval(habit);
  return (
    <div className="reminder-banner" role="alert">
      <div className="reminder-text">
        <strong>
          {habit.icon} Time for {habit.title}!
        </strong>
        <span>
          {habit.reminder_time ? `Reminder was ${formatTime(habit.reminder_time)}. ` : ''}
          {habit.description || 'You can do it — one small step.'}
        </span>
      </div>
      <div className="reminder-actions">
        <button type="button" className="btn-primary" onClick={() => onMarkDone(habit)}>
          Mark done
        </button>
        <button type="button" className="btn-ghost" onClick={() => onRemindLater(habit)}>
          {interval > 0 ? `Remind again in ${repeatIntervalLabel(interval)}` : 'Remind later'}
        </button>
      </div>
    </div>
  );
}
