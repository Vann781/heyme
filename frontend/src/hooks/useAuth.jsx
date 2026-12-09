import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api.js';
import { supabase } from '../supabase.js';

const AuthContext = createContext(null);

/**
 * Auth state. Sign-in is brokered by Supabase (Google OAuth); after the redirect
 * the app exchanges the Supabase access token for the backend's httpOnly cookie
 * once, drops the Supabase session, and then relies on the cookie. So no token
 * ever lingers in the browser for API calls.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      // 1. Already have a backend cookie? Use it.
      try {
        const me = await api.me();
        if (!cancelled) setUser(me);
        return;
      } catch {
        /* not signed in yet */
      }

      // 2. Coming back from Google via Supabase? Exchange the token for a cookie.
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (token) {
          try {
            const me = await api.exchangeSession(token);
            await supabase.auth.signOut(); // cookie is the credential now
            window.history.replaceState({}, '', window.location.pathname);
            if (!cancelled) setUser(me);
            return;
          } catch {
            /* fall through to signed-out */
          }
        }
      }

      if (!cancelled) setUser(null);
    }

    init().finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      async signInWithGoogle() {
        if (!supabase) throw new Error('Sign-in is not configured.');
        await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: `${window.location.origin}/organizer` },
        });
      },
      async signOut() {
        await api.logout().catch(() => {});
        await supabase?.auth.signOut().catch(() => {});
        setUser(null);
      },
    }),
    [user, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
