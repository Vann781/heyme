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
});
