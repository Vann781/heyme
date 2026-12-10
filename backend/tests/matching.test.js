import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MatchingService } from '../src/services/matching.js';
import { normalize } from '../src/services/faceRecognition.js';

/**
 * Ranking logic, tested offline with an injected data source. Covers the point
 * of asking for three selfies: a photo more selfies agree on ranks higher, even
 * when another photo has a single higher score.
 */

const selfies = [normalize([1, 0, 0, 0]), normalize([0, 1, 0, 0]), normalize([0, 0, 1, 0])];

function fakeRepo(faces) {
  return {
    getEvent: async () => ({ id: 'ev', title: 'Ev', status: 'published' }),
    loadEventEmbeddings: async () => faces,
    countPhotos: async () => new Set(faces.map((f) => f.photoId)).size,
  };
}

const svc = (faces) => new MatchingService({ threshold: 0.4, repo: fakeRepo(faces) });

/** A repo that answers with the (pre-ranked) RPC path instead of loading faces. */
function fakeRpcRepo(rows) {
  return {
    getEvent: async () => ({ id: 'ev', title: 'Ev', status: 'published' }),
    matchEventFaces: async () => rows,
  };
}

describe('matching', () => {
  it('ranks by selfie agreement first, then score', async () => {
    const faces = [
      { photoId: 'all3', faceIndex: 0, embedding: normalize([1, 1, 1, 0]) }, // agreement 3, score ~0.58
      { photoId: 'one', faceIndex: 0, embedding: normalize([1, 0, 0, 0]) }, // agreement 1, score 1.0
    ];
    const { matches } = await svc(faces).findMatches(selfies, 'ev');
    assert.deepEqual(matches.map((m) => m.photoId), ['all3', 'one']);
    assert.equal(matches[0].agreement, 3);
    assert.equal(matches[1].agreement, 1);
  });

  it('excludes faces below the threshold', async () => {
    const faces = [{ photoId: 'far', faceIndex: 0, embedding: normalize([0, 0, 0, 1]) }];
    const { matches } = await svc(faces).findMatches(selfies, 'ev');
    assert.equal(matches.length, 0);
  });

  it('collapses multiple matching faces in one photo to a single result', async () => {
    const faces = [
      { photoId: 'p', faceIndex: 0, embedding: normalize([1, 0, 0, 0]) },
      { photoId: 'p', faceIndex: 1, embedding: normalize([0, 1, 0, 0]) },
    ];
    const { matches } = await svc(faces).findMatches(selfies, 'ev');
    assert.equal(matches.length, 1);
    assert.equal(matches[0].photoId, 'p');
  });

  it('rejects an empty selfie set', async () => {
    await assert.rejects(() => svc([]).findMatches([], 'ev'), /No selfies/);
  });

  it('picks the higher-agreement face in a photo, not the higher-scoring one', async () => {
    const faces = [
      // All three selfies match this face (agreement 3), but each only moderately.
      { photoId: 'p', faceIndex: 0, embedding: normalize([1, 1, 1, 0]) }, // agreement 3, score ~0.58
      // A single selfie matches this one perfectly (agreement 1, score 1.0).
      { photoId: 'p', faceIndex: 1, embedding: normalize([1, 0, 0, 0]) }, // agreement 1, score 1.0
    ];
    const { matches } = await svc(faces).findMatches(selfies, 'ev');
    assert.equal(matches.length, 1);
    assert.equal(matches[0].agreement, 3); // the three-selfie face wins
    assert.ok(matches[0].score < 0.9, `expected the agreement-3 score, got ${matches[0].score}`);
  });

  it('orders photos with equal agreement and score deterministically by photoId', async () => {
    const faces = [
      { photoId: 'b', faceIndex: 0, embedding: normalize([1, 0, 0, 0]) }, // agreement 1, score 1.0
      { photoId: 'a', faceIndex: 0, embedding: normalize([1, 0, 0, 0]) }, // agreement 1, score 1.0
    ];
    const { matches } = await svc(faces).findMatches(selfies, 'ev');
    assert.deepEqual(matches.map((m) => m.photoId), ['a', 'b']);
  });

  it('uses the repo match RPC when present, surfacing fileName and searched.matched', async () => {
    const rows = [
      { photoId: 'p1', fileName: 'one.jpg', mimeType: 'image/jpeg', agreement: 3, bestSimilarity: 0.92 },
      { photoId: 'p2', fileName: 'two.jpg', mimeType: 'image/jpeg', agreement: 1, bestSimilarity: 0.55 },
    ];
    const service = new MatchingService({ threshold: 0.4, repo: fakeRpcRepo(rows) });
    const { matches, searched } = await service.findMatches(selfies, 'ev');

    assert.deepEqual(matches.map((m) => m.photoId), ['p1', 'p2']); // already ranked by the RPC
    assert.equal(matches[0].fileName, 'one.jpg');
    assert.equal(matches[0].score, 0.92); // bestSimilarity mapped to score
    assert.equal(searched.matched, 2);
  });
});
