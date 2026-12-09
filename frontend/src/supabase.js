import { createClient } from '@supabase/supabase-js';

/**
 * Browser Supabase client — ANON key only (safe to ship; RLS protects data).
 * Used solely to run the Google sign-in flow. Once signed in, the app exchanges
 * the Supabase access token for the backend's httpOnly cookie and then relies on
 * that cookie, so no Supabase token is kept around for API calls.
 */
const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && anonKey);

export const supabase = supabaseConfigured
  ? createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;
