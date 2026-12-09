import { getGoogleDriveService } from './googleDrive.js';
import { getFaceRecognitionService, MODEL_SET } from './faceRecognition.js';
import { ensureDecodableImage, isProcessableImage } from '../utils/imageConverter.js';
import { config } from '../config.js';
import { AppError } from '../middleware/errorHandler.js';
import * as repo from '../db/heyme.js';

/**
 * Indexes one event's connected Drive folder into the heyme_ tables:
 *
 *   Drive folder -> photos -> faces -> 512-d embeddings -> heyme_face_index
 *
 * Photos are held in memory only while their faces are measured, then dropped.
 * One event at a time (face detection is CPU-bound), memory bounded to a single
 * image by concurrency = 1 and the per-file size cap.
 *
 * NOTE on hosting: this runs wherever the backend runs. On Render's 512 MB free
 * tier the `large` model is too big to index safely — run the backend that does
 * indexing on a roomier box (or the organizer's machine), or use FACE_MODEL=small.
 */
export const MODEL_TAG = `insightface/${MODEL_SET}`;

export class EventIndexer {
  constructor() {
    this.current = null;
    this.progress = new Map();
  }

  get busyWith() {
    return this.current;
  }

  progressFor(eventId) {
    return this.progress.get(eventId) ?? null;
  }

  /** Starts indexing in the background. Returns immediately. */
  start(eventId) {
    if (this.current) {
      return { accepted: false, reason: 'Another event is being processed. Please wait.' };
    }
    this.current = eventId;
    this.progress.set(eventId, { state: 'indexing', processed: 0, total: null, faces: 0 });

    this.indexNow(eventId)
      .catch((err) => {
        console.error(`[index] event ${eventId} failed`, err);
        this.progress.set(eventId, { state: 'failed', error: err.message });
        repo.setEventStatus(eventId, 'failed').catch(() => {});
      })
      .finally(() => {
        this.current = null;
      });

    return { accepted: true };
  }

  /** Awaitable index run (used by the local indexer CLI and by start()). */
  async indexNow(eventId) {
    const event = await repo.getEvent(eventId);
    if (!event) throw new AppError('Event not found', 404);

    const source = await repo.getDriveSource(eventId);
    if (!source || !source.control_verified) {
      throw new AppError('Connect and verify a Drive folder before indexing.', 409);
    }

    await repo.setEventStatus(eventId, 'indexing');

    const drive = getGoogleDriveService();
    const face = getFaceRecognitionService();
    await face.load();

    const files = (await drive.listPhotos(source.drive_folder_id)).filter(isProcessableImage);
    await repo.clearEventPhotos(eventId); // replace the previous index
    this.progress.set(eventId, { state: 'indexing', processed: 0, total: files.length, faces: 0 });

    let processed = 0;
    let faces = 0;
    let failed = 0;

    // Sequential: one image resident at a time keeps peak RAM to a single photo.
    for (const file of files) {
      try {
        if (file.size && file.size > config.indexing.maxFileBytes) {
          failed += 1;
          continue; // too large to hold safely; skip gracefully
        }
        const raw = await drive.downloadFileToBuffer(file.id, { maxBytes: config.indexing.maxFileBytes });
        const image = await ensureDecodableImage(raw, { mimeType: file.mimeType, name: file.name });
        const detected = await face.detectAndEmbed(image.buffer);

        // Store the ORIGINAL file reference (delivery re-fetches/re-converts).
        const [photo] = await repo.upsertPhotos(eventId, [
          { id: file.id, name: file.name, mimeType: file.mimeType },
        ]);
        if (detected.length > 0) {
          await repo.insertFaces(eventId, photo.id, detected, {
            modelTag: MODEL_TAG,
            expiresAt: event.available_until ?? null,
          });
        }
        processed += 1;
        faces += detected.length;
      } catch (err) {
        failed += 1;
        console.error(`[index] ${file.name}: ${err.message}`);
      }
      this.progress.set(eventId, { state: 'indexing', processed, total: files.length, faces, failed });
    }

    await repo.setEventStatus(eventId, 'ready', { indexed_at: new Date().toISOString() });
    this.progress.set(eventId, { state: 'ready', processed, total: files.length, faces, failed });
    return { processed, faces, failed, total: files.length };
  }
}

let instance = null;
export function getEventIndexer() {
  instance ??= new EventIndexer();
  return instance;
}
