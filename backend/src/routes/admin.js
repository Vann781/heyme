import { Router } from 'express';
import { config } from '../config.js';
import { AppError } from '../middleware/errorHandler.js';
import * as repo from '../db/heyme.js';
import { getGoogleDriveService, parseDriveFolderId } from '../services/googleDrive.js';
import { getEventIndexer } from '../services/eventIndexer.js';

/** Proof-of-control marker name an organizer adds to their folder. */
const markerFor = (event) => `heyme-verify-${String(event.id).slice(0, 8)}`;

/** Public participant link for a published event. */
const shareUrl = (token) => (token ? `${config.frontendUrl}/e/${token}` : null);

/**
 * Organizer routes (mounted at /api/admin for frontend compatibility). Any
 * signed-in user is the owner of their own organization — created on demand —
 * and manages that org's events. Per-event actions are authorized against
 * heyme_ membership server-side; a user can never touch another org's events.
 *
 * Actual photo INDEXING is not here: it runs in the organizer's local indexer
 * against the connected Drive folder and submits results. Indexing therefore
 * needs the Drive service account to be configured (see docs/GOOGLE_DRIVE_SETUP).
 */
const router = Router();

/** The caller's organization (created on first use). */
async function callerOrg(req) {
  return repo.getOrCreateOrgForUser(req.user.id, req.user.email ? `${req.user.email}'s events` : 'My organization');
}

/** Ensures the caller organizes this event, returning it. */
async function organizerEvent(req) {
  const event = await repo.getEvent(req.params.eventId);
  if (!event) throw new AppError('Event not found', 404);
  if (!(await repo.isEventOrganizer(req.user.id, event.id))) {
    throw new AppError('Not authorized', 403);
  }
  return event;
}

/** GET /api/admin/events — this organizer's events with counts. */
router.get('/events', async (req, res) => {
  const org = await callerOrg(req);
  const events = await repo.listEventsForOrg(org.id);
  const indexer = getEventIndexer();

  const withCounts = await Promise.all(
    events.map(async (event) => {
      const source = await repo.getDriveSource(event.id);
      return {
        id: event.id,
        name: event.title,
        status: event.status,
        eventDate: event.event_date,
        availableUntil: event.available_until,
        photoCount: await repo.countPhotos(event.id),
        faceCount: await repo.countFaces(event.id),
        drive: source ? { connected: true, verified: source.control_verified } : { connected: false },
        progress: indexer.progressFor(event.id),
        shareToken: event.share_token ?? null,
        shareUrl: shareUrl(event.share_token),
      };
    }),
  );
  res.json({ organization: { id: org.id, name: org.name }, events: withCounts, busyWith: indexer.busyWith });
});

/** Max active events per organization (free tier; overridable via platform setting). */
const MAX_ACTIVE_EVENTS = 5;

/** POST /api/admin/events — create an event. */
router.post('/events', async (req, res) => {
  const title = String(req.body?.title ?? '').trim();
  if (!title) throw new AppError('An event name is required.', 400);

  const org = await callerOrg(req);
  if (!(await repo.orgIsActive(org.id))) {
    throw new AppError('This organization is suspended. Contact support.', 403);
  }
  const limit = (await repo.getPlatformSetting('max_active_events')) ?? MAX_ACTIVE_EVENTS;
  if ((await repo.countActiveEventsForOrg(org.id)) >= limit) {
    throw new AppError(`You've reached the limit of ${limit} events. Delete one to add another.`, 409);
  }

  const event = await repo.createEvent({
    organizationId: org.id,
    title,
    eventDate: req.body?.eventDate ?? null,
    createdBy: req.user.id,
  });
  res.status(201).json({ id: event.id, name: event.title, status: event.status });
});

/** POST /api/admin/events/:eventId/unpublish — take an event offline. */
router.post('/events/:eventId/unpublish', async (req, res) => {
  const event = await organizerEvent(req);
  await repo.unpublishEvent(event.id);
  res.json({ ok: true });
});

/** POST /api/admin/events/:eventId/extend — extend availability (body: days). */
router.post('/events/:eventId/extend', async (req, res) => {
  const event = await organizerEvent(req);
  const days = Math.min(90, Math.max(1, Number(req.body?.days) || 15));
  const updated = await repo.extendEvent(event.id, days);
  res.json({ availableUntil: updated.available_until });
});

/** DELETE /api/admin/events/:eventId — delete an event (Drive originals untouched). */
router.delete('/events/:eventId', async (req, res) => {
  const event = await organizerEvent(req);
  await repo.deleteEvent(event.id);
  res.json({ ok: true });
});

