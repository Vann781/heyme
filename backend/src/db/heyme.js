/**
 * HeyMe data-access layer (Supabase / Postgres, `heyme_` tables).
 *
 * This replaces the single-tenant SQLite `queries.js` for the cloud build. Every
 * call goes through the service-role client (getSupabase), so RLS is bypassed
 * here by design — authorization is enforced in the Express layer above. All
 * functions are async.
 *
 * pgvector note: PostgREST moves `vector(512)` as its text form "[f1,f2,...]".
 * encodeVector/decodeVector convert to and from Float32Array.
 */
import { randomBytes } from 'node:crypto';
import { getSupabase } from './supabase.js';

// --- pgvector (de)serialization -------------------------------------------

export function encodeVector(embedding) {
  const arr = embedding instanceof Float32Array ? embedding : Float32Array.from(embedding);
  return `[${Array.from(arr).join(',')}]`;
}

export function decodeVector(text) {
  if (Array.isArray(text)) return Float32Array.from(text);
  const inner = String(text).trim().replace(/^\[|\]$/g, '');
  if (!inner) return new Float32Array(0);
  return Float32Array.from(inner.split(',').map(Number));
}

/** Throws on a Supabase error so callers can rely on the data being present. */
function unwrap({ data, error }, context) {
  if (error) {
    const err = new Error(`${context}: ${error.message}`);
    err.cause = error;
    throw err;
  }
  return data;
}

// --- profiles (identity mirrors Supabase auth.users) ----------------------

/** Upsert the profile row for a signed-in Supabase user. */
export async function upsertProfile({ id, email, displayName = null }) {
  const db = getSupabase();
  return unwrap(
    await db
      .from('heyme_profiles')
      .upsert({ id, email, display_name: displayName }, { onConflict: 'id' })
      .select()
      .single(),
    'upsertProfile',
  );
}

export async function getProfile(id) {
  const db = getSupabase();
  const { data, error } = await db.from('heyme_profiles').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(`getProfile: ${error.message}`);
  return data;
}

export async function getProfileByEmail(email) {
  const db = getSupabase();
  const { data, error } = await db
    .from('heyme_profiles')
    .select('*')
    .eq('email', email)
    .maybeSingle();
  if (error) throw new Error(`getProfileByEmail: ${error.message}`);
  return data;
}

export async function isPlatformAdmin(userId) {
  const profile = await getProfile(userId);
  return Boolean(profile?.is_platform_admin);
}

/** Grant/revoke platform-admin. Service-role only (never reachable by clients). */
export async function setPlatformAdmin(userId, value) {
  const db = getSupabase();
  return unwrap(
    await db.from('heyme_profiles').update({ is_platform_admin: value }).eq('id', userId).select().single(),
    'setPlatformAdmin',
  );
}

// --- organizations + membership -------------------------------------------

/**
 * Ensures a signed-in user has a workspace: if they own no organization, create
 * one and make them its owner. Returns the organization.
 */
export async function getOrCreateOrgForUser(userId, name = 'My organization') {
  const db = getSupabase();

  const existing = unwrap(
    await db
      .from('heyme_organization_members')
      .select('organization_id, role, heyme_organizations(*)')
      .eq('user_id', userId)
      .eq('role', 'owner')
      .limit(1),
    'getOrCreateOrgForUser.lookup',
  );
  if (existing.length > 0) return existing[0].heyme_organizations;

  const org = unwrap(
    await db.from('heyme_organizations').insert({ name, created_by: userId }).select().single(),
    'getOrCreateOrgForUser.insertOrg',
  );
  unwrap(
    await db
      .from('heyme_organization_members')
      .insert({ organization_id: org.id, user_id: userId, role: 'owner' }),
    'getOrCreateOrgForUser.insertMember',
  );
  return org;
}

