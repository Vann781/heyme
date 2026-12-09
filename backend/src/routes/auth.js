import { Router } from 'express';
import { config } from '../config.js';
import { AppError } from '../middleware/errorHandler.js';
import { isAdminEmail } from '../middleware/auth.js';
import { getSupabase } from '../db/supabase.js';
import * as repo from '../db/heyme.js';
import { SESSION_COOKIE, cookieOptions, createSessionToken } from '../utils/session.js';

/**
 * Authentication, brokered by Supabase Auth (Google OAuth is configured in the
 * Supabase dashboard). The browser signs in with Supabase, then hands the
 * resulting access token to this backend ONCE:
 *
 *   POST /api/auth/session  { access_token }
 *     -> verify the token with Supabase
 *     -> upsert the profile row
 *     -> set our own signed, httpOnly cookie  (token never touches localStorage)
 *
 * After that, the httpOnly cookie is the credential and the frontend can drop
 * its Supabase session. The cookie is unreadable by JavaScript, so an injected
 * script cannot steal a login.
 */
const router = Router();

/** Pulls the access token from the JSON body or an Authorization header. */
function readAccessToken(req) {
  if (req.body?.access_token) return String(req.body.access_token);
  const header = req.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return null;
}

/** POST /api/auth/session — exchange a Supabase token for the login cookie. */
router.post('/session', async (req, res) => {
  const accessToken = readAccessToken(req);
  if (!accessToken) throw new AppError('No sign-in token provided.', 400);

  const { data, error } = await getSupabase().auth.getUser(accessToken);
  if (error || !data?.user) throw new AppError('Sign-in could not be verified. Please try again.', 401);

  const { id, email, user_metadata: meta = {} } = data.user;
  if (!id || !email) throw new AppError('Google did not return an account. Please try again.', 400);

  // Bootstrap: an email in ADMIN_EMAILS becomes a platform admin on first login.
  const bootstrapAdmin = isAdminEmail(email, config.adminEmails);
  const profile = await repo.upsertProfile({
    id,
    email,
    displayName: meta.full_name ?? meta.name ?? null,
  });
  if (bootstrapAdmin && !profile.is_platform_admin) {
    await repo.setPlatformAdmin(id, true);
  }
  const isAdmin = bootstrapAdmin || Boolean(profile.is_platform_admin);

  res.cookie(SESSION_COOKIE, createSessionToken(id, { email, isAdmin }), cookieOptions());
  res.json({ id, email, isAdmin });
});

/** GET /api/auth/me — who is signed in (from the cookie claims, no DB hit). */
router.get('/me', (req, res) => {
  if (!req.user) {
    res.status(401).json({ error: { message: 'Not signed in' } });
    return;
  }
  res.json({ id: req.user.id, email: req.user.email, isAdmin: req.user.isAdmin });
});

/** POST /api/auth/logout — clear the session cookie. */
router.post('/logout', (req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/', ...(config.cookieDomain ? { domain: config.cookieDomain } : {}) });
  res.json({ ok: true });
});

export default router;
