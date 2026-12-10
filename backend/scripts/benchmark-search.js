/**
 * Search (matching stage) micro-benchmark — SYNTHETIC, LOCAL, no PII, no network.
 *
 *   node scripts/benchmark-search.js
 *   node scripts/benchmark-search.js --sizes 500,2000,5000 --iterations 50
 *   node scripts/benchmark-search.js --event <uuid>          also time the live RPC
 *
 * What this measures, and what it does NOT:
 *   - It times ONLY the matching stage — the comparison of three selfie
 *     embeddings against one event's face embeddings, ranked and returned.
 *   - It does NOT time selfie validation/embedding, the DB session write,
 *     Drive/Storage reads, the network, cold starts, or a real phone. It is
 *     therefore NOT an end-to-end number and NOT a warm-prod number.
 *
 * The embeddings are random L2-normalized 512-d vectors (the same shape ArcFace
 * produces) with a few planted matches; no real faces, selfies or tokens are
 * ever involved. Every number printed is measured here and now.
 *
 * The JS path is exercised exactly as backend/tests/matching.test.js does it:
 * a MatchingService with an injected fake repo (getEvent / loadEventEmbeddings /
 * countPhotos), so it needs no database. If Supabase env is configured AND a
 * real --event id is given, the in-DB RPC (repo.matchEventFaces) is timed too,
 * labelled "RPC (live)"; otherwise that section is skipped with a one-line note.
 */
import { performance } from 'node:perf_hooks';
import { config } from '../src/config.js';
import { MatchingService } from '../src/services/matching.js';
import { normalize } from '../src/services/faceRecognition.js';
import * as repo from '../src/db/heyme.js';

const EMBEDDING_DIMS = 512;

// --- args ------------------------------------------------------------------

const argv = process.argv.slice(2);
function flag(name, fallback) {
  const i = argv.indexOf(`--${name}`);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
}

const sizes = String(flag('sizes', '500,2000,5000'))
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0);
const iterations = Math.max(1, Number(flag('iterations', 50)) || 50);
const eventId = flag('event', null);
const threshold = config.faceMatchThreshold;

if (sizes.length === 0) {
  console.error('Usage: node scripts/benchmark-search.js [--sizes 500,2000,5000] [--iterations 50] [--event <uuid>]');
  process.exit(1);
}

// --- synthetic data --------------------------------------------------------

/** A random L2-normalized 512-d vector, the shape the matcher compares. */
function randomEmbedding() {
  const v = new Float32Array(EMBEDDING_DIMS);
  for (let i = 0; i < EMBEDDING_DIMS; i += 1) v[i] = Math.random() - 0.5;
  return normalize(v);
}

/** A slightly perturbed copy of `base`, so it still scores above threshold. */
function nearEmbedding(base, jitter = 0.15) {
  const v = new Float32Array(EMBEDDING_DIMS);
  for (let i = 0; i < EMBEDDING_DIMS; i += 1) v[i] = base[i] + (Math.random() - 0.5) * jitter;
  return normalize(v);
}

/**
 * One synthetic event: `faceCount` faces across ~faceCount/2 photos, plus a few
 * planted near-matches to one of the selfies so the ranked result set is not
 * empty (random 512-d vectors are near-orthogonal and never clear the
 * threshold on their own).
 */
function synthEvent(faceCount, selfies) {
  const photoCount = Math.max(1, Math.floor(faceCount / 2));
  const faces = new Array(faceCount);
  for (let i = 0; i < faceCount; i += 1) {
    faces[i] = {
      photoId: `p${i % photoCount}`,
      faceIndex: i,
      embedding: randomEmbedding(),
    };
  }
  // Plant up to 5 near-matches of selfie[0] on distinct photos.
  const planted = Math.min(5, faceCount);
  for (let i = 0; i < planted; i += 1) {
    faces[i] = { photoId: `p${i}`, faceIndex: i, embedding: nearEmbedding(selfies[0]) };
  }
  return { faces, photoCount, planted };
}

/** The injected repo, matching the shape tests/matching.test.js uses. */
function fakeRepo(faces, photoCount) {
  return {
    getEvent: async () => ({ id: 'synthetic', title: 'Synthetic event', status: 'published' }),
    loadEventEmbeddings: async () => faces,
    countPhotos: async () => photoCount,
    // Deliberately no matchEventFaces, so the JS comparison path runs.
  };
}

