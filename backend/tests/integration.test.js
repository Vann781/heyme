import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config.js';

/**
 * Live Supabase integration: the organizer auth exchange, and the anonymous
 * participant flow (share-link -> search session -> photo authorization / IDOR).
 * Skipped without Supabase credentials. The share-link assertions self-skip
 * until migration 0006 (share_token + nullable search_sessions.user_id) is
 * applied, so the suite stays green before the migration lands.
 */
const CONFIGURED = Boolean(config.supabase.url && config.supabase.serviceRoleKey);

describe('live integration', { skip: CONFIGURED ? false : 'no Supabase credentials' }, () => {
  let admin, anon, server, base, repo;
  let userA, userB, orgId, eventId, photoId, userToken;
  let migrated = false;
  let shareToken, anonSessionToken;

  before(async () => {
    const { getSupabase } = await import('../src/db/supabase.js');
    repo = await import('../src/db/heyme.js');
    const { createApp } = await import('../src/app.js');

    admin = getSupabase();
    anon = createClient(config.supabase.url, config.supabase.anonKey, { auth: { persistSession: false } });
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;

    const mk = async (tag) => {
      const email = `it_${tag}_${Date.now()}@heyme.test`;
      const password = 'It-9aZ!' + Math.random().toString(36).slice(2);
      const id = (await admin.auth.admin.createUser({ email, password, email_confirm: true })).data.user.id;
      await repo.upsertProfile({ id, email });
      return { id, email, password };
    };
    userA = await mk('a');
    userB = await mk('b');

    orgId = (await repo.getOrCreateOrgForUser(userA.id, 'IT org')).id;
    eventId = (await repo.createEvent({ organizationId: orgId, title: 'IT event', createdBy: userA.id })).id;
    [{ id: photoId }] = await repo.upsertPhotos(eventId, [{ id: 'it-drive-1', name: 'a.jpg', mimeType: 'image/jpeg' }]);

    // User-scoped session (works without 0006).
    userToken = `it-utoken-${Date.now()}`;
    await repo.createSearchSession({
      token: userToken, eventId, userId: userA.id,
      expiresAt: new Date(Date.now() + 60_000).toISOString(), photoIds: [photoId],
    });

    // Detect migration 0006 by publishing (sets share_token) + an anon session.
    try {
      const published = await repo.publishEvent(eventId);
      shareToken = published.share_token;
      anonSessionToken = `it-atoken-${Date.now()}`;
      await repo.createSearchSession({
        token: anonSessionToken, eventId, userId: null,
        expiresAt: new Date(Date.now() + 60_000).toISOString(), photoIds: [photoId],
      });
      migrated = Boolean(shareToken);
    } catch {
      migrated = false;
    }
  });

  after(async () => {
    if (orgId) await admin.from('heyme_organizations').delete().eq('id', orgId);
    for (const u of [userA, userB]) if (u?.id) await admin.auth.admin.deleteUser(u.id);
    server?.close();
  });

  it('exchanges a Supabase token for an httpOnly cookie and reports the user', async () => {
    const at = (await anon.auth.signInWithPassword({ email: userA.email, password: userA.password })).data.session.access_token;
    const res = await fetch(`${base}/api/auth/session`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ access_token: at }),
    });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie');
    assert.match(cookie, /eps_session=/);
    assert.match(cookie, /HttpOnly/i);
    const me = await (await fetch(`${base}/api/auth/me`, { headers: { cookie: cookie.split(';')[0] } })).json();
    assert.equal(me.email, userA.email);
  });

  it('authorizes only photos the search returned (IDOR)', async () => {
    const session = await repo.getActiveSearchSessionForUser(userToken, userA.id);
    assert.ok(session);
    assert.equal(await repo.searchSessionHasPhoto(session.id, photoId), true);
    assert.equal(await repo.searchSessionHasPhoto(session.id, '00000000-0000-0000-0000-000000000000'), false);
  });

  it('resolves a published event by its share token', (t) => {
    if (!migrated) return t.skip('migration 0006 not applied');
    return repo.getEventByShareToken(shareToken).then((e) => assert.equal(e.id, eventId));
  });

  it('authorizes an anonymous result session by token alone', async (t) => {
    if (!migrated) return t.skip('migration 0006 not applied');
    const s = await repo.getActiveSearchSession(anonSessionToken);
    assert.ok(s, 'anonymous session reachable by token');
    assert.equal(await repo.searchSessionHasPhoto(s.id, photoId), true);
    return undefined;
  });
});
