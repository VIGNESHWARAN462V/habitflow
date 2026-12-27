import { supabase, isSupabaseConfigured } from './supabase';
import type { SessionUser } from './types';

/**
 * Authentication.
 *
 * - With VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY set: real accounts via
 *   Supabase Auth (email + password, persisted session). Authorisation is
 *   enforced server-side by the Row Level Security policies in
 *   supabase/schema.sql — each user can only touch rows with their user_id.
 * - Without them: local demo mode. Accounts live in this browser's
 *   localStorage with salted SHA-256 password hashes, and each account's
 *   data is stored under its own key so users on the same device stay
 *   isolated. Demo mode is for trying the app, not for real security.
 */

export const DEMO_MODE = !isSupabaseConfigured;

/**
 * Password policy (client-side; mirror it in the Supabase dashboard —
 * Authentication → Providers → Email → minimum password length 8, and
 * enable leaked-password protection where available. See
 * docs/SECURITY.md). Applied at sign-up only, so existing accounts with
 * older passwords can still sign in.
 */
export function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

/**
 * Where Supabase should send users after they tap the confirmation link.
 * On the web/PWA that's this app's own URL (must be in the Supabase
 * redirect allow-list; the Site URL already points at the GitHub Pages
 * deployment). Inside the native apps the WebView origin is not a real
 * URL, so omit it and let Supabase use the Site URL — the user confirms
 * in their browser, then signs in in the app.
 */
function emailRedirectTo(): string | undefined {
  const { protocol, origin, pathname } = window.location;
  if (protocol !== 'https:' && protocol !== 'http:') return undefined;
  const capacitor = (
    window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }
  ).Capacitor;
  if (capacitor?.isNativePlatform?.()) return undefined;
  return `${origin}${pathname}`;
}

// ---------------------------------------------------------------------------
// Local demo accounts
// ---------------------------------------------------------------------------

interface LocalAccount {
  id: string;
  email: string;
  salt: string;
  passwordHash: string;
  created_at: string;
}

const ACCOUNTS_KEY = 'habitflow:accounts';
const SESSION_KEY = 'habitflow:session';

function readAccounts(): LocalAccount[] {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) ?? '[]') as LocalAccount[];
  } catch {
    return [];
  }
}

function writeAccounts(accounts: LocalAccount[]): void {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomSalt(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// ---------------------------------------------------------------------------
// Public API (same shape for both backends)
// ---------------------------------------------------------------------------

export async function getCurrentUser(): Promise<SessionUser | null> {
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    return user ? { id: user.id, email: user.email ?? '' } : null;
  }
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as SessionUser;
    // Make sure the account still exists on this device.
    return readAccounts().some((a) => a.id === session.id) ? session : null;
  } catch {
    return null;
  }
}

/** Subscribe to auth changes (Supabase only). Returns an unsubscribe fn. */
export function onAuthChange(cb: (user: SessionUser | null) => void): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user;
    cb(user ? { id: user.id, email: user.email ?? '' } : null);
  });
  return () => data.subscription.unsubscribe();
}

export interface SignUpResult {
  /** Set when sign-up also created a session (email confirmation off, or
   *  demo mode). Null when the user must confirm their email first. */
  user: SessionUser | null;
  needsEmailConfirmation: boolean;
}

export async function signUp(email: string, password: string): Promise<SignUpResult> {
  const cleanEmail = email.trim().toLowerCase();
  const policyError = validatePassword(password);
  if (policyError) throw new Error(policyError);
  if (supabase) {
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: { emailRedirectTo: emailRedirectTo() },
    });
    if (error) throw new Error(error.message);
    if (!data.user) throw new Error('Sign-up failed. Please try again.');
    if (!data.session) {
      // Email confirmation is ON: account exists but no session until the
      // user taps the link in their inbox. (Supabase also returns this
      // shape for an already-registered email, to avoid account
      // enumeration — the UI wording covers both.)
      return { user: null, needsEmailConfirmation: true };
    }
    return {
      user: { id: data.user.id, email: data.user.email ?? cleanEmail },
      needsEmailConfirmation: false,
    };
  }

  const accounts = readAccounts();
  if (accounts.some((a) => a.email === cleanEmail)) {
    throw new Error('An account with this email already exists on this device. Sign in instead.');
  }
  const salt = randomSalt();
  const account: LocalAccount = {
    id: crypto.randomUUID(),
    email: cleanEmail,
    salt,
    passwordHash: await hashPassword(password, salt),
    created_at: new Date().toISOString(),
  };
  accounts.push(account);
  writeAccounts(accounts);
  const user = { id: account.id, email: account.email };
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  return { user, needsEmailConfirmation: false };
}

/** Resend the sign-up confirmation email (Supabase only). */
export async function resendConfirmation(email: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim().toLowerCase(),
    options: { emailRedirectTo: emailRedirectTo() },
  });
  if (error) throw new Error(error.message);
}

export async function signIn(email: string, password: string): Promise<SessionUser> {
  const cleanEmail = email.trim().toLowerCase();
  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error) {
      if (/email not confirmed/i.test(error.message)) {
        throw new Error(
          'Please confirm your email first — check your inbox for the confirmation link, or resend it below.',
        );
      }
      throw new Error(error.message);
    }
    return { id: data.user.id, email: data.user.email ?? cleanEmail };
  }

  const account = readAccounts().find((a) => a.email === cleanEmail);
  if (!account) throw new Error('No account found for this email on this device. Create one first.');
  const hash = await hashPassword(password, account.salt);
  if (hash !== account.passwordHash) throw new Error('Incorrect password.');
  const user = { id: account.id, email: account.email };
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  return user;
}

export async function signOut(): Promise<void> {
  if (supabase) {
    await supabase.auth.signOut();
  }
  localStorage.removeItem(SESSION_KEY);
}