// --- stats -----------------------------------------------------------------

function percentile(sortedMs, p) {
  if (sortedMs.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sortedMs.length) - 1;
  return sortedMs[Math.min(sortedMs.length - 1, Math.max(0, rank))];
}

const ms = (n) => n.toFixed(1);
const pad = (s, w) => String(s).padStart(w);

// --- header ----------------------------------------------------------------

console.log('HeyMe — search matching-stage benchmark (SYNTHETIC / local)');
console.log('='.repeat(64));
console.log('These are synthetic, local timings of the MATCHING STAGE ONLY');
console.log('(three selfie embeddings vs one event\'s face embeddings, ranked).');
console.log('NOT end-to-end, NOT a phone, NOT warm-prod, NOT over a network.');
console.log(`threshold=${threshold}  iterations=${iterations}  sizes=${sizes.join(', ')}  dims=${EMBEDDING_DIMS}`);
console.log('');

// --- JS matching path ------------------------------------------------------

const selfies = [randomEmbedding(), randomEmbedding(), randomEmbedding()];

console.log('JS matching path (in-Node comparison — the pre-RPC fallback)');
console.log(
  `  ${pad('faces', 7)}  ${pad('photos', 7)}  ${pad('matched', 7)}  ` +
    `${pad('p50 ms', 9)}  ${pad('p95 ms', 9)}  ${pad('min ms', 9)}  ${pad('max ms', 9)}`,
);

const jsResults = [];
for (const size of sizes) {
  const { faces, photoCount } = synthEvent(size, selfies);
  const svc = new MatchingService({ threshold, repo: fakeRepo(faces, photoCount) });

  // One warm-up pass (JIT), not recorded.
  const warm = await svc.findMatches(selfies, 'synthetic');

  const samples = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    await svc.findMatches(selfies, 'synthetic');
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const row = {
    size,
    photoCount,
    matched: warm.matches.length,
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
    min: samples[0],
    max: samples[samples.length - 1],
  };
  jsResults.push(row);
  console.log(
    `  ${pad(size, 7)}  ${pad(photoCount, 7)}  ${pad(row.matched, 7)}  ` +
      `${pad(ms(row.p50), 9)}  ${pad(ms(row.p95), 9)}  ${pad(ms(row.min), 9)}  ${pad(ms(row.max), 9)}`,
  );
}
console.log('');

// --- live RPC path (optional) ----------------------------------------------

const supabaseConfigured = Boolean(config.supabase.url && config.supabase.serviceRoleKey);

if (!eventId) {
  console.log('RPC (live): skipped — no --event <uuid> given.');
} else if (!supabaseConfigured) {
  console.log('RPC (live): skipped — SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set in backend/.env.');
} else {
  console.log(`RPC (live): timing heyme_match_event_faces against event=${eventId}`);
  console.log('  (random selfie vectors — this measures DB latency, not match quality)');
  try {
    // Warm-up / existence probe.
    const probe = await repo.matchEventFaces(eventId, selfies, threshold);
    const rpcIterations = Math.min(iterations, 20); // live DB — keep it light
    const samples = [];
    for (let i = 0; i < rpcIterations; i += 1) {
      const t0 = performance.now();
      await repo.matchEventFaces(eventId, selfies, threshold);
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    console.log(
      `  iterations=${rpcIterations}  matched=${probe.length}  ` +
        `p50=${ms(percentile(samples, 50))}ms  p95=${ms(percentile(samples, 95))}ms  ` +
        `min=${ms(samples[0])}ms  max=${ms(samples[samples.length - 1])}ms`,
    );
    console.log('  Note: includes network round-trip to Supabase; not the same as in-DB execution time.');
  } catch (err) {
    console.log(`  RPC unavailable or failed — skipping (${err.message}).`);
  }
}

console.log('');
console.log('Reminder: synthetic matching-stage timings only. For real end-to-end');
console.log('numbers, read the backend [perf] search lines and the frontend [perf]');
console.log('tap->firstThumbnail lines from an actual search (see docs/PERFORMANCE_BENCHMARKS.md).');
