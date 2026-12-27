import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** True when real Supabase accounts are configured; otherwise demo mode. */
export const isSupabaseConfigured = Boolean(url && anonKey);

// The anon key is public by design — it only identifies the project.
// Authorisation is enforced server-side by Row Level Security (each user
// can touch only their own rows; see supabase/schema.sql). The
// service-role key must never appear in client code or env vars.
// Session tokens are kept in localStorage by supabase-js and refreshed
// automatically; they are never logged. detectSessionInUrl handles the
// email-confirmation link callback (#access_token=…&type=signup).
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url as string, anonKey as string, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
