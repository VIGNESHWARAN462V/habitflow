import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  biometricUnlock,
  getAppLockConfig,
  isBiometricAvailable,
  verifyAppLockPin,
} from '../lib/appLock';
import type { SessionUser } from '../lib/types';

interface Props {
  user: SessionUser;
  onUnlock: () => void;
  /** Escape hatch: clears the lock and signs out (account password is the
   *  root credential, so a forgotten PIN never bricks the account). */
  onForgotPin: () => void;
}

export default function LockScreen({ user, onUnlock, onForgotPin }: Props) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [biometricReady, setBiometricReady] = useState(false);
  const biometricTried = useRef(false);

  const biometricEnabled = getAppLockConfig(user.id)?.biometric === true;

  async function tryBiometric() {
    setBusy(true);
    const ok = await biometricUnlock();
    setBusy(false);
    if (ok) onUnlock();
  }

  // Offer Face ID / fingerprint immediately when enabled and available.
  useEffect(() => {
    if (!biometricEnabled || biometricTried.current) return;
    biometricTried.current = true;
    let cancelled = false;
    isBiometricAvailable().then((available) => {
      if (cancelled || !available) return;
      setBiometricReady(true);
      void tryBiometric();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [biometricEnabled]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (await verifyAppLockPin(user.id, pin)) {
        onUnlock();
      } else {
        setError('Incorrect PIN. Try again.');
        setPin('');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="auth-logo" aria-hidden="true">🔒</div>
        <h1>HabitFlow is locked</h1>
        <p className="auth-tagline">Enter your PIN to continue, {user.email}.</p>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            PIN
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]*"
              maxLength={6}
              required
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="4–6 digit PIN"
              aria-label="App lock PIN"
            />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="btn-primary btn-block" disabled={busy || pin.length < 4}>
            {busy ? 'Checking…' : 'Unlock'}
          </button>
        </form>

        {biometricEnabled && biometricReady && (
          <button
            type="button"
            className="btn-ghost btn-block"
            onClick={() => void tryBiometric()}
            disabled={busy}
          >
            Use Face ID / fingerprint
          </button>
        )}

        <button type="button" className="btn-ghost btn-block" onClick={onForgotPin}>
          Forgot PIN? Sign out
        </button>
        <p className="demo-note">
          Signing out removes the PIN from this device. Your habits stay safe in
          your account — sign back in with your password.
        </p>
      </div>
    </main>
  );
}
