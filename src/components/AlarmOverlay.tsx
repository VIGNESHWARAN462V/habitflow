import { useEffect } from 'react';
import { startAlarm, stopAlarm } from '../lib/alarm';
import { formatTime } from '../lib/dates';
import type { Habit } from '../lib/types';

interface Props {
  habit: Habit;
  /** HH:MM (24h) slot that triggered this alarm. */
  slotTime: string;
  onMarkDone: () => void;
  onSnooze: () => void;
  onDismiss: () => void;
}

/**
 * Full-screen alarm shown when a habit's reminder time arrives while the
 * app is open. Rings (sound + vibration) until the user acts.
 */
export default function AlarmOverlay({ habit, slotTime, onMarkDone, onSnooze, onDismiss }: Props) {
  useEffect(() => {
    startAlarm();
    return () => stopAlarm();
  }, []);

  return (
    <div className="alarm-overlay" role="alertdialog" aria-modal="true" aria-label={`Alarm: ${habit.title}`}>
      <div className="alarm-card">
        <div className="alarm-icon" style={{ background: `${habit.color}26` }} aria-hidden="true">
          {habit.icon}
        </div>
        <p className="alarm-label">⏰ Reminder · {formatTime(slotTime)}</p>
        <h2 className="alarm-title">{habit.title}</h2>
        {habit.description && <p className="muted alarm-description">{habit.description}</p>}

        <button type="button" className="btn-primary btn-block alarm-done" onClick={onMarkDone}>
          ✓ Mark done
        </button>
        <div className="alarm-actions">
          <button type="button" className="btn-ghost" onClick={onSnooze}>
            Snooze 5 min
          </button>
          <button type="button" className="btn-ghost" onClick={onDismiss}>
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