/** Role of a user in an org, or null if not a member. */
export async function orgRole(userId, organizationId) {
  const db = getSupabase();
  const { data } = await db
    .from('heyme_organization_members')
    .select('role')
    .eq('user_id', userId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  return data?.role ?? null;
}

/** True when the user organizes the event's organization. */
export async function isEventOrganizer(userId, eventId) {
  const db = getSupabase();
  const event = await getEvent(eventId);
  if (!event) return false;
  return (await orgRole(userId, event.organization_id)) !== null;
}

/** True when the user is an authorized participant of the event. */
export async function isEventParticipant(userId, eventId) {
  const db = getSupabase();
  const { data } = await db
    .from('heyme_event_members')
    .select('event_id')
    .eq('user_id', userId)
    .eq('event_id', eventId)
    .maybeSingle();
  return Boolean(data);
}

export async function addEventMember(eventId, userId) {
  const db = getSupabase();
  return unwrap(
    await db
      .from('heyme_event_members')
      .upsert({ event_id: eventId, user_id: userId }, { onConflict: 'event_id,user_id' }),
    'addEventMember',
  );
}

// --- events ----------------------------------------------------------------

export async function createEvent({ organizationId, title, eventDate = null, createdBy }) {
  const db = getSupabase();
  return unwrap(
    await db
      .from('heyme_events')
      .insert({ organization_id: organizationId, title, event_date: eventDate, created_by: createdBy })
      .select()
      .single(),
    'createEvent',
  );
}

export async function getEvent(eventId) {
  const db = getSupabase();
  const { data, error } = await db.from('heyme_events').select('*').eq('id', eventId).maybeSingle();
  if (error) throw new Error(`getEvent: ${error.message}`);
  return data;
}

export async function listEventsForOrg(organizationId) {
  const db = getSupabase();
  return unwrap(
    await db
      .from('heyme_events')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false }),
    'listEventsForOrg',
  );
}

/** Published, still-available events a participant is authorized for. */
export async function listPublishedEventsForUser(userId) {
  const db = getSupabase();
  const nowIso = new Date().toISOString();
  return unwrap(
    await db
      .from('heyme_events')
      .select('*, heyme_event_members!inner(user_id)')
      .eq('heyme_event_members.user_id', userId)
      .eq('status', 'published')
      .or(`available_until.is.null,available_until.gt.${nowIso}`),
    'listPublishedEventsForUser',
  );
}

export async function setEventStatus(eventId, status, extra = {}) {
  const db = getSupabase();
  return unwrap(
    await db.from('heyme_events').update({ status, ...extra }).eq('id', eventId).select().single(),
    'setEventStatus',
  );
}

/**
 * Publishes an event, opens its availability window (default 15 days) and
 * ensures it has a stable public share token (the participant link / QR).
 */
export async function publishEvent(eventId, { availabilityDays = 15 } = {}) {
  const now = new Date();
  const until = new Date(now.getTime() + availabilityDays * 24 * 60 * 60 * 1000);
  const event = await getEvent(eventId);
  const shareToken = event?.share_token ?? randomBytes(9).toString('base64url');
  return setEventStatus(eventId, 'published', {
    published_at: now.toISOString(),
    available_until: until.toISOString(),
    share_token: shareToken,
  });
}

/** Takes an event offline (back to ready) without losing its index or link. */
export async function unpublishEvent(eventId) {
  return setEventStatus(eventId, 'ready', { published_at: null });
}

/** Extends (or re-opens) the availability window. */
export async function extendEvent(eventId, days = 15) {
  const until = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  return setEventStatus(eventId, 'published', { available_until: until });
}

/** Deletes an event and everything under it (photos, faces, sessions cascade). */
export async function deleteEvent(eventId) {
  const db = getSupabase();
  return unwrap(await db.from('heyme_events').delete().eq('id', eventId), 'deleteEvent');
}

/** Active events an org is holding (for quota checks). */
export async function countActiveEventsForOrg(orgId) {
  const db = getSupabase();
  const { count } = await db
    .from('heyme_events')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', orgId)
    .neq('status', 'deleted');
  return count ?? 0;
}

// --- consent ---------------------------------------------------------------

export async function recordConsent({ eventId, userId = null, consentType, consentVersion, granted }) {
  const db = getSupabase();
  return unwrap(
    await db.from('heyme_consent_records').insert({
      event_id: eventId, user_id: userId, consent_type: consentType, consent_version: consentVersion, granted,
    }),
    'recordConsent',
  );
}

// --- platform admin (super admin) ------------------------------------------

export async function platformStats() {
  const db = getSupabase();
  const count = async (table, filter) => {
    let q = db.from(table).select('*', { count: 'exact', head: true });
    if (filter) q = q.eq(filter[0], filter[1]);
    const { count: c } = await q;
    return c ?? 0;
  };
  return {
    organizations: await count('heyme_organizations'),
    events: await count('heyme_events'),
    publishedEvents: await count('heyme_events', ['status', 'published']),
    faceRecords: await count('heyme_face_index'),
    searchSessions: await count('heyme_search_sessions'),
    accounts: await count('heyme_profiles'),
  };
}

