/**
 * Supabase Storage helpers for gallery previews (private bucket).
 *
 * Previews are small WebP thumbnails kept out of the hot path: the browser
 * indexer generates one per photo at index time, uploads it here, and the
 * delivery layer streams it instead of a full Drive original. The bucket is
 * private — these keys never reach the browser directly; every read goes
 * through the service-role backend after a session authorizes the photo.
 *
 * Keys are deterministic (`${eventId}/${photoId}.webp`), so a retry simply
 * overwrites rather than piling up orphans. All private storage keys and Drive
 * credentials stay server-side.
 */
import { getSupabase } from './supabase.js';
import { config } from '../config.js';

/** The private bucket all previews live in. */
function bucket() {
  return getSupabase().storage.from(config.preview.bucket);
}

/**
 * Uploads (or overwrites) a WebP preview at `key`. Deterministic keys plus
 * upsert make retries idempotent — the same photo re-indexed just replaces its
 * preview rather than erroring on a duplicate.
 */
export async function uploadPreview(key, buffer) {
  const { error } = await bucket().upload(key, buffer, {
    contentType: 'image/webp',
    upsert: true,
  });
  if (error) {
    const err = new Error(`uploadPreview: ${error.message}`);
    err.cause = error;
    throw err;
  }
}

/**
 * Downloads a preview as a Buffer, or null when it is missing or the download
 * fails. The Storage download API hands back a Blob; we materialize it into a
 * Node Buffer. Null is a normal, expected answer (old events have no preview
 * yet), so callers fall back to an on-demand render rather than treating it as
 * an error.
 */
export async function downloadPreview(key) {
  try {
    const { data, error } = await bucket().download(key);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Removes every preview under an event's prefix. Best-effort: used when an event
 * is deleted so the bytes are reclaimed, but a storage hiccup must never block
 * or fail the delete itself, so this never throws.
 */
export async function removeEventPreviews(eventId) {
  try {
    const b = bucket();
    const { data, error } = await b.list(`${eventId}/`);
    if (error || !data || data.length === 0) return;
    const keys = data.map((obj) => `${eventId}/${obj.name}`);
    await b.remove(keys);
  } catch {
    // Best-effort cleanup — swallow everything.
  }
}
