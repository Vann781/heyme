import { Router } from 'express';
import path from 'node:path';
import { config } from '../config.js';
import { AppError } from '../middleware/errorHandler.js';
import { getGoogleDriveService } from '../services/googleDrive.js';
import { heifToJpeg, isHeif } from '../utils/imageConverter.js';
import * as repo from '../db/heyme.js';

/**
 * Photo delivery. Mounted at /api/searches — a photo is only ever reachable
 * through the search that found it:
 *
 *   /api/searches/:token/photos/:photoId
 *
 * Every request is re-checked against the exact photos that search returned, so
 * a participant cannot walk photo ids or reach a photo from another event. No
 * Drive URL, Drive file id or credential ever reaches the browser.
 */
const router = Router();

/** Resolves and authorizes a photo, or throws. */
async function authorizePhoto(req) {
  const session = await repo.getActiveSearchSessionForUser(req.params.token, req.user.id);
  // One message for "no such search" and "expired", so nothing can be probed.
  if (!session) throw new AppError('This link has expired. Please search again.', 404);

  const photoId = req.params.photoId;
  // The photo must be one this search actually returned — not merely a photo
  // from the same event, and certainly not from another event.
  if (!(await repo.searchSessionHasPhoto(session.id, photoId))) {
    throw new AppError('Photo not found', 404);
  }

  const photo = await repo.getPhoto(photoId);
  if (!photo) throw new AppError('Photo not found', 404);
  return photo;
}

/** Fetches the bytes, converting HEIC so browsers can actually show them. */
async function fetchImage(req, photo) {
  const drive = req.app.locals.driveService ?? getGoogleDriveService();

  if (isHeif({ mimeType: photo.mime_type, name: photo.file_name })) {
    // libheif holds the whole decoded bitmap, the largest transient on the
    // 512 MB web service, so an oversized HEIC is refused (413) up front rather
    // than risked. The bytes are released as soon as the JPEG is produced.
    const original = await drive.downloadFileToBuffer(photo.drive_file_id, {
      maxBytes: config.image.maxHeicBytes,
    });
    return {
      buffer: await heifToJpeg(original),
      mimeType: 'image/jpeg',
      fileName: `${path.parse(photo.file_name).name}.jpg`,
    };
  }

  return {
    stream: await drive.downloadFile(photo.drive_file_id),
    mimeType: photo.mime_type,
    fileName: photo.file_name,
  };
}

/** GET /api/searches/:token — the photos this search found. */
router.get('/:token', async (req, res) => {
  const session = await repo.getActiveSearchSessionForUser(req.params.token, req.user.id);
  if (!session) throw new AppError('This link has expired. Please search again.', 404);

  const event = await repo.getEvent(session.event_id);
  const photos = await repo.listSearchSessionPhotos(session.id);

  res.json({
    event: { id: event.id, name: event.title },
    expiresAt: session.expires_at,
    photos: photos.map((photo) => ({ id: photo.id, name: photo.file_name })),
  });
});

/** GET /api/searches/:token/photos/:photoId — view a matched photo. */
router.get('/:token/photos/:photoId', async (req, res) => {
  const photo = await authorizePhoto(req);
  const image = await fetchImage(req, photo);

  // Private: one participant's photos, never a shared cache.
  res.set('Cache-Control', 'private, no-store');
  res.type(image.mimeType);
  if (image.buffer) { res.send(image.buffer); return; }
  image.stream.pipe(res);
});

/** GET /api/searches/:token/photos/:photoId/download — save a matched photo. */
router.get('/:token/photos/:photoId/download', async (req, res) => {
  const photo = await authorizePhoto(req);
  const image = await fetchImage(req, photo);

  res.set('Cache-Control', 'private, no-store');
  res.type(image.mimeType);
  res.attachment(image.fileName);
  if (image.buffer) { res.send(image.buffer); return; }
  image.stream.pipe(res);
});

export default router;
