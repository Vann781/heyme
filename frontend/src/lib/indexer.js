import { api } from '../services/api.js';
import { loadModels, detectEmbedAndPreview } from './face.js';

/**
 * Runs event indexing entirely in the organizer's browser:
 *   list photos -> download each -> detect + embed on-device -> submit embeddings.
 * The server never loads a model for this path. Embeddings use the same "small"
 * model the server uses for selfie search, so they're compatible.
 *
 * Throughput: the slow step on a phone / slow connection is the Drive DOWNLOAD,
 * not the maths. So downloads run as a bounded PREFETCH PIPELINE — up to
 * `downloadConcurrency` photos are fetched ahead while the current one is being
 * analysed — and preview uploads fire in parallel. On-device face inference
 * stays strictly SERIAL on purpose: there is a single shared ONNX session, and
 * two concurrent runs on one session are not safe. The overlap of network with
 * compute is where the speed-up comes from, without that risk.
 */
export async function indexInBrowser(eventId, { onProgress = () => {}, downloadConcurrency = 3 } = {}) {
  onProgress({ state: 'loading', message: 'Loading face models (one-time)…' });
  await loadModels((name) => api.modelBuffer(name), (m) => onProgress({ state: 'loading', message: m }));

  const { photos } = await api.drivePhotos(eventId);
  if (!photos.length) {
    await api.submitBrowserIndex(eventId, { reset: true, done: true });
    onProgress({ state: 'ready', processed: 0, total: 0, faces: 0, failed: 0 });
    return { processed: 0, faces: 0, failed: 0 };
  }

  await api.submitBrowserIndex(eventId, { reset: true });

  const window = Math.max(1, downloadConcurrency);
  // dl[i] holds the (pending) download for photo i. A failed download resolves
  // to null rather than rejecting, so one bad file never breaks the pipeline.
  const dl = new Array(photos.length).fill(null);
  const kick = (i) => {
    if (i < photos.length && !dl[i]) {
      dl[i] = api.drivePhotoBlob(eventId, photos[i].id, photos[i].name).then((b) => b, () => null);
    }
  };
  // Prime the pump: start the first `window` downloads.
  for (let i = 0; i < Math.min(window, photos.length); i += 1) kick(i);

  let processed = 0, faces = 0, failed = 0;
  let batch = [];
  const previewUploads = []; // fire-and-forget; settled at the end

  for (let i = 0; i < photos.length; i += 1) {
    kick(i + window); // keep the download window full as we advance
    const p = photos[i];
    try {
      const blob = await dl[i];
      dl[i] = null; // release the reference so the blob can be GC'd
      if (!blob) throw new Error('download failed');

      // One decode yields both the embeddings and a gallery preview.
      const { faces: faceList, preview } = await detectEmbedAndPreview(blob);
      batch.push({ driveFileId: p.id, fileName: p.name, mimeType: p.mimeType, faces: faceList });
      processed += 1; faces += faceList.length;

      // Previews are a nicety for the participant gallery — upload in parallel,
      // and never let one fail the photo, change the counts, or stop indexing.
      if (preview) {
        previewUploads.push(api.uploadPreview(eventId, p.id, p.name, preview, p.mimeType).catch(() => {}));
      }
    } catch {
      failed += 1;
    }
    onProgress({ state: 'indexing', processed, total: photos.length, faces, failed });
    if (batch.length >= 5) { await api.submitBrowserIndex(eventId, { items: batch }); batch = []; }
  }
  if (batch.length) await api.submitBrowserIndex(eventId, { items: batch });

  // Let outstanding preview uploads finish (non-fatal) before we mark done.
  await Promise.allSettled(previewUploads);
  await api.submitBrowserIndex(eventId, { done: true });

  onProgress({ state: 'ready', processed, total: photos.length, faces, failed });
  return { processed, faces, failed };
}
