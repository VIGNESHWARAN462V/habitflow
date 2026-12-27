import { useEffect, useState, type FormEvent } from 'react';
import { DEMO_MODE, resendConfirmation, signIn, signUp, validatePassword } from '../lib/auth';
import type { SessionUser } from '../lib/types';

interface Props {
  onAuthed: (user: SessionUser) => void;
}

/**
 * Read (and clear) any auth callback parameters Supabase left in the URL
 * hash after an email-confirmation link: success carries tokens (handled
 * by supabase-js detectSessionInUrl + onAuthChange in App), failure
 * carries error / error_description (e.g. expired link).
 */
function consumeAuthCallbackNotice(): string | null {
  const hash = window.location.hash;
  if (!hash.includes('error') && !hash.includes('type=')) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const description = params.get('error_description');
  const type = params.get('type');
  // Strip tokens/errors from the address bar so they are not kept in
  // history or shared by copying the URL.
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  if (description) {
    return `${description.replace(/\+/g, ' ')} Please sign in, or create your account again to get a fresh confirmation link.`;
  }
  if (type === 'signup' || type === 'email_change') {
    return 'Email confirmed ✓ You can sign in now.';
  }
  return null;
}

export default function AuthScreen({ onAuthed }: Props) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Email awaiting confirmation (after sign-up, or unconfirmed sign-in). */
  const [pendingConfirmation, setPendingConfirmation] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    const callbackNotice = consumeAuthCallbackNotice();
    if (callbackNotice) setNotice(callbackNotice);
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (mode === 'signup') {
      const policyError = validatePassword(password);
      if (policyError) {
        setError(policyError);
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const result = await signUp(email, password);
        if (result.needsEmailConfirmation) {
          setPendingConfirmation(email.trim().toLowerCase());
          setResent(false);
          return;
        }
        if (result.user) onAuthed(result.user);
      } else {
        const user = await signIn(email, password);
        onAuthed(user);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      setError(message);
      if (/confirm your email/i.test(message)) {
        setPendingConfirmation(email.trim().toLowerCase());
        setResent(false);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    if (!pendingConfirmation) return;
    setResendBusy(true);
    setError(null);
    try {
      await resendConfirmation(pendingConfirmation);
      setResent(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not resend the confirmation email. Please wait a minute and try again.',
      );
    } finally {
      setResendBusy(false);
    }
  }

  // --- "Check your email" state -------------------------------------------
  if (pendingConfirmation) {
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <div className="auth-logo" aria-hidden="true">📧</div>
          <h1>Check your email</h1>
          <p className="auth-tagline">
            We sent a confirmation link to <strong>{pendingConfirmation}</strong>.
            Tap the link to confirm your account, then sign in.
          </p>
          <p className="muted">
            No email after a few minutes? Check your spam folder, or resend it below.
            (If you already have an account with this email, just sign in instead.)
          </p>
          {error && <p className="form-error" role="alert">{error}</p>}
          {resent && (
            <p className="alarm-confirm" role="status">
              ✓ Confirmation email resent — check your inbox.
            </p>
          )}
          <button
            type="button"
            className="btn-primary btn-block"
            onClick={() => void handleResend()}
            disabled={resendBusy}
          >
            {resendBusy ? 'Sending…' : 'Resend confirmation email'}
          </button>
          <button
            type="button"
            className="btn-ghost btn-block"
            onClick={() => {
              setPendingConfirmation(null);
              setMode('signin');
              setPassword('');
              setError(null);
            }}
          >
            Back to sign in
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="auth-logo" aria-hidden="true">🌱</div>
        <h1>HabitFlow</h1>
        <p className="auth-tagline">Build better habits. One day at a time.</p>
        <ul className="auth-features">
          <li>✅ Daily tracking</li>
          <li>⏰ Smart reminders</li>
          <li>📈 Progress analytics</li>
        </ul>

        <div className="auth-tabs" role="tablist" aria-label="Authentication">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signin'}
            className={mode === 'signin' ? 'active' : ''}
            onClick={() => setMode('signin')}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            className={mode === 'signup' ? 'active' : ''}
            onClick={() => setMode('signup')}
          >
            Create account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Email
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'At least 8 characters, letter + number' : 'Your password'}
            />
          </label>
          {mode === 'signup' && !DEMO_MODE && (
            <p className="muted">
              At least 8 characters with a letter and a number. We'll email you a
              confirmation link to activate your account.
            </p>
          )}
          {notice && <p className="alarm-confirm" role="status">{notice}</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="btn-primary btn-block" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signup' ? 'Create my account' : 'Sign in'}
          </button>
        </form>

        {DEMO_MODE && (
          <p className="demo-note">
            Demo mode — accounts and data stay on this device. Connect Supabase
            (see README) for real accounts that sync across phones.
          </p>
        )}
      </div>
    </main>
  );
}