export async function listAllOrganizations() {
  const db = getSupabase();
  return unwrap(
    await db.from('heyme_organizations').select('*').order('created_at', { ascending: false }),
    'listAllOrganizations',
  );
}

export async function setOrganizationStatus(orgId, status) {
  const db = getSupabase();
  return unwrap(
    await db.from('heyme_organizations').update({ status }).eq('id', orgId).select().single(),
    'setOrganizationStatus',
  );
}

export async function orgIsActive(orgId) {
  const db = getSupabase();
  const { data } = await db.from('heyme_organizations').select('status').eq('id', orgId).maybeSingle();
  return (data?.status ?? 'active') === 'active';
}

export async function getPlatformSetting(key, fallback = null) {
  const db = getSupabase();
  const { data } = await db.from('heyme_platform_settings').select('value').eq('key', key).maybeSingle();
  return data?.value ?? fallback;
}

export async function setPlatformSetting(key, value, updatedBy = null) {
  const db = getSupabase();
  return unwrap(
    await db
      .from('heyme_platform_settings')
      .upsert({ key, value, updated_by: updatedBy, updated_at: new Date().toISOString() }, { onConflict: 'key' })
      .select()
      .single(),
    'setPlatformSetting',
  );
}

/** Resolves an event by its public share token (the participant link). */
export async function getEventByShareToken(shareToken) {
  const db = getSupabase();
  const { data, error } = await db
    .from('heyme_events')
    .select('*')
    .eq('share_token', shareToken)
    .maybeSingle();
  if (error) throw new Error(`getEventByShareToken: ${error.message}`);
  return data;
}

// --- drive sources ---------------------------------------------------------

export async function upsertDriveSource(eventId, { folderId, folderUrl = null, controlVerified = false }) {
  const db = getSupabase();
  return unwrap(
    await db
      .from('heyme_drive_sources')
      .upsert(
        {
          event_id: eventId,
          drive_folder_id: folderId,
          folder_url: folderUrl,
          control_verified: controlVerified,
          verified_at: controlVerified ? new Date().toISOString() : null,
        },
        { onConflict: 'event_id' },
      )
      .select()
      .single(),
    'upsertDriveSource',
  );
}

export async function getDriveSource(eventId) {
  const db = getSupabase();
  const { data, error } = await db
    .from('heyme_drive_sources')
    .select('*')
    .eq('event_id', eventId)
    .maybeSingle();
  if (error) throw new Error(`getDriveSource: ${error.message}`);
  return data;
}

export async function setDriveControlVerified(eventId, verified) {
  const db = getSupabase();
  return unwrap(
    await db
      .from('heyme_drive_sources')
      .update({ control_verified: verified, verified_at: verified ? new Date().toISOString() : null })
      .eq('event_id', eventId)
      .select()
      .single(),
    'setDriveControlVerified',
  );
}

// --- photos ----------------------------------------------------------------

/** Bulk-insert photo metadata, ignoring ones already recorded for the event. */
export async function upsertPhotos(eventId, photos) {
  if (photos.length === 0) return [];
  const db = getSupabase();
  const rows = photos.map((p) => ({
    event_id: eventId,
    drive_file_id: p.id ?? p.driveFileId,
    file_name: p.name ?? p.fileName,
    mime_type: p.mimeType,
  }));
  return unwrap(
    await db
      .from('heyme_event_photos')
      .upsert(rows, { onConflict: 'event_id,drive_file_id' })
      .select(),
    'upsertPhotos',
  );
}

export async function getPhoto(photoId) {
  const db = getSupabase();
  const { data, error } = await db
    .from('heyme_event_photos')
    .select('*')
    .eq('id', photoId)
    .maybeSingle();
  if (error) throw new Error(`getPhoto: ${error.message}`);
  return data;
}

export async function countPhotos(eventId) {
  const db = getSupabase();
  const { count, error } = await db
    .from('heyme_event_photos')
    .select('*', { count: 'exact', head: true })
    .eq('event_id', eventId);
  if (error) throw new Error(`countPhotos: ${error.message}`);
  return count ?? 0;
}

