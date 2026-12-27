import { Capacitor } from '@capacitor/core';
import { NativeBiometric } from '@capgo/capacitor-native-biometric';

/**
 * App lock (per device, per account).
 *
 * - PIN lock works everywhere (web/PWA + native): a 4–6 digit PIN is
 *   stretched with PBKDF2-SHA-256 (150k iterations, random 16-byte salt)
 *   and only the salt + derived hash are kept in localStorage — the PIN
 *   itself is never stored or sent anywhere.
 * - On the native apps, Face ID / fingerprint unlock can be enabled on
 *   top of the PIN (@capgo/capacitor-native-biometric, verifyIdentity).
 *   Biometrics are a convenience unlock only; the PIN always remains as
 *   fallback, and "Forgot PIN" signs out (the account password is the
 *   root credential, so nobody can brick themselves out of their data).
 *
 * This is a device-level privacy lock (someone picking up your unlocked
 * phone), not a replacement for account security: data protection still
 * comes from Supabase Auth + Row Level Security. See docs/SECURITY.md.
 */

const KEY_PREFIX = 'habitflow:app-lock:';
const PBKDF2_ITERATIONS = 150_000;

export interface AppLockConfig {
  salt: string; // hex
  hash: string; // hex, PBKDF2-SHA-256 derived
  iterations: number;
  biometric: boolean;
}

function storageKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

export function getAppLockConfig(userId: string): AppLockConfig | null {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockConfig>;
    if (
      typeof parsed.salt !== 'string' ||
      typeof parsed.hash !== 'string' ||
      typeof parsed.iterations !== 'number'
    ) {
      return null;
    }
    return {
      salt: parsed.salt,
      hash: parsed.hash,
      iterations: parsed.iterations,
      biometric: parsed.biometric === true,
    };
  } catch {
    return null;
  }
}

export function isAppLockEnabled(userId: string): boolean {
  return getAppLockConfig(userId) !== null;
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function derivePinHash(pin: string, saltHex: string, iterations: number): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: fromHex(saltHex) as BufferSource,
      iterations,
    },
    keyMaterial,
    256,
  );
  return toHex(new Uint8Array(bits));
}

/** Constant-time-ish comparison so PIN checks don't leak via timing. */
function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function saveConfig(userId: string, config: AppLockConfig): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(config));
}

/** Set (or replace) the PIN. Caller verifies the current PIN first when
 *  one already exists. Preserves the biometric preference. */
export async function setAppLockPin(userId: string, pin: string): Promise<void> {
  if (!isValidPin(pin)) throw new Error('PIN must be 4 to 6 digits.');
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await derivePinHash(pin, salt, PBKDF2_ITERATIONS);
  const existing = getAppLockConfig(userId);
  saveConfig(userId, {
    salt,
    hash,
    iterations: PBKDF2_ITERATIONS,
    biometric: existing?.biometric ?? false,
  });
}

export async function verifyAppLockPin(userId: string, pin: string): Promise<boolean> {
  const config = getAppLockConfig(userId);
  if (!config) return true; // No lock configured — nothing to verify.
  const hash = await derivePinHash(pin, config.salt, config.iterations);
  return hashesEqual(hash, config.hash);
}

/** Remove the lock entirely. Caller must verify the PIN first, except for
 *  the "Forgot PIN → sign out" escape hatch. */
export function clearAppLock(userId: string): void {
  localStorage.removeItem(storageKey(userId));
}

export function setBiometricUnlock(userId: string, enabled: boolean): void {
  const config = getAppLockConfig(userId);
  if (!config) return;
  saveConfig(userId, { ...config, biometric: enabled });
}

// ---------------------------------------------------------------------------
// Biometric unlock (native apps only)
// ---------------------------------------------------------------------------

export function isBiometricSupportedPlatform(): boolean {
  return Capacitor.isNativePlatform();
}

/** True when the device has enrolled biometrics ready to use. */
export async function isBiometricAvailable(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const result = await NativeBiometric.isAvailable({ useFallback: false });
    return result.isAvailable;
  } catch {
    return false;
  }
}

/** Show the native Face ID / fingerprint prompt. Resolves true on success. */
export async function biometricUnlock(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await NativeBiometric.verifyIdentity({
      reason: 'Unlock HabitFlow',
      title: 'Unlock HabitFlow',
      subtitle: 'Use Face ID or fingerprint to unlock',
      negativeButtonText: 'Use PIN',
      useFallback: false,
    });
    return true;
  } catch {
    return false;
  }
}
