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

export async function signUp(email: string, password: string): Promise<SessionUser> {
  const cleanEmail = email.trim().toLowerCase();
  if (supabase) {
    const { data, error } = await supabase.auth.signUp({ email: cleanEmail, password });
    if (error) throw new Error(error.message);
    if (!data.user) throw new Error('Sign-up failed. Please try again.');
    if (!data.session) {
      throw new Error(
        'Account created. Please confirm your email, then sign in.',
      );
    }
    return { id: data.user.id, email: data.user.email ?? cleanEmail };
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
  return user;
}

export async function signIn(email: string, password: string): Promise<SessionUser> {
  const cleanEmail = email.trim().toLowerCase();
  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error) throw new Error(error.message);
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
