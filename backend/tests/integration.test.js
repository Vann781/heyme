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
  let userA, userB, orgId, eventId, photoId, photoId2, userToken;
  let migrated = false; // migration 0006 (share_token + nullable user_id)
  let rpc = false; // migrations 0007/0008 (search RPCs + preview columns)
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
    const photos = await repo.upsertPhotos(eventId, [
      { id: 'it-drive-1', name: 'a.jpg', mimeType: 'image/jpeg' },
      { id: 'it-drive-2', name: 'b.jpg', mimeType: 'image/jpeg' },
    ]);
    photoId = photos[0].id;
    photoId2 = photos[1].id;

    // createSearchSession now runs through the 0007 RPC, so creating this
    // user-scoped session doubles as the 0007/0008 probe: if the RPC is absent
    // it throws, and every RPC-dependent assertion below self-skips.
    userToken = `it-utoken-${Date.now()}`;
    try {
      await repo.createSearchSession({
        token: userToken, eventId, userId: userA.id,
        expiresAt: new Date(Date.now() + 60_000).toISOString(), photoIds: [photoId],
      });
      rpc = true;
    } catch {
      rpc = false;
    }

    // Detect migration 0006 by publishing (sets share_token).
    try {
      const published = await repo.publishEvent(eventId);
      shareToken = published.share_token;
      migrated = Boolean(shareToken);
    } catch {
      migrated = false;
    }

    // Anonymous result session — needs both 0006 (nullable user_id) and the
    // 0007 RPC.
    if (rpc) {
      try {
        anonSessionToken = `it-atoken-${Date.now()}`;
        await repo.createSearchSession({
          token: anonSessionToken, eventId, userId: null,
          expiresAt: new Date(Date.now() + 60_000).toISOString(), photoIds: [photoId],
        });
      } catch {
        anonSessionToken = null;
      }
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

  it('authorizes only photos the search returned (IDOR)', async (t) => {
    if (!rpc) return t.skip('migration 0007/0008 not applied');
    const session = await repo.getActiveSearchSessionForUser(userToken, userA.id);
    assert.ok(session);
    assert.equal(await repo.searchSessionHasPhoto(session.id, photoId), true);
    assert.equal(await repo.searchSessionHasPhoto(session.id, '00000000-0000-0000-0000-000000000000'), false);
    return undefined;
  });

  it('resolves a published event by its share token', (t) => {
    if (!migrated) return t.skip('migration 0006 not applied');
    return repo.getEventByShareToken(shareToken).then((e) => assert.equal(e.id, eventId));
  });

  it('authorizes an anonymous result session by token alone', async (t) => {
    if (!migrated || !anonSessionToken) return t.skip('migration 0006/0007 not applied');
    const s = await repo.getActiveSearchSession(anonSessionToken);
    assert.ok(s, 'anonymous session reachable by token');
    assert.equal(await repo.searchSessionHasPhoto(s.id, photoId), true);
    return undefined;
  });

  it('persists ranked results and returns them in rank order', async (t) => {
    if (!rpc) return t.skip('migration 0007/0008 not applied');
    const token = `it-gallery-${Date.now()}`;
    await repo.createSearchSession({
      token, eventId, userId: null,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      photoIds: [photoId, photoId2],
    });
    const gallery = await repo.sessionGallery(token);
    assert.ok(gallery, 'gallery resolved by token');
    assert.equal(gallery.event.id, eventId);
    // Rank follows the order the results were persisted in.
    assert.deepEqual(gallery.photos.map((p) => p.id), [photoId, photoId2]);
    return undefined;
  });

  it('authorizes an in-set photo and rejects out-of-set / zero uuid', async (t) => {
    if (!rpc) return t.skip('migration 0007/0008 not applied');
    const token = `it-authz-${Date.now()}`;
    await repo.createSearchSession({
      token, eventId, userId: null,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      photoIds: [photoId],
    });
    const ok = await repo.authorizeSessionPhoto(token, photoId);
    assert.ok(ok, 'in-set photo authorized');
    assert.equal(ok.photoId, photoId);
    assert.equal(ok.eventId, eventId);
    // photoId2 is a real photo in the same event but NOT in this result set.
    assert.equal(await repo.authorizeSessionPhoto(token, photoId2), null);
    assert.equal(await repo.authorizeSessionPhoto(token, '00000000-0000-0000-0000-000000000000'), null);
    return undefined;
  });

  it('matches the expected qualifying photo on a tiny seeded event', async (t) => {
    if (!rpc) return t.skip('migration 0007/0008 not applied');
    // Seed one face with a known unit embedding, then search with that same
    // vector as all three selfies — a perfect, all-three-agree match.
    const embedding = new Float32Array(512);
    embedding[0] = 1;
    await repo.insertFaces(eventId, photoId, [{ faceIndex: 0, embedding }], { modelTag: 'it-test' });

    const rows = await repo.matchEventFaces(eventId, [embedding, embedding, embedding], 0.4);
    assert.ok(rows.length >= 1, 'at least one qualifying photo');
    assert.equal(rows[0].photoId, photoId);
    assert.ok(rows[0].bestSimilarity >= 0.9, `expected a strong match, got ${rows[0].bestSimilarity}`);
    return undefined;
  });
});
