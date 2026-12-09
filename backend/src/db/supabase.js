import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

/**
 * Server-side Supabase client, created with the SERVICE ROLE key.
 *
 * This bypasses RLS by design: the Express layer is the first authorization
 * line, RLS is defence-in-depth against direct client access. The service-role
 * key must never reach the browser — it lives only in the backend environment.
 *
 * Sessions are disabled: this is a stateless server client, not a logged-in
 * user, so there is no token to persist or refresh.
 */
let client = null;

export function getSupabase() {
  if (client) return client;

  if (!config.supabase.url || !config.supabase.serviceRoleKey) {
    throw new Error(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env',
    );
  }

  client = createClient(config.supabase.url, config.supabase.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/** Points the data layer at a different client. Used by tests. */
export function useSupabase(instance) {
  client = instance;
}
