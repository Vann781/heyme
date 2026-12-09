import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config.js';

/**
 * Live Supabase integration: the auth exchange, multi-tenant event CRUD, and the
 * search-session authorization that protects photo delivery (IDOR). Skipped when
 * Supabase credentials are not configured, so CI without secrets stays green.
 */
const CONFIGURED = Boolean(config.supabase.url && config.supabase.serviceRoleKey);

describe('live integration', { skip: CONFIGURED ? false : 'no Supabase credentials' }, () => {
  let admin, anon, app, server, base, repo;
  let userA, userB, orgId, eventId, photoId, token;

  before(async () => {
    const { getSupabase } = await import('../src/db/supabase.js');
    repo = await import('../src/db/heyme.js');
    const { createApp } = await import('../src/app.js');

    admin = getSupabase();
    anon = createClient(config.supabase.url, config.supabase.anonKey, { auth: { persistSession: false } });
    app = createApp();
    server = app.listen(0);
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

    const org = await repo.getOrCreateOrgForUser(userA.id, 'IT org');
    orgId = org.id;
    const event = await repo.createEvent({ organizationId: orgId, title: 'IT event', createdBy: userA.id });
    eventId = event.id;
    [{ id: photoId }] = await repo.upsertPhotos(eventId, [{ id: 'it-drive-1', name: 'a.jpg', mimeType: 'image/jpeg' }]);

    token = `it-token-${Date.now()}`;
    await repo.createSearchSession({
      token, eventId, userId: userA.id,
      expiresAt: new Date(Date.now() + 60_000).toISOString(), photoIds: [photoId],
    });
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

  it('owner sees the search session; another user cannot (IDOR)', async () => {
    assert.ok(await repo.getActiveSearchSessionForUser(token, userA.id), 'owner can read');
    assert.equal(await repo.getActiveSearchSessionForUser(token, userB.id), null, 'other user cannot');
  });

  it('authorizes only photos the search returned', async () => {
    const session = await repo.getActiveSearchSessionForUser(token, userA.id);
    assert.equal(await repo.searchSessionHasPhoto(session.id, photoId), true);
    assert.equal(await repo.searchSessionHasPhoto(session.id, '00000000-0000-0000-0000-000000000000'), false);
  });

  it('keeps an unpublished event out of the participant list', async () => {
    const events = await repo.listPublishedEventsForUser(userA.id);
    assert.ok(!events.some((e) => e.id === eventId), 'unpublished event not listed');
  });
});
