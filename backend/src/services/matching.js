import * as repo from '../db/heyme.js';
import { compareEmbeddings } from './faceRecognition.js';
import { config } from '../config.js';
import { AppError } from '../middleware/errorHandler.js';

/**
 * Compares a participant's selfies against the faces stored for ONE event.
 *
 *   faceScore(face)   = best cosine similarity between that face and any selfie
 *   agreement(face)   = how many of the three selfies match it on their own
 *   photoScore(photo) = the best faceScore among the faces in that photo
 *
 * A photo matches when its best face reaches the threshold. Results rank by
 * agreement first, score second, so a photo all three selfies recognize
 * outranks one a single selfie found. Each photo appears once. The event id is
 * applied in the query, so faces from other events are never loaded.
 */
export class MatchingService {
  constructor({ threshold, repo: repoOverride } = {}) {
    this.threshold = threshold ?? config.faceMatchThreshold;
    this.repo = repoOverride ?? repo; // injectable for tests
  }

  async findMatches(selfieEmbeddings, eventId) {
    if (!Array.isArray(selfieEmbeddings) || selfieEmbeddings.length === 0) {
      throw new AppError('No selfies to search with', 400);
    }

    const event = await this.repo.getEvent(eventId);
    if (!event) throw new AppError('Event not found', 404);
    if (!['ready', 'published'].includes(event.status)) {
      throw new AppError('This event is still being prepared. Please try again later.', 409);
    }

    // Preferred path: the whole comparison runs in Postgres/pgvector and comes
    // back already ranked. No embeddings are streamed into the Node heap, and
    // no extra COUNT is issued just to report a total.
    if (this.repo.matchEventFaces) {
      const rows = await this.repo.matchEventFaces(event.id, selfieEmbeddings, this.threshold);
      const matches = rows.map((r) => ({
        photoId: r.photoId,
        fileName: r.fileName,
        mimeType: r.mimeType,
        agreement: r.agreement,
        score: r.bestSimilarity,
      }));
      return {
        event: { id: event.id, name: event.title },
        matches,
        searched: { matched: matches.length },
      };
    }

    // Fallback (pre-migration / offline tests): compare in JS. Kept
    // behaviourally identical to the RPC so results don't shift when the
    // migration lands.
    const faces = await this.repo.loadEventEmbeddings(event.id);

    // Best face per photo, keyed by photo so duplicates collapse naturally.
    const best = new Map();
    for (const face of faces) {
      const similarities = selfieEmbeddings.map((selfie) => compareEmbeddings(selfie, face.embedding));
      const score = Math.max(...similarities);
      if (score < this.threshold) continue;

      const agreement = similarities.filter((s) => s >= this.threshold).length;
      const current = best.get(face.photoId);
      // Higher agreement wins; ties break on the higher score — the RPC's exact
      // lexicographic order, so the chosen face per photo matches either path.
      if (
        !current ||
        agreement > current.agreement ||
        (agreement === current.agreement && score > current.score)
      ) {
        best.set(face.photoId, { photoId: face.photoId, score, agreement });
      }
    }

    // Rank agreement first, score second, with a stable photo-id tie-break so
    // equal rows come back in a deterministic order (again matching the RPC).
    const matches = [...best.values()].sort(
      (a, b) =>
        b.agreement - a.agreement ||
        b.score - a.score ||
        (a.photoId < b.photoId ? -1 : a.photoId > b.photoId ? 1 : 0),
    );

    return {
      event: { id: event.id, name: event.title },
      matches,
      searched: { faces: faces.length, photos: await this.repo.countPhotos(event.id) },
    };
  }
}

let instance = null;
export function getMatchingService() {
  instance ??= new MatchingService();
  return instance;
}
