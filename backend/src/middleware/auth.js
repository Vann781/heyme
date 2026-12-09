import { config } from '../config.js';
import { AppError } from './errorHandler.js';
import { SESSION_COOKIE, readCookie, readSession } from '../utils/session.js';

/**
 * Authorization middleware for the Supabase stack.
 *
 * Sign-in is handled by Supabase Auth; the backend verifies the Supabase token
 * once (see routes/auth.js) and mints its own signed, httpOnly cookie carrying
 * the user id + email + platform-admin flag. attachUser then reads that cookie
 * on every request with NO database round-trip — important on a free-tier host.
 *
 * Per-request authorization for organizations and events is enforced in the
 * routes against the heyme_ data layer (db/heyme.js), never from client input.
 */

/** Bootstrap: an email listed in ADMIN_EMAILS is treated as a platform admin. */
export function isAdminEmail(email, admins = config.adminEmails) {
  return Boolean(email) && admins.includes(email.toLowerCase());
}

/** Loads the signed-in user onto req.user from the cookie claims, or leaves it. */
export function attachUser(req, res, next) {
  const session = readSession(readCookie(req, SESSION_COOKIE));
  if (session) {
    req.user = { id: session.userId, email: session.email, isAdmin: session.isAdmin };
  }
  next();
}

/** Blocks anyone who is not signed in. */
export function requireAuth(req, res, next) {
  if (!req.user) throw new AppError('Please sign in to continue.', 401);
  next();
}

/** Blocks anyone who is not a platform admin. */
export function requireAdmin(req, res, next) {
  if (!req.user) throw new AppError('Please sign in to continue.', 401);
  if (!req.user.isAdmin) throw new AppError('Not authorized', 403);
  next();
}
