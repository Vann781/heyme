import fs from 'node:fs';
import { config } from '../config.js';
import { getDb } from '../db/database.js';
import * as queries from '../db/queries.js';
import { getGoogleDriveService } from './googleDrive.js';
import { getFaceRecognitionService } from './faceRecognition.js';
import { ensureDecodableImage, isHeif, isProcessableImage } from '../utils/imageConverter.js';
import { AppError } from '../middleware/errorHandler.js';

/**
 * Turns a Google Drive event folder into rows in SQLite:
 *
 *   Drive folder -> photos -> faces -> embeddings -> SQLite
 *
 * Photos are held only while their faces are measured, then dropped — a small
 * file in memory, a large one streamed to a temp file that is deleted straight
 * after. Nothing is sent back to Drive: the originals stay where the organizer
 * put them.
 */

/**
 * Downloads run ahead of face processing so the CPU is not idle waiting on the
 * network. Failures are carried through rather than thrown, so one bad file
 * cannot abort a long run.
 *
 * `depth` is how many downloads are kept in flight. 1 serializes download and
 * processing so only one photo is ever resident — the memory-safe default. It
 * is clamped to at least 1: a depth of 0 would leave the queue empty forever.
 */
async function* withPrefetch(items, load, depth = config.indexing.prefetch) {
  const inFlight = Math.max(1, depth);
  const queue = [];
  let next = 0;

  const fill = () => {
    while (queue.length < inFlight && next < items.length) {
      const item = items[next];
      next += 1;
      queue.push({
        item,
        promise: load(item).then(
          (value) => ({ value }),
          (error) => ({ error }),
        ),
      });
    }
  };

  fill();
  while (queue.length > 0) {
    const { item, promise } = queue.shift();
    fill();
    yield { item, ...(await promise) };
  }
}

export class IndexingService {
  constructor({ db, drive, faceRecognition } = {}) {
    this.db = db ?? null;
    this.drive = drive ?? null;
    this.face = faceRecognition ?? null;
  }

  get database() {
    return (this.db ??= getDb());
  }

  get driveService() {
    return (this.drive ??= getGoogleDriveService());
  }

  get faceService() {
    return (this.face ??= getFaceRecognitionService());
  }

  /**
   * Reads the Drive root folder and makes sure every event folder has a row.
   * Events are never deleted here — an event whose folder disappears keeps its
   * indexed photos until someone removes it deliberately.
   */
  async syncEvents() {
    const folders = await this.driveService.listEvents();
    const before = queries.listEvents(this.database).length;

    for (const folder of folders) {
      queries.upsertEvent(this.database, {
        driveFolderId: folder.id,
        name: folder.name.trim(),
      });
    }

    const total = queries.listEvents(this.database).length;
    return { discovered: folders.length, added: total - before, total };
  }

  /**
   * Indexes one event from scratch. Re-running replaces the previous index,
   * which is the simple and safe approach the README asks for.
   */
  async indexEvent(eventId, { onProgress } = {}) {
    const event = queries.getEvent(this.database, eventId);
    if (!event) throw new AppError('Event not found', 404);

    const started = Date.now();
    queries.setEventStatus(this.database, event.id, 'indexing');

    try {
      await this.faceService.load();

      const driveFiles = await this.driveService.listPhotos(event.drive_folder_id);
      const images = driveFiles.filter(isProcessableImage);

      // Old rows go only once the new listing is in hand, so a Drive failure
      // cannot leave the event with nothing.
      queries.clearEventIndex(this.database, event.id);

      const stats = {
        event: event.name,
        total: images.length,
        skippedUnsupported: driveFiles.length - images.length,
        processed: 0,
        failed: 0,
        faces: 0,
        photosWithFaces: 0,
      };

      const { maxFileBytes, streamToTempThresholdBytes } = config.indexing;

      // Each photo becomes either an in-memory buffer or a temp file on disk.
      // A large file streams to disk so its compressed bytes never sit in the
      // heap; sharp then decodes straight from the path. HEIC must be decoded
      // whole, so it always takes the buffer path. The loop cleans up after.
      const prepare = async (file) => {
        const size = Number(file.size) || 0;
        if (size && size > maxFileBytes) {
          throw new AppError(
            `File is ${Math.round(size / (1024 * 1024))} MB, over the ` +
              `${Math.round(maxFileBytes / (1024 * 1024))} MB limit`,
            413,
          );
        }

        const canStream = typeof this.driveService.downloadFileToTemp === 'function';
        if (canStream && !isHeif(file) && size > streamToTempThresholdBytes) {
          const tempPath = await this.driveService.downloadFileToTemp(file.id, file.name, {
            maxBytes: maxFileBytes,
          });
          return { input: tempPath, cleanup: () => fs.promises.rm(tempPath, { force: true }) };
        }

        const raw = await this.driveService.downloadFileToBuffer(file.id, { maxBytes: maxFileBytes });
        const { buffer } = await ensureDecodableImage(raw, file);
        return { input: buffer, cleanup: () => {} };
      };

      for await (const { item: file, value, error } of withPrefetch(images, prepare)) {
        if (error) {
          stats.failed += 1;
          console.error(`[index] ${file.name}: download failed — ${error.message}`);
          onProgress?.({ ...stats, current: file.name });
          continue;
        }

        try {
          const faces = await this.faceService.detectAndEmbed(value.input);
          this.#storePhoto(event.id, file, faces);

          stats.processed += 1;
          stats.faces += faces.length;
          if (faces.length > 0) stats.photosWithFaces += 1;
        } catch (err) {
          stats.failed += 1;
          console.error(`[index] ${file.name}: processing failed — ${err.message}`);
        } finally {
          // Delete the temp file (if any) and release the buffer before the
          // next photo is pulled in, so at most one image is ever resident.
          await value.cleanup();
          value.input = null;
        }

        onProgress?.({ ...stats, current: file.name });
      }

      queries.setEventStatus(this.database, event.id, 'ready', {
        indexedAt: new Date().toISOString(),
      });

      return { ...stats, durationMs: Date.now() - started };
    } catch (err) {
      queries.setEventStatus(this.database, event.id, 'failed');
      throw err;
    }
  }

  /** One photo and all of its faces are written together or not at all. */
  #storePhoto(eventId, file, faces) {
    const write = this.database.transaction(() => {
      const photo = queries.insertPhoto(this.database, {
        eventId,
        driveFileId: file.id,
        fileName: file.name,
        mimeType: file.mimeType,
      });

      for (const face of faces) {
        queries.insertEmbedding(this.database, {
          photoId: photo.id,
          embedding: face.embedding,
          faceIndex: face.faceIndex,
        });
      }
    });

    write();
  }
}

let instance = null;

export function getIndexingService() {
  instance ??= new IndexingService();
  return instance;
}
