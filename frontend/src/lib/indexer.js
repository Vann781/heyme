import { api } from '../services/api.js';
import { loadModels, detectEmbedAndPreview } from './face.js';

/**
 * Runs event indexing entirely in the organizer's browser:
 *   list photos -> download each -> detect + embed on-device -> submit embeddings.
 * The server never loads a model for this path. Embeddings use the same "small"
 * model the server uses for selfie search, so they're compatible.
 */
export async function indexInBrowser(eventId, { onProgress = () => {} } = {}) {
  onProgress({ state: 'loading', message: 'Loading face models (one-time)…' });
  await loadModels((name) => api.modelBuffer(name), (m) => onProgress({ state: 'loading', message: m }));

  const { photos } = await api.drivePhotos(eventId);
  if (!photos.length) {
    await api.submitBrowserIndex(eventId, { reset: true, done: true });
    onProgress({ state: 'ready', processed: 0, total: 0, faces: 0, failed: 0 });
    return { processed: 0, faces: 0, failed: 0 };
  }

  await api.submitBrowserIndex(eventId, { reset: true });

  let processed = 0, faces = 0, failed = 0;
  let batch = [];
  for (const p of photos) {
    try {
      const blob = await api.drivePhotoBlob(eventId, p.id, p.name);
      // One decode yields both the embeddings and a gallery preview.
      const { faces: faceList, preview } = await detectEmbedAndPreview(blob);
      batch.push({ driveFileId: p.id, fileName: p.name, mimeType: p.mimeType, faces: faceList });
      processed += 1; faces += faceList.length;
      // Previews are a nicety for the participant gallery — never let one fail
      // the photo, change the counts, or stop indexing.
      if (preview) {
        try { await api.uploadPreview(eventId, p.id, p.name, preview, p.mimeType); } catch { /* non-fatal */ }
      }
    } catch {
      failed += 1;
    }
    onProgress({ state: 'indexing', processed, total: photos.length, faces, failed });
    if (batch.length >= 5) { await api.submitBrowserIndex(eventId, { items: batch }); batch = []; }
  }
  if (batch.length) await api.submitBrowserIndex(eventId, { items: batch });
  await api.submitBrowserIndex(eventId, { done: true });

  onProgress({ state: 'ready', processed, total: photos.length, faces, failed });
  return { processed, faces, failed };
}