/** Looks up a photo by its Drive file id within an event (id + preview_key only). */
export async function getPhotoByDriveFileId(eventId, driveFileId) {
  const db = getSupabase();
  const { data, error } = await db
    .from('heyme_event_photos')
    .select('id, preview_key')
    .eq('event_id', eventId)
    .eq('drive_file_id', driveFileId)
    .maybeSingle();
  if (error) throw new Error(`getPhotoByDriveFileId: ${error.message}`);
  return data;
}

/** Records the stored-preview key for a photo (migration 0008 columns). */
export async function setPhotoPreviewKey(photoId, key) {
  const db = getSupabase();
  return unwrap(
    await db
      .from('heyme_event_photos')
      .update({ preview_key: key, preview_generated_at: new Date().toISOString() })
      .eq('id', photoId)
      .select()
      .single(),
    'setPhotoPreviewKey',
  );
}

/** Removes an event's photos (face_index rows cascade). */
export async function clearEventPhotos(eventId) {
  const db = getSupabase();
  return unwrap(
    await db.from('heyme_event_photos').delete().eq('event_id', eventId),
    'clearEventPhotos',
  );
}

// --- face index (biometric, service-role only) ----------------------------

/** Insert all faces of one photo. */
export async function insertFaces(eventId, photoId, faces, { modelTag, expiresAt = null }) {
  if (faces.length === 0) return [];
  const db = getSupabase();
  const rows = faces.map((f) => ({
    event_id: eventId,
    photo_id: photoId,
    face_index: f.faceIndex,
    embedding: encodeVector(f.embedding),
    model_tag: modelTag,
    expires_at: expiresAt,
  }));
  return unwrap(await db.from('heyme_face_index').insert(rows), 'insertFaces');
}

export async function countFaces(eventId) {
  const db = getSupabase();
  const { count, error } = await db
    .from('heyme_face_index')
    .select('*', { count: 'exact', head: true })
    .eq('event_id', eventId);
  if (error) throw new Error(`countFaces: ${error.message}`);
  return count ?? 0;
}

/**
 * Every face in one event, for matching a participant's selfies. Event-scoped
 * by design — a search never crosses events. Paginated to clear PostgREST's
 * default 1000-row cap.
 */
export async function loadEventEmbeddings(eventId) {
  const db = getSupabase();
  const page = 1000;
  const out = [];
  for (let from = 0; ; from += page) {
    const rows = unwrap(
      await db
        .from('heyme_face_index')
        .select('photo_id, face_index, embedding')
        .eq('event_id', eventId)
        .range(from, from + page - 1),
      'loadEventEmbeddings',
    );
    for (const r of rows) {
      out.push({ photoId: r.photo_id, faceIndex: r.face_index, embedding: decodeVector(r.embedding) });
    }
    if (rows.length < page) break;
  }
  return out;
}

/**
 * Matches a participant's three selfies against one event's faces in the
 * database (migration 0007's heyme_match_event_faces), returning photos already
 * ranked (agreement desc, best_similarity desc, photo_id asc). This keeps the
 * whole comparison in Postgres/pgvector rather than streaming every embedding
 * into the Node heap — the heavy lifting the free-tier host cannot afford.
 *
 * Selfie embeddings are passed as pgvector text ("[f1,f2,...]") via encodeVector.
 */
export async function matchEventFaces(eventId, selfieEmbeddings, threshold) {
  const db = getSupabase();
  const e = selfieEmbeddings;
  // The RPC takes three selfie slots. The flow may send fewer (the single-selfie
  // flow sends one); pad by repeating the last embedding so a 1- or 2-selfie
  // search still works without a schema change. With one selfie every slot is
  // identical, so "agreement" is uniform and ranking falls through to similarity.
  const slot = (i) => encodeVector(e[Math.min(i, e.length - 1)]);
  const rows = unwrap(
    await db.rpc('heyme_match_event_faces', {
      p_event_id: eventId,
      p_selfie1: slot(0),
      p_selfie2: slot(1),
      p_selfie3: slot(2),
      p_threshold: threshold,
    }),
    'matchEventFaces',
  );
  return (rows ?? []).map((r) => ({
    photoId: r.photo_id,
    fileName: r.file_name,
    mimeType: r.mime_type,
    agreement: r.agreement,
    bestSimilarity: r.best_similarity,
  }));
}

// --- search sessions + results --------------------------------------------

