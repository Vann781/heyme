import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { AppError } from '../middleware/errorHandler.js';
import { selfieUpload } from '../middleware/upload.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { validateAndEmbedSelfies } from '../utils/selfieValidation.js';
import { getFaceRecognitionService } from '../services/faceRecognition.js';
import { getMatchingService } from '../services/matching.js';
import * as repo from '../db/heyme.js';

/**
 * Participant-facing events. A participant sees only events they are authorized
 * for (heyme_event_members); authorization is checked server-side on every
 * route. Event ids are UUIDs. Drive file ids never leave the server.
 */
const router = Router();

/** GET /api/events — published events this participant may search. */
router.get('/', async (req, res) => {
  const events = await repo.listPublishedEventsForUser(req.user.id);

  const withCounts = await Promise.all(
    events.map(async (event) => ({
      id: event.id,
      name: event.title,
      status: event.status,
      eventDate: event.event_date,
      photoCount: await repo.countPhotos(event.id),
      faceCount: await repo.countFaces(event.id),
    })),
  );
  res.json(withCounts);
});

/** Loads an event the participant is authorized for, or throws. */
async function authorizedEvent(req) {
  const event = await repo.getEvent(req.params.eventId);
  if (!event) throw new AppError('Event not found', 404);

  const allowed =
    (await repo.isEventParticipant(req.user.id, event.id)) ||
    (await repo.isEventOrganizer(req.user.id, event.id));
  if (!allowed) throw new AppError('You do not have access to this event.', 403);

  return event;
}

/** GET /api/events/:eventId — one event. */
router.get('/:eventId', async (req, res) => {
  const event = await authorizedEvent(req);
  res.json({
    id: event.id,
    name: event.title,
    status: event.status,
    photoCount: await repo.countPhotos(event.id),
  });
});

/**
 * POST /api/events/:eventId/search — three selfies in, matching photo ids out.
 * Only this event is searched. Scores stay on the server.
 */
const searchLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 12,
  message: 'You have run a lot of searches. Please wait a few minutes and try again.',
});

router.post('/:eventId/search', searchLimit, selfieUpload, async (req, res) => {
  const event = await authorizedEvent(req);
  if (!['ready', 'published'].includes(event.status)) {
    throw new AppError('This event is still being prepared. Please try again later.', 409);
  }

  const selfieEmbeddings = await validateAndEmbedSelfies(req.files, getFaceRecognitionService());
  const result = await getMatchingService().findMatches(selfieEmbeddings, event.id);

  console.log(
    `[search] event ${event.id} "${event.title}": ${result.matches.length} matches ` +
      `from ${result.searched.faces} faces in ${result.searched.photos} photos`,
  );

  await repo.deleteExpiredSearchSessions();

  const expiresAt = new Date(Date.now() + config.searchSessionTtlMinutes * 60_000).toISOString();
  const session = await repo.createSearchSession({
    token: randomBytes(32).toString('base64url'),
    eventId: event.id,
    userId: req.user.id,
    expiresAt,
    photoIds: result.matches.map((m) => m.photoId),
  });

  res.json({
    searchId: session.token,
    expiresAt: session.expires_at,
    event: result.event,
    matches: result.matches.map((m) => ({ photoId: m.photoId })),
  });
});

export default router;
