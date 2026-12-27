import { useState, type FormEvent } from 'react';
import { DEMO_MODE, signIn, signUp } from '../lib/auth';
import type { SessionUser } from '../lib/types';

interface Props {
  onAuthed: (user: SessionUser) => void;
}

export default function AuthScreen({ onAuthed }: Props) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const user =
        mode === 'signup' ? await signUp(email, password) : await signIn(email, password);
      onAuthed(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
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
              placeholder="At least 6 characters"
            />
          </label>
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
