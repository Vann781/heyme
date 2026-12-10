import sharp from 'sharp';
import { config } from '../config.js';

/**
 * Produces a small WebP preview from a decoded/JPEG image buffer.
 *
 * Used two ways: as the on-demand fallback when an event has no stored preview
 * (older events, or one not yet generated), and anywhere the backend needs a
 * lightweight thumbnail without streaming the full Drive original. HEIC is
 * converted to JPEG upstream (the existing heifToJpeg path) before it reaches
 * here, so this only ever sees something sharp can decode directly.
 *
 *   .rotate()  — honour EXIF orientation; phone photos are routinely sideways.
 *   .resize()  — fit inside a maxEdge box, never enlarging a smaller source.
 *   .webp()    — small, well-supported, good quality-per-byte for thumbnails.
 *
 * limitInputPixels reuses the decode-bomb guard the rest of the pipeline relies
 * on, so a crafted header can't exhaust the host here either.
 */
export async function toPreviewWebp(buffer, { maxEdge, quality } = {}) {
  const edge = maxEdge ?? config.preview.maxEdge;
  const q = quality ?? config.preview.quality;

  return sharp(buffer, { limitInputPixels: config.image.maxPixels })
    .rotate()
    .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: q })
    .toBuffer();
}
