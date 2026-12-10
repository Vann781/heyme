import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { AppError } from '../middleware/errorHandler.js';
import * as repo from '../db/heyme.js';
import * as storage from '../db/storage.js';
import { getGoogleDriveService, parseDriveFolderId } from '../services/googleDrive.js';
import { getEventIndexer, MODEL_TAG } from '../services/eventIndexer.js';
import { isHeif, heifToJpeg, isProcessableImage } from '../utils/imageConverter.js';

/** Small ONNX models served to signed-in organizers for browser-side indexing. */
const BROWSER_MODELS = { 'detector.onnx': 'scrfd_500m.onnx', 'recognizer.onnx': 'mobilefacenet.onnx' };

/** Proof-of-control marker name an organizer adds to their folder. */
const markerFor = (event) => `heyme-verify-${String(event.id).slice(0, 8)}`;

/** Public participant link for a published event. */
const shareUrl = (token) => (token ? `${config.frontendUrl}/e/${token}` : null);

/**
 * In-memory single-file upload for a browser-generated WebP preview. Small by
 * design — a gallery thumbnail, not an original — so a 2 MB ceiling is ample
 * and keeps memory bounded. Only WebP is accepted; anything else is rejected
 * before it reaches the handler.
 */
const previewUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter(req, file, callback) {
    if ((file.mimetype ?? '').toLowerCase() === 'image/webp') {
      callback(null, true);
      return;
    }
    callback(new AppError('A preview must be a WebP image.', 400));
  },
}).single('preview');

/** Turns multer's errors into the same user-safe shape as everything else. */
function previewUploadMw(req, res, next) {
  previewUpload(req, res, (err) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'That preview image is too large.'
          : 'We could not read the uploaded preview.';
      next(new AppError(message, 400));
      return;
    }
    next(err);
  });
}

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
  // Reclaim the event's stored preview bytes. Best-effort: the DB rows are
  // already gone, so a storage hiccup must not fail the delete.
  await storage.removeEventPreviews(event.id);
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

// =========================================================================
// Browser-side indexing: the organizer's own device runs the face pipeline and
// submits embeddings. The server never loads a model for this path.
// =========================================================================

/** GET /api/admin/models/:name — serve a small ONNX model to a signed-in organizer. */
router.get('/models/:name', (req, res) => {
  const file = BROWSER_MODELS[req.params.name];
  if (!file) throw new AppError('Unknown model.', 404);
  const full = path.join(config.modelsDir, file);
  if (!fs.existsSync(full)) throw new AppError('Model not available on the server.', 503);
  res.set('Cache-Control', 'private, max-age=86400');
  res.type('application/octet-stream');
  fs.createReadStream(full).pipe(res);
});

/** GET /api/admin/events/:eventId/drive/photos — the connected folder's image list. */
router.get('/events/:eventId/drive/photos', async (req, res) => {
  const event = await organizerEvent(req);
  const source = await repo.getDriveSource(event.id);
  if (!source) throw new AppError('Connect a Drive folder first.', 409);

  const files = (await getGoogleDriveService().listPhotos(source.drive_folder_id)).filter(isProcessableImage);
  res.json({ modelTag: MODEL_TAG, photos: files.map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, size: f.size })) });
});

/**
 * GET /api/admin/events/:eventId/drive/file/:fileId — stream one photo to the
 * organizer's browser (HEIC converted to JPEG so the browser can decode it).
 */
router.get('/events/:eventId/drive/file/:fileId', async (req, res) => {
  await organizerEvent(req);
  const drive = getGoogleDriveService();
  const { fileId } = req.params;

  if (isHeif({ name: req.query.name })) {
    const buf = await drive.downloadFileToBuffer(fileId, { maxBytes: config.image.maxHeicBytes });
    res.type('image/jpeg').set('Cache-Control', 'private, no-store').send(await heifToJpeg(buf));
    return;
  }
  res.set('Cache-Control', 'private, no-store');
  (await drive.downloadFile(fileId)).pipe(res);
});

/**
 * POST /api/admin/events/:eventId/index/browser — receive embeddings the browser
 * computed. reset starts a fresh index; done marks the event ready.
 * body: { reset?, done?, items?: [{ driveFileId, fileName, mimeType, faces: [{faceIndex, embedding, score}] }] }
 */
router.post('/events/:eventId/index/browser', async (req, res) => {
  const event = await organizerEvent(req);
  const { reset, done, items = [] } = req.body ?? {};

  if (reset) {
    await repo.clearEventPhotos(event.id);
    await repo.setEventStatus(event.id, 'indexing');
  }

  for (const item of items) {
    if (!item?.driveFileId) continue;
    const [photo] = await repo.upsertPhotos(event.id, [
      { id: item.driveFileId, name: item.fileName, mimeType: item.mimeType },
    ]);
    const faces = (item.faces ?? []).filter((f) => Array.isArray(f.embedding) && f.embedding.length === 512);
    if (faces.length) {
      await repo.insertFaces(event.id, photo.id, faces, { modelTag: MODEL_TAG, expiresAt: event.available_until ?? null });
    }
  }

  if (done) await repo.setEventStatus(event.id, 'ready', { indexed_at: new Date().toISOString() });
  res.json({ ok: true });
});

/**
 * POST /api/admin/events/:eventId/photos/preview — store a WebP preview the
 * organizer's browser generated during indexing. The multipart body carries the
 * `preview` file plus the photo's driveFileId and name. We resolve (or create)
 * the photo row idempotently to get its id, upload the preview under a
 * deterministic key, and record that key. Preview handling is kept entirely
 * separate from the embeddings path, so a preview failure never corrupts the
 * index — it just returns a clean error.
 */
router.post('/events/:eventId/photos/preview', previewUploadMw, async (req, res) => {
  const event = await organizerEvent(req);

  const driveFileId = String(req.body?.driveFileId ?? req.query?.driveFileId ?? '').trim();
  const name = String(req.body?.name ?? req.query?.name ?? '').trim();
  if (!driveFileId) throw new AppError('A driveFileId is required.', 400);
  if (!req.file?.buffer) throw new AppError('A preview image is required.', 400);

  // Idempotent by (event, drive_file_id). Reuse the row indexing already made so
  // its real file_name / mime_type are preserved; only create one if missing.
  // A preview can arrive before the embeddings batch has created the photo row,
  // so when we create it here we must supply a valid (NOT NULL) mime_type: use
  // the original type the browser sent, falling back to a safe default.
  let photo = await repo.getPhotoByDriveFileId(event.id, driveFileId);
  if (!photo) {
    const mimeType = String(req.body?.mimeType ?? req.query?.mimeType ?? '').trim() || 'image/jpeg';
    [photo] = await repo.upsertPhotos(event.id, [{ id: driveFileId, name, mimeType }]);
  }

  // Deterministic key so a re-indexed photo overwrites its own preview.
  const key = `${event.id}/${photo.id}.webp`;
  await storage.uploadPreview(key, req.file.buffer);
  await repo.setPhotoPreviewKey(photo.id, key);

  res.json({ ok: true });
});

export default router;