/** POST /api/admin/events/:eventId/sync — re-read the Drive folder and re-index. */
router.post('/events/:eventId/sync', async (req, res) => {
  const event = await organizerEvent(req);
  const source = await repo.getDriveSource(event.id);
  if (!source || !source.control_verified) throw new AppError('Connect and verify a Drive folder first.', 409);
  const { accepted, reason } = getEventIndexer().start(event.id);
  if (!accepted) throw new AppError(reason, 409);
  res.status(202).json({ status: 'indexing' });
});

/** POST /api/admin/events/:eventId/publish — open the event to participants. */
router.post('/events/:eventId/publish', async (req, res) => {
  const event = await organizerEvent(req);
  const updated = await repo.publishEvent(event.id);
  res.json({
    id: updated.id,
    status: updated.status,
    availableUntil: updated.available_until,
    shareToken: updated.share_token,
    shareUrl: shareUrl(updated.share_token),
  });
});

/** POST /api/admin/events/:eventId/members — authorize a participant by email. */
router.post('/events/:eventId/members', async (req, res) => {
  const event = await organizerEvent(req);
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  if (!email) throw new AppError('A participant email is required.', 400);

  const profile = await repo.getProfileByEmail(email);
  if (!profile) {
    throw new AppError('That person has not signed in yet. Ask them to sign in once, then add them.', 404);
  }
  await repo.addEventMember(event.id, profile.id);
  res.status(201).json({ ok: true });
});

/** GET /api/admin/drive/service-account — the email organizers share folders with. */
router.get('/drive/service-account', async (req, res) => {
  const email = await getGoogleDriveService().getServiceAccountEmail();
  res.json({ email });
});

/**
 * POST /api/admin/events/:eventId/drive — connect a Drive folder.
 *
 * Frictionless by default: paste a link and it connects as soon as HeyMe can
 * read the folder (a public "anyone with the link" folder, or one already shared
 * with the service account). We only ask the organizer to share it when we
 * genuinely cannot see it. Proof-of-control is optional and off by default; a
 * platform admin can turn it on with the `require_folder_control` setting.
 */
router.post('/events/:eventId/drive', async (req, res) => {
  const event = await organizerEvent(req);
  const folderId = parseDriveFolderId(req.body?.folderUrl);
  if (!folderId) throw new AppError('Paste the Google Drive folder link.', 400);

  const drive = getGoogleDriveService();
  let info;
  try {
    info = await drive.getFolderInfo(folderId); // throws 403 if we can't see it
  } catch (err) {
    if (err?.status === 403) {
      res.json({ connected: false, needsAccess: true, serviceAccountEmail: await drive.getServiceAccountEmail() });
      return;
    }
    throw err;
  }

  const requireControl = (await repo.getPlatformSetting('require_folder_control', false)) === true;
  const ownsIt = Boolean(req.user.email) && info.owners.includes(req.user.email.toLowerCase());
  const verified = !requireControl || ownsIt;

  await repo.upsertDriveSource(event.id, { folderId, folderUrl: req.body.folderUrl, controlVerified: verified });
  await repo.setEventStatus(event.id, 'source_connected');

  if (verified) {
    res.json({ verified: true, folder: { name: info.name } });
    return;
  }
  // Only reached when require_folder_control is on and the caller isn't the owner.
  res.json({
    verified: false,
    folder: { name: info.name },
    marker: markerFor(event),
    instructions: `Create an empty folder named "${markerFor(event)}" inside this Drive folder, then verify.`,
  });
});

/** POST /api/admin/events/:eventId/drive/verify — confirm the control marker. */
router.post('/events/:eventId/drive/verify', async (req, res) => {
  const event = await organizerEvent(req);
  const source = await repo.getDriveSource(event.id);
  if (!source) throw new AppError('Connect a Drive folder first.', 400);

  const found = await getGoogleDriveService().folderHasItemNamed(source.drive_folder_id, markerFor(event));
  if (!found) {
    throw new AppError(`Could not find "${markerFor(event)}" in the folder yet. Add it, then try again.`, 400);
  }
  await repo.setDriveControlVerified(event.id, true);
  await repo.setEventStatus(event.id, 'source_connected');
  res.json({ verified: true });
});

/** POST /api/admin/events/:eventId/index — index the connected folder. */
router.post('/events/:eventId/index', async (req, res) => {
  const event = await organizerEvent(req);
  const source = await repo.getDriveSource(event.id);
  if (!source || !source.control_verified) {
    throw new AppError('Connect and verify a Drive folder before processing photos.', 409);
  }
  const { accepted, reason } = getEventIndexer().start(event.id);
  if (!accepted) throw new AppError(reason, 409);
  res.status(202).json({ id: event.id, status: 'indexing' });
});

export default router;
