import { Router } from 'express';
import { AppError } from '../middleware/errorHandler.js';
import * as repo from '../db/heyme.js';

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

  const withCounts = await Promise.all(
    events.map(async (event) => ({
      id: event.id,
      name: event.title,
      status: event.status,
      eventDate: event.event_date,
      availableUntil: event.available_until,
      photoCount: await repo.countPhotos(event.id),
      faceCount: await repo.countFaces(event.id),
    })),
  );
  res.json({ organization: { id: org.id, name: org.name }, events: withCounts });
});

/** POST /api/admin/events — create an event. */
router.post('/events', async (req, res) => {
  const title = String(req.body?.title ?? '').trim();
  if (!title) throw new AppError('An event name is required.', 400);

  const org = await callerOrg(req);
  const event = await repo.createEvent({
    organizationId: org.id,
    title,
    eventDate: req.body?.eventDate ?? null,
    createdBy: req.user.id,
  });
  res.status(201).json({ id: event.id, name: event.title, status: event.status });
});

/** POST /api/admin/events/:eventId/publish — open the event to participants. */
router.post('/events/:eventId/publish', async (req, res) => {
  const event = await organizerEvent(req);
  const updated = await repo.publishEvent(event.id);
  res.json({ id: updated.id, status: updated.status, availableUntil: updated.available_until });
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

/**
 * POST /api/admin/events/:eventId/index — start indexing.
 * Pending the organizer-local indexer + Drive connection; returns a clear state
 * rather than pretending to index. Wired in the indexing phase.
 */
router.post('/events/:eventId/index', async (req, res) => {
  await organizerEvent(req);
  throw new AppError(
    'Indexing runs in the organizer indexer and needs a connected Drive folder. Not yet available.',
    501,
  );
});

export default router;
