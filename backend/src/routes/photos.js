import { Router } from 'express';
import path from 'node:path';
import { config } from '../config.js';
import { AppError } from '../middleware/errorHandler.js';
import { getGoogleDriveService } from '../services/googleDrive.js';
import { heifToJpeg, isHeif } from '../utils/imageConverter.js';
import { toPreviewWebp } from '../utils/preview.js';
import * as repo from '../db/heyme.js';
import * as storage from '../db/storage.js';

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

/**
 * Resolves and authorizes a photo in one round-trip, or throws. The RPC checks
 * session validity, expiry and result-set membership together and returns
 * everything the delivery path needs ({ photoId, eventId, driveFileId,
 * fileName, mimeType, previewKey }). A single ambiguous message covers "no such
 * search", "expired" and "not in this search" so nothing can be probed.
 */
async function authorizePhoto(req) {
  const photo = await repo.authorizeSessionPhoto(req.params.token, req.params.photoId);
  if (!photo) throw new AppError('This link has expired. Please search again.', 404);
  return photo;
}

/** Fetches the bytes, converting HEIC so browsers can actually show them. */
async function fetchImage(req, photo) {
  const drive = req.app.locals.driveService ?? getGoogleDriveService();

  if (isHeif({ mimeType: photo.mimeType, name: photo.fileName })) {
    // libheif holds the whole decoded bitmap, the largest transient on the
    // 512 MB web service, so an oversized HEIC is refused (413) up front rather
    // than risked. The bytes are released as soon as the JPEG is produced.
    const original = await drive.downloadFileToBuffer(photo.driveFileId, {
      maxBytes: config.image.maxHeicBytes,
    });
    return {
      buffer: await heifToJpeg(original),
      mimeType: 'image/jpeg',
      fileName: `${path.parse(photo.fileName).name}.jpg`,
    };
  }

  return {
    stream: await drive.downloadFile(photo.driveFileId),
    mimeType: photo.mimeType,
    fileName: photo.fileName,
  };
}

/** GET /api/searches/:token — the photos this search found (rank-ordered). */
router.get('/:token', async (req, res) => {
  const gallery = await repo.sessionGallery(req.params.token);
  if (!gallery) throw new AppError('This link has expired. Please search again.', 404);

  res.json({
    event: gallery.event,
    expiresAt: gallery.expiresAt,
    photos: gallery.photos,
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

/**
 * GET /api/searches/:token/photos/:photoId/preview — a lightweight WebP for the
 * gallery grid. Prefers the preview stored at index time; falls back to
 * rendering one on the fly for older events (or a storage miss) so every photo
 * always has a thumbnail. The full original is still served by the view and
 * /download routes untouched.
 */
router.get('/:token/photos/:photoId/preview', async (req, res) => {
  const photo = await authorizePhoto(req);

  // Private: one participant's photos, never a shared cache.
  res.set('Cache-Control', 'private, no-store');

  // Fast path: a preview the browser indexer already generated and uploaded.
  if (photo.previewKey) {
    const bytes = await storage.downloadPreview(photo.previewKey);
    if (bytes) {
      res.type('image/webp').send(bytes);
      return;
    }
  }

  // Fallback: no stored preview yet (old event) or the download missed. Pull
  // the Drive original — HEIC converted first — and render a WebP on demand.
  const drive = req.app.locals.driveService ?? getGoogleDriveService();
  let original = await drive.downloadFileToBuffer(photo.driveFileId, {
    maxBytes: config.image.maxHeicBytes,
  });
  if (isHeif({ mimeType: photo.mimeType, name: photo.fileName })) {
    original = await heifToJpeg(original);
  }
  const webp = await toPreviewWebp(original, {
    maxEdge: config.preview.maxEdge,
    quality: config.preview.quality,
  });
  res.type('image/webp').send(webp);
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
