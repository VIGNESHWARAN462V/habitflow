import { useState, type FormEvent } from 'react';
import { todayKey } from '../lib/dates';
import {
  CATEGORIES,
  HABIT_COLORS,
  HABIT_ICONS,
  REPEAT_INTERVAL_MAX,
  REPEAT_INTERVAL_MIN,
  REPEAT_INTERVAL_OPTIONS,
  clampRepeatInterval,
  isPresetRepeatInterval,
  normalizeRepeatInterval,
  repeatIntervalLabel,
  type Frequency,
  type Habit,
  type RepeatIntervalMinutes,
  type StarterIdea,
} from '../lib/types';

export interface HabitDraft {
  title: string;
  description: string;
  icon: string;
  color: string;
  category: string;
  frequency: Frequency;
  days: number[];
  start_date: string;
  reminder_time: string | null;
  reminder_enabled: boolean;
  repeat_if_missed: boolean;
  repeat_interval_minutes: RepeatIntervalMinutes;
}

interface Props {
  /** Existing habit when editing, null when creating. */
  habit: Habit | null;
  /** Prefill when creating from a starter idea. */
  starter: StarterIdea | null;
  onSave: (draft: HabitDraft) => Promise<void>;
  onDelete: (() => Promise<void>) | null;
  onClose: () => void;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function HabitForm({ habit, starter, onSave, onDelete, onClose }: Props) {
  const [title, setTitle] = useState(habit?.title ?? starter?.title ?? '');
  const [description, setDescription] = useState(habit?.description ?? starter?.description ?? '');
  const [icon, setIcon] = useState(habit?.icon ?? starter?.icon ?? '🎯');
  const [color, setColor] = useState(habit?.color ?? starter?.color ?? HABIT_COLORS[0]);
  const [category, setCategory] = useState(habit?.category ?? starter?.category ?? 'Health');
  const [frequency, setFrequency] = useState<Frequency>(habit?.frequency ?? 'daily');
  const [days, setDays] = useState<number[]>(habit?.days ?? [1, 2, 3, 4, 5]);
  const [startDate, setStartDate] = useState(habit?.start_date ?? todayKey());
  const [reminderEnabled, setReminderEnabled] = useState(
    habit?.reminder_enabled ?? Boolean(starter),
  );
  const [reminderTime, setReminderTime] = useState(
    habit?.reminder_time ?? starter?.reminder_time ?? '09:00',
  );
  const initialInterval = habit ? normalizeRepeatInterval(habit) : 60;
  // 'custom' when the habit already has a non-preset interval, so editing
  // it opens with Custom selected and the value filled in.
  const [repeatChoice, setRepeatChoice] = useState<string>(
    isPresetRepeatInterval(initialInterval) ? String(initialInterval) : 'custom',
  );
  const [customMinutes, setCustomMinutes] = useState<string>(
    isPresetRepeatInterval(initialInterval) ? '45' : String(initialInterval),
  );
  const customValue = Number(customMinutes);
  const customValid =
    Number.isInteger(customValue) &&
    customValue >= REPEAT_INTERVAL_MIN &&
    customValue <= REPEAT_INTERVAL_MAX;
  const repeatInterval: RepeatIntervalMinutes =
    repeatChoice === 'custom'
      ? customValid
        ? customValue
        : clampRepeatInterval(customValue || REPEAT_INTERVAL_MIN)
      : Number(repeatChoice);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function toggleDay(d: number) {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Give your habit a name.');
      return;
    }
    if (frequency === 'custom' && days.length === 0) {
      setError('Pick at least one day.');
      return;
    }
    if (reminderEnabled && repeatChoice === 'custom' && !customValid) {
      setError(
        `Custom repeat must be between ${REPEAT_INTERVAL_MIN} and ${REPEAT_INTERVAL_MAX} minutes.`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave({
        title: title.trim(),
        description: description.trim(),
        icon,
        color,
        category,
        frequency,
        days: frequency === 'custom' ? days : frequency === 'weekdays' ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6],
        start_date: startDate,
        reminder_time: reminderEnabled ? reminderTime : null,
        reminder_enabled: reminderEnabled,
        repeat_if_missed: repeatInterval > 0,
        repeat_interval_minutes: repeatInterval,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the habit.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!onDelete) return;
    if (!window.confirm(`Delete “${title}” and its history?`)) return;
    setBusy(true);
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the habit.');
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={habit ? 'Edit habit' : 'Create habit'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>{habit ? 'Edit habit' : 'Create habit'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <form onSubmit={handleSubmit} className="habit-form">
          <label>
            Habit name
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Drink 3L water"
              required
              autoFocus
            />
          </label>

          <label>
            Description <span className="optional">(optional)</span>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Why this habit matters"
            />
          </label>

          <fieldset>
            <legend>Icon</legend>
            <div className="icon-picker">
              {HABIT_ICONS.map((i) => (
                <button
                  key={i}
                  type="button"
                  className={icon === i ? 'picker-btn selected' : 'picker-btn'}
                  onClick={() => setIcon(i)}
                  aria-label={`Icon ${i}`}
                  aria-pressed={icon === i}
                >
                  {i}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>Colour</legend>
            <div className="color-picker">
              {HABIT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={color === c ? 'color-btn selected' : 'color-btn'}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                  aria-label={`Colour ${c}`}
                  aria-pressed={color === c}
                />
              ))}
            </div>
          </fieldset>

          <div className="form-row">
            <label>
              Category
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Start date
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </label>
          </div>

          <fieldset>
            <legend>Frequency</legend>
            <div className="segmented">
              {(['daily', 'weekdays', 'custom'] as Frequency[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={frequency === f ? 'active' : ''}
                  onClick={() => setFrequency(f)}
                  aria-pressed={frequency === f}
                >
                  {f === 'daily' ? 'Daily' : f === 'weekdays' ? 'Weekdays' : 'Custom days'}
                </button>
              ))}
            </div>
            {frequency === 'custom' && (
              <div className="day-picker">
                {DAY_NAMES.map((name, d) => (
                  <button
                    key={name}
                    type="button"
                    className={days.includes(d) ? 'day-btn selected' : 'day-btn'}
                    onClick={() => toggleDay(d)}
                    aria-pressed={days.includes(d)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </fieldset>

          <fieldset>
            <legend>Reminder</legend>
            <label className="switch-row">
              <span>Remind me</span>
              <input
                type="checkbox"
                checked={reminderEnabled}
                onChange={(e) => setReminderEnabled(e.target.checked)}
              />
            </label>
            {reminderEnabled && (
              <>
                <label>
                  Reminder time
                  <input
                    type="time"
                    value={reminderTime}
                    onChange={(e) => setReminderTime(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Repeat reminder
                  <select
                    value={repeatChoice}
                    onChange={(e) => setRepeatChoice(e.target.value)}
                  >
                    {REPEAT_INTERVAL_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                    <option value="custom">Custom…</option>
                  </select>
                  <span className="optional">
                    Keeps reminding until you mark it done.
                  </span>
                </label>
                {repeatChoice === 'custom' && (
                  <label>
                    Repeat every (minutes)
                    <input
                      type="number"
                      min={REPEAT_INTERVAL_MIN}
                      max={REPEAT_INTERVAL_MAX}
                      step={5}
                      value={customMinutes}
                      onChange={(e) => setCustomMinutes(e.target.value)}
                      required
                    />
                    <span className="optional">
                      {customValid
                        ? `Remind me every ${repeatIntervalLabel(customValue)} until done.`
                        : `Enter ${REPEAT_INTERVAL_MIN}–${REPEAT_INTERVAL_MAX} minutes (e.g. 45, or 90 for 1 hr 30 min).`}
                    </span>
                  </label>
                )}
              </>
            )}
          </fieldset>

          {error && <p className="form-error" role="alert">{error}</p>}

          <button type="submit" className="btn-primary btn-block" disabled={busy}>
            {busy ? 'Saving…' : habit ? 'Save changes' : 'Create habit'}
          </button>
          {onDelete && (
            <button type="button" className="btn-danger btn-block" onClick={handleDelete} disabled={busy}>
              Delete habit
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
