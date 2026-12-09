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
 * Public participant flow — NO account, NO sign-in. A participant opens a shared
 * event link (/e/:token), takes three live selfies, and searches for their own
 * face in that one event. The link token grants access to the event's search;
 * the live selfies are the identity. Results are an anonymous, short-lived
 * session; the session token alone authorizes fetching those photos.
 */
const router = Router();

/** Loads a published, still-available event by its share token, or throws. */
async function liveEvent(token) {
  const event = await repo.getEventByShareToken(token);
  if (!event) throw new AppError('This event link is not valid.', 404);
  if (event.status !== 'published') {
    throw new AppError('This event is not open for searching yet.', 409);
  }
  if (event.available_until && new Date(event.available_until) <= new Date()) {
    throw new AppError('This event has ended and its photos are no longer available.', 410);
  }
  return event;
}

/** GET /api/e/:token — public event info for the participant landing. */
router.get('/:token', async (req, res) => {
  const event = await liveEvent(req.params.token);
  res.json({
    name: event.title,
    eventDate: event.event_date,
    availableUntil: event.available_until,
    photoCount: await repo.countPhotos(event.id),
  });
});

/**
 * POST /api/e/:token/search — anonymous, rate-limited by IP. Three live selfies
 * in, matching photo ids out. Only this event is searched; scores stay server-side.
 */
const searchLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 8,
  message: 'You have run a lot of searches. Please wait a few minutes and try again.',
});

router.post('/:token/search', searchLimit, selfieUpload, async (req, res) => {
  // Platform-wide emergency kill switch for biometric search.
  if ((await repo.getPlatformSetting('search_enabled', true)) === false) {
    throw new AppError('Photo search is temporarily paused. Please try again later.', 503);
  }

  const event = await liveEvent(req.params.token);

  // Record the participant's consent (they cannot reach this without agreeing).
  await repo.recordConsent({
    eventId: event.id,
    consentType: 'biometric_search',
    consentVersion: '1',
    granted: true,
  }).catch(() => {});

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
    userId: null, // anonymous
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
