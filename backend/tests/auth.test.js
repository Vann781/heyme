import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { isAdminEmail } from '../src/middleware/auth.js';
import { SESSION_COOKIE, createSessionToken, readSession, readSessionToken } from '../src/utils/session.js';

/**
 * Offline auth tests: signed cookie behaviour, the admin allowlist, and the
 * authorization gate. The Supabase-backed sign-in exchange is covered by the
 * integration test (gated on credentials).
 */

let server;
let baseUrl;

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

describe('session tokens', () => {
  it('round-trips a user id', () => {
    assert.equal(readSessionToken(createSessionToken(42)), 42);
  });

  it('carries email + isAdmin claims so the request path needs no DB hit', () => {
    const token = createSessionToken('user-uuid', { email: 'a@b.co', isAdmin: true });
    assert.deepEqual(readSession(token), { userId: 'user-uuid', email: 'a@b.co', isAdmin: true });
  });

  it('defaults claims safely when omitted', () => {
    assert.deepEqual(readSession(createSessionToken('u2')), { userId: 'u2', email: null, isAdmin: false });
  });

  it('rejects tampering, junk and expiry', () => {
    const token = createSessionToken(42);
    const [payload, signature] = token.split('.');

    const forgedPayload = Buffer.from(
      JSON.stringify({ userId: 999, expiresAt: Date.now() + 10_000 }),
    ).toString('base64url');

    assert.equal(readSessionToken(`${forgedPayload}.${signature}`), null);
    assert.equal(readSessionToken(`${payload}.${signature}x`), null);
    assert.equal(readSessionToken('not-a-token'), null);
    assert.equal(readSessionToken(''), null);
    assert.equal(readSessionToken(undefined), null);
    assert.equal(readSessionToken(createSessionToken(42, { days: -1 })), null, 'expired');
  });
});

describe('admin allowlist', () => {
  it('matches ADMIN_EMAILS case-insensitively', () => {
    const admins = ['organizer@example.com'];
    assert.equal(isAdminEmail('ORGANIZER@example.com', admins), true);
    assert.equal(isAdminEmail('someone@example.com', admins), false);
    assert.equal(isAdminEmail(null, admins), false);
    assert.equal(isAdminEmail('organizer@example.com', []), false);
  });
});

describe('authorization gate', () => {
  const as = (claims) => ({ headers: { cookie: `${SESSION_COOKIE}=${createSessionToken('u1', claims)}` } });

  it('turns away anonymous callers from organizer routes', async () => {
    assert.equal((await fetch(`${baseUrl}/api/admin/events`)).status, 401);
  });

  it('leaves the public participant + photo routes open (not 401)', async () => {
    // These are token-gated, not account-gated: a bad token is 404, never 401.
    assert.notEqual((await fetch(`${baseUrl}/api/e/bogus-token`)).status, 401);
    assert.notEqual((await fetch(`${baseUrl}/api/searches/bogus-token`)).status, 401);
  });

  it('leaves the health check open', async () => {
    assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200);
  });

  it('reports who is signed in from the cookie claims', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, as({ email: 'p@example.com', isAdmin: false }));
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.email, 'p@example.com');
    assert.equal(body.isAdmin, false);
    assert.ok(!('google_user_id' in body));
  });

  it('answers 401 at /api/auth/me when signed out', async () => {
    assert.equal((await fetch(`${baseUrl}/api/auth/me`)).status, 401);
  });

  it('clears the cookie on logout', async () => {
    const res = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', ...as({}) });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('set-cookie'), new RegExp(`${SESSION_COOKIE}=;`));
  });
});
