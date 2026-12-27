/**
 * In-app alarm engine: a looping WebAudio alarm tone + vibration that
 * rings while HabitFlow is open at a habit's reminder time.
 *
 * This complements Web Push: push notifications reach the phone when the
 * app is closed, while this alarm rings (sound + vibration) when the app
 * is open. iPhone web apps cannot ring a true alarm while closed, and
 * browsers only allow audio after a user gesture — so the AudioContext
 * must be unlocked from a tap (Settings button, or any tap in the app).
 *
 * The on/off choice is per device (localStorage), since whether sound can
 * play depends on this device/browser, not the account.
 */

const ENABLED_KEY = 'habitflow:alarm-enabled';

let audioCtx: AudioContext | null = null;
let beepTimer: number | null = null;
let vibrateTimer: number | null = null;
let ringing = false;

/** Alarm is on by default; only an explicit "off" in Settings disables it. */
export function isAlarmEnabled(): boolean {
  try {
    return window.localStorage.getItem(ENABLED_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setAlarmEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // Storage unavailable (private mode etc.) — alarm still works this session.
  }
  if (!enabled) stopAlarm();
}

function getAudioContext(): AudioContext | null {
  if (audioCtx) return audioCtx;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  audioCtx = new Ctor();
  return audioCtx;
}

/**
 * Create/resume the AudioContext. Must be called from a user gesture
 * (tap/click/key) for the browser to allow sound later.
 * Returns true when audio is ready to play.
 */
export async function unlockAlarm(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    // iOS also parks the context in 'interrupted' after backgrounding or
    // a phone call; resume from anything except running/closed.
    if (ctx.state !== 'running' && ctx.state !== 'closed') await ctx.resume();
  } catch {
    return false;
  }
  return ctx.state === 'running';
}

export function isAlarmUnlocked(): boolean {
  return audioCtx !== null && audioCtx.state === 'running';
}

export function isAlarmRinging(): boolean {
  return ringing;
}

/** One burst of three beeps (880 Hz / 1175 Hz alternating), ~0.9s total. */
function beepBurst(ctx: AudioContext): void {
  const start = ctx.currentTime + 0.02;
  for (let i = 0; i < 3; i++) {
    const t = start + i * 0.32;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = i === 1 ? 1174.66 : 880;
    // Short attack/decay envelope so beeps don't click.
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.5, t + 0.02);
    gain.gain.setValueAtTime(0.5, t + 0.18);
    gain.gain.linearRampToValueAtTime(0, t + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.26);
  }
}

function vibrateBurst(): void {
  try {
    navigator.vibrate?.([300, 150, 300, 150, 600]);
  } catch {
    // Vibration unsupported (e.g. iPhone Safari) — sound still rings.
  }
}

/**
 * Start ringing: alarm tone bursts + vibration, looping until stopAlarm().
 * Safe to call repeatedly. If audio is still locked (no gesture yet) the
 * vibration and overlay still happen, and sound starts once unlocked.
 */
export function startAlarm(): void {
  if (ringing) return;
  ringing = true;
  const ctx = getAudioContext();
  if (ctx) {
    if (ctx.state !== 'running' && ctx.state !== 'closed') {
      void ctx.resume().catch(() => {});
    }
    beepBurst(ctx);
    beepTimer = window.setInterval(() => {
      if (ctx.state === 'running') beepBurst(ctx);
    }, 1500);
  }
  vibrateBurst();
  vibrateTimer = window.setInterval(vibrateBurst, 1800);
}

export function stopAlarm(): void {
  ringing = false;
  if (beepTimer !== null) {
    window.clearInterval(beepTimer);
    beepTimer = null;
  }
  if (vibrateTimer !== null) {
    window.clearInterval(vibrateTimer);
    vibrateTimer = null;
  }
  try {
    navigator.vibrate?.(0);
  } catch {
    // Ignore — nothing to stop on unsupported devices.
  }
}

/** Unlock audio and ring briefly so the user can hear the alarm. */
export async function playTestAlarm(durationMs = 2000): Promise<boolean> {
  const unlocked = await unlockAlarm();
  startAlarm();
  window.setTimeout(stopAlarm, durationMs);
  return unlocked;
}