/**
 * Records a completed search and the exact photos it may serve, in one atomic
 * transaction (migration 0007's heyme_create_search_session). The function
 * inserts the session row and its ranked result set together, so a session can
 * never exist that authorizes nothing. Returns the inserted session row;
 * callers read session.token and session.expires_at.
 *
 * verificationId is accepted for call-site compatibility but is not part of the
 * RPC contract, so it is not forwarded.
 */
export async function createSearchSession({ token, eventId, userId = null, verificationId = null, expiresAt, photoIds }) {
  const db = getSupabase();
  const data = unwrap(
    await db.rpc('heyme_create_search_session', {
      p_token: token,
      p_event_id: eventId,
      p_user_id: userId,
      p_expires_at: expiresAt,
      p_photo_ids: photoIds,
    }),
    'createSearchSession',
  );
  // The function may surface its row as a single object or a one-row set.
  return Array.isArray(data) ? data[0] : data;
}

/** Active (unexpired) search session by token alone — participants are anonymous. */
export async function getActiveSearchSession(token) {
  const db = getSupabase();
  const nowIso = new Date().toISOString();
  const { data, error } = await db
    .from('heyme_search_sessions')
    .select('*')
    .eq('token', token)
    .gt('expires_at', nowIso)
    .maybeSingle();
  if (error) throw new Error(`getActiveSearchSession: ${error.message}`);
  return data;
}

/** Active (unexpired) search session owned by this user, or null. */
export async function getActiveSearchSessionForUser(token, userId) {
  const db = getSupabase();
  const nowIso = new Date().toISOString();
  const { data, error } = await db
    .from('heyme_search_sessions')
    .select('*')
    .eq('token', token)
    .eq('user_id', userId)
    .gt('expires_at', nowIso)
    .maybeSingle();
  if (error) throw new Error(`getActiveSearchSessionForUser: ${error.message}`);
  return data;
}

export async function searchSessionHasPhoto(sessionId, photoId) {
  const db = getSupabase();
  const { data } = await db
    .from('heyme_search_results')
    .select('photo_id')
    .eq('search_session_id', sessionId)
    .eq('photo_id', photoId)
    .maybeSingle();
  return Boolean(data);
}

export async function listSearchSessionPhotos(sessionId) {
  const db = getSupabase();
  const rows = unwrap(
    await db
      .from('heyme_search_results')
      .select('heyme_event_photos(id, file_name, mime_type, drive_file_id)')
      .eq('search_session_id', sessionId),
    'listSearchSessionPhotos',
  );
  return rows.map((r) => r.heyme_event_photos).filter(Boolean);
}

export async function deleteExpiredSearchSessions() {
  const db = getSupabase();
  const nowIso = new Date().toISOString();
  return unwrap(
    await db.from('heyme_search_sessions').delete().lt('expires_at', nowIso),
    'deleteExpiredSearchSessions',
  );
}

/**
 * Authorizes a single photo for a session token in one round-trip (migration
 * 0007's heyme_authorize_session_photo), enforcing expiry and result-set
 * membership inside the function. Zero rows means not authorized / expired /
 * not in this search's results — returned as null, with no way to tell those
 * apart from the outside. Otherwise returns everything the delivery path needs.
 */
export async function authorizeSessionPhoto(token, photoId) {
  const db = getSupabase();
  const rows = unwrap(
    await db.rpc('heyme_authorize_session_photo', { p_token: token, p_photo_id: photoId }),
    'authorizeSessionPhoto',
  );
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row) return null;
  return {
    photoId: row.photo_id,
    eventId: row.event_id,
    driveFileId: row.drive_file_id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    previewKey: row.preview_key,
  };
}

/**
 * The full gallery for a session token (migration 0007's heyme_session_gallery):
 * event info plus the photos it found, already rank-ordered. A missing/expired
 * session yields no rows -> null. A valid session with no results yields a
 * single row whose photo_id is null, which we filter out, leaving an empty
 * photos array.
 */
export async function sessionGallery(token) {
  const db = getSupabase();
  const rows = unwrap(
    await db.rpc('heyme_session_gallery', { p_token: token }),
    'sessionGallery',
  );
  if (!rows || rows.length === 0) return null;
  const first = rows[0];
  return {
    sessionId: first.session_id,
    event: { id: first.event_id, name: first.event_title },
    expiresAt: first.expires_at,
    photos: rows.filter((r) => r.photo_id).map((r) => ({ id: r.photo_id, name: r.file_name })),
  };
}
