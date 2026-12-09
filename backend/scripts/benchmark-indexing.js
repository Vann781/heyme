/**
 * Indexing memory + throughput benchmark — runs the real face-recognition
 * pipeline over a directory of LOCAL images, with no Google Drive involved.
 *
 *   npm run benchmark -- <dir>                 index every image in <dir>
 *   npm run benchmark -- <dir> --limit 100     only the first 100
 *   npm run benchmark -- <dir> --json out.json also write the raw numbers
 *
 * It measures what the audit (docs/CURRENT_SYSTEM_AUDIT.md §4) cares about:
 *   - peak process.memoryUsage().rss  (the 512 MB Render ceiling)
 *   - throughput (photos/second) and average per-photo time
 *   - failure rate (corrupt / oversized / undecodable files are skipped)
 *
 * Every number printed is measured here and now. Nothing is fabricated: run it
 * against real event photos, with the models downloaded, to get real figures.
 *
 * To mirror the optimized indexing path, files above the stream-to-temp
 * threshold are handed to the pipeline as a path (sharp decodes straight from
 * disk, as it does for a streamed temp file); smaller files are read into a
 * buffer first, as a Drive download would be.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';
import { FaceRecognitionService } from '../src/services/faceRecognition.js';
import { ensureDecodableImage, isHeif } from '../src/utils/imageConverter.js';

/** Local files have no Drive MIME type, so pick them by extension. */
const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif)$/i;

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
const limit = Number(args[args.indexOf('--limit') + 1]) || Infinity;
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;

if (!dir) {
  console.error('Usage: npm run benchmark -- <image-dir> [--limit N] [--json out.json]');
  process.exit(1);
}
if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
  console.error(`Not a directory: ${dir}`);
  process.exit(1);
}

const MB = (bytes) => (bytes / (1024 * 1024)).toFixed(0);
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;

/** Tracks peak RSS by polling, since a per-photo sample misses mid-decode spikes. */
function rssTracker() {
  let peak = process.memoryUsage().rss;
  const timer = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss);
  }, 50);
  timer.unref();
  return {
    sample: () => {
      peak = Math.max(peak, process.memoryUsage().rss);
      return peak;
    },
    stop: () => {
      clearInterval(timer);
      return peak;
    },
  };
}

const files = fs
  .readdirSync(dir)
  .filter((name) => IMAGE_EXTENSIONS.test(name))
  .slice(0, limit)
  .map((name) => path.join(dir, name));

if (files.length === 0) {
  console.error(`No processable images in ${dir} (looked for JPEG/PNG/WebP/HEIC by name).`);
  process.exit(1);
}

console.log(`Benchmarking ${files.length} image(s) from ${dir}`);
console.log(`Model set: ${config.faceModel}   threads: ${config.faceThreads}\n`);

const face = new FaceRecognitionService();
const rss = rssTracker();

const baselineRss = process.memoryUsage().rss;
const loadStart = Date.now();
await face.load();
const afterLoadRss = rss.sample();
console.log(
  `Models loaded in ${secs(Date.now() - loadStart)}  ` +
    `(RSS ${MB(baselineRss)} -> ${MB(afterLoadRss)} MB)\n`,
);

const perPhotoMs = [];
let processed = 0;
let failed = 0;
let totalFaces = 0;
let heicCount = 0;

const runStart = Date.now();

for (const file of files) {
  const size = fs.statSync(file).size;
  const started = Date.now();
  try {
    let input;
    if (isHeif({ name: file })) {
      // HEIC must be decoded whole, exactly as the real pipeline does it.
      heicCount += 1;
      ({ buffer: input } = await ensureDecodableImage(fs.readFileSync(file), { name: file }));
    } else if (size > config.indexing.streamToTempThresholdBytes) {
      // Large file: hand sharp the path, as a streamed temp file would be.
      input = file;
    } else {
      // Small file: buffer it, as a Drive download would produce.
      input = fs.readFileSync(file);
    }

    const faces = await face.detectAndEmbed(input);
    input = null; // release before the next image

    processed += 1;
    totalFaces += faces.length;
    perPhotoMs.push(Date.now() - started);
    process.stdout.write(
      `\r  ${processed + failed}/${files.length}  ` +
        `${totalFaces} faces, ${failed} failed, peak RSS ${MB(rss.sample())} MB   `,
    );
  } catch (err) {
    failed += 1;
    perPhotoMs.push(Date.now() - started);
    console.log(`\n  SKIP ${path.basename(file)} — ${err.message}`);
  }
}

const wallMs = Date.now() - runStart;
const peakRss = rss.stop();

const sorted = [...perPhotoMs].sort((a, b) => a - b);
const sum = sorted.reduce((a, b) => a + b, 0);
const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
const avg = sorted.length ? sum / sorted.length : 0;
const throughput = wallMs > 0 ? (processed / (wallMs / 1000)).toFixed(2) : '0';
const failureRate = files.length ? ((failed / files.length) * 100).toFixed(1) : '0';

const report = {
  directory: dir,
  model: config.faceModel,
  threads: config.faceThreads,
  images: files.length,
  processed,
  failed,
  failureRatePct: Number(failureRate),
  heic: heicCount,
  facesFound: totalFaces,
  wallMs,
  throughputPerSec: Number(throughput),
  avgPerPhotoMs: Math.round(avg),
  medianPerPhotoMs: median,
  maxPerPhotoMs: sorted[sorted.length - 1] ?? 0,
  baselineRssBytes: baselineRss,
  afterLoadRssBytes: afterLoadRss,
  peakRssBytes: peakRss,
};

console.log('\n\nResults');
console.log(`  images             ${report.images} (${report.heic} HEIC)`);
console.log(`  processed / failed ${report.processed} / ${report.failed} (${failureRate}% failed)`);
console.log(`  faces found        ${report.facesFound}`);
console.log(`  wall time          ${secs(wallMs)}`);
console.log(`  throughput         ${throughput} photos/s`);
console.log(`  per photo          avg ${report.avgPerPhotoMs}ms, median ${median}ms, max ${report.maxPerPhotoMs}ms`);
console.log(`  RSS baseline       ${MB(baselineRss)} MB`);
console.log(`  RSS after load     ${MB(afterLoadRss)} MB`);
console.log(`  RSS peak           ${MB(peakRss)} MB`);
console.log(
  `\n  ${peakRss <= 512 * 1024 * 1024 ? 'Within' : 'OVER'} the 512 MB Render ceiling.`,
);

if (jsonOut) {
  fs.writeFileSync(jsonOut, JSON.stringify(report, null, 2));
  console.log(`\nWrote ${jsonOut}`);
}
