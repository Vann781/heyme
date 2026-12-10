/**
 * In-browser face pipeline — the same SCRFD + MobileFaceNet (buffalo_s / "small")
 * math the backend uses, so embeddings are compatible with the server-side selfie
 * search. Heavy math runs on the organizer's own device via onnxruntime-web.
 *
 * Image decode/resize uses the Canvas API (the backend uses sharp); the detection
 * decoding, NMS, 5-point alignment and L2 normalization are ported verbatim.
 */
import * as ort from 'onnxruntime-web';

ort.env.wasm.numThreads = Math.min(navigator.hardwareConcurrency || 4, 8);
ort.env.wasm.simd = true;
// Serve the wasm runtime from a public CDN (no secrets, cached by the browser).
ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions?.web || '1.31.1'}/dist/`;

const DETECTOR_SIZE = 640;
const STRIDES = [8, 16, 32];
const ANCHORS = 2;
const ARCFACE_SIZE = 112;
const REF = [
  [38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041],
];
const MAX_WORKING = 1600;
const DET_THRESHOLD = 0.5;
const NMS_THRESHOLD = 0.4;
const MIN_FACE = 32;

let detector = null;
let recognizer = null;

/** Loads the two models once (from the organizer-auth backend endpoints). */
export async function loadModels(fetchModel, onStatus = () => {}) {
  if (detector && recognizer) return;
  onStatus('Loading face models (one-time, ~15 MB)…');
  const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  const [d, r] = await Promise.all([fetchModel('detector.onnx'), fetchModel('recognizer.onnx')]);
  [detector, recognizer] = await Promise.all([
    ort.InferenceSession.create(d, opts),
    ort.InferenceSession.create(r, opts),
  ]);
}

export function modelsReady() {
  return Boolean(detector && recognizer);
}

// --- image helpers ---------------------------------------------------------

/** Decode a Blob to an ImageBitmap, honoring EXIF orientation. */
async function decodeBitmap(blob) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bmp) throw new Error('decode failed');
  return bmp;
}

/** Scale a decoded bitmap into bounded working RGB — the detector's input. */
function bitmapToWorkingImage(bmp) {
  const scale = Math.min(1, MAX_WORKING / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const rgb = new Uint8ClampedArray(w * h * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
  return { data: rgb, width: w, height: h };
}

/** A bounded WebP preview from the same decoded bitmap. Resolves null if WebP isn't supported. */
function bitmapToPreview(bmp, maxEdge, quality) {
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
  return new Promise((resolve) => {
    try {
      // A browser without WebP encoding hands back a PNG instead; treat that as
      // "no preview" rather than shipping the wrong format.
      cv.toBlob((b) => resolve(b && b.type === 'image/webp' ? b : null), 'image/webp', quality);
    } catch {
      resolve(null);
    }
  });
}

/** Decode a Blob to RGB at a bounded working size, honoring EXIF orientation. */
async function toWorkingImage(blob) {
  const bmp = await decodeBitmap(blob);
  const image = bitmapToWorkingImage(bmp);
  bmp.close?.();
  return image;
}

/** Letterbox the working image into the 640x640 detector tensor. */
function toDetectorInput(image) {
  const scale = Math.min(DETECTOR_SIZE / image.width, DETECTOR_SIZE / image.height);
  const cv = document.createElement('canvas');
  cv.width = DETECTOR_SIZE; cv.height = DETECTOR_SIZE;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, DETECTOR_SIZE, DETECTOR_SIZE);
  // draw the raw RGB via a temp canvas
  const tmp = document.createElement('canvas'); tmp.width = image.width; tmp.height = image.height;
  const timg = tmp.getContext('2d').createImageData(image.width, image.height);
  for (let i = 0, j = 0; j < image.data.length; i += 4, j += 3) {
    timg.data[i] = image.data[j]; timg.data[i + 1] = image.data[j + 1]; timg.data[i + 2] = image.data[j + 2]; timg.data[i + 3] = 255;
  }
  tmp.getContext('2d').putImageData(timg, 0, 0);
  ctx.drawImage(tmp, 0, 0, Math.round(image.width * scale), Math.round(image.height * scale));
  const px = ctx.getImageData(0, 0, DETECTOR_SIZE, DETECTOR_SIZE).data;
  const pixels = DETECTOR_SIZE * DETECTOR_SIZE;
  const tensor = new Float32Array(3 * pixels);
  for (let i = 0; i < pixels; i += 1) {
    tensor[i] = (px[i * 4] - 127.5) / 128;
    tensor[pixels + i] = (px[i * 4 + 1] - 127.5) / 128;
    tensor[2 * pixels + i] = (px[i * 4 + 2] - 127.5) / 128;
  }
  return { tensor: new ort.Tensor('float32', tensor, [1, 3, DETECTOR_SIZE, DETECTOR_SIZE]), scale };
}

function decodeDetections(outputs, scale) {
  const tensors = Object.values(outputs);
  const byWidth = (w) => tensors.filter((t) => t.dims[t.dims.length - 1] === w).sort((a, b) => b.dims[0] - a.dims[0]);
  const scores = byWidth(1), boxes = byWidth(4), landmarks = byWidth(10);
  if (scores.length !== 3 || boxes.length !== 3 || landmarks.length !== 3) throw new Error('unexpected detector output');
  const faces = [];
  STRIDES.forEach((stride, index) => {
    const score = scores[index].data, box = boxes[index].data, kps = landmarks[index].data;
    const cells = DETECTOR_SIZE / stride;
    for (let i = 0; i < score.length; i += 1) {
      if (score[i] < DET_THRESHOLD) continue;
      const cell = Math.floor(i / ANCHORS);
      const cx = (cell % cells) * stride, cy = Math.floor(cell / cells) * stride;
      const x1 = (cx - box[i * 4] * stride) / scale, y1 = (cy - box[i * 4 + 1] * stride) / scale;
      const x2 = (cx + box[i * 4 + 2] * stride) / scale, y2 = (cy + box[i * 4 + 3] * stride) / scale;
      const points = [];
      for (let p = 0; p < 5; p += 1) {
        points.push([(cx + kps[i * 10 + p * 2] * stride) / scale, (cy + kps[i * 10 + p * 2 + 1] * stride) / scale]);
      }
      faces.push({ score: score[i], box: [x1, y1, x2, y2], landmarks: points });
    }
  });
  return nms(faces);
}

function nms(faces) {
  const area = ([x1, y1, x2, y2]) => Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const sorted = [...faces].sort((a, b) => b.score - a.score);
  const kept = [];
  for (const face of sorted) {
    const overlaps = kept.some((o) => {
      const x1 = Math.max(face.box[0], o.box[0]), y1 = Math.max(face.box[1], o.box[1]);
      const x2 = Math.min(face.box[2], o.box[2]), y2 = Math.min(face.box[3], o.box[3]);
      const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      const union = area(face.box) + area(o.box) - inter;
      return union > 0 && inter / union > NMS_THRESHOLD;
    });
    if (!overlaps) kept.push(face);
  }
  return kept;
}

function similarityTransform(from, to) {
  const n = from.length;
  const mean = (pts, a) => pts.reduce((s, p) => s + p[a], 0) / n;
  const fx = mean(from, 0), fy = mean(from, 1), tx = mean(to, 0), ty = mean(to, 1);
  let real = 0, imag = 0, energy = 0;
  for (let i = 0; i < n; i += 1) {
    const px = from[i][0] - fx, py = from[i][1] - fy, qx = to[i][0] - tx, qy = to[i][1] - ty;
    real += px * qx + py * qy; imag += px * qy - py * qx; energy += px * px + py * py;
  }
  if (energy === 0) throw new Error('degenerate landmarks');
  const ar = real / energy, ai = imag / energy;
  return { invert(x, y) { const dx = x - tx, dy = y - ty, den = ar * ar + ai * ai; return [(ar * dx + ai * dy) / den + fx, (ar * dy - ai * dx) / den + fy]; } };
}

function sampleBilinear(image, x, y) {
  const { data, width, height } = image;
  const x0 = Math.min(Math.max(Math.floor(x), 0), width - 1), y0 = Math.min(Math.max(Math.floor(y), 0), height - 1);
  const x1 = Math.min(x0 + 1, width - 1), y1 = Math.min(y0 + 1, height - 1);
  const wx = Math.min(Math.max(x - x0, 0), 1), wy = Math.min(Math.max(y - y0, 0), 1);
  const at = (px, py, c) => data[(py * width + px) * 3 + c];
  const ch = (c) => at(x0, y0, c) * (1 - wx) * (1 - wy) + at(x1, y0, c) * wx * (1 - wy) + at(x0, y1, c) * (1 - wx) * wy + at(x1, y1, c) * wx * wy;
  return [ch(0), ch(1), ch(2)];
}

function alignFace(image, landmarks) {
  const t = similarityTransform(landmarks, REF);
  const pixels = ARCFACE_SIZE * ARCFACE_SIZE;
  const tensor = new Float32Array(3 * pixels);
  for (let y = 0; y < ARCFACE_SIZE; y += 1) {
    for (let x = 0; x < ARCFACE_SIZE; x += 1) {
      const [sx, sy] = t.invert(x + 0.5, y + 0.5);
      const [r, g, b] = sampleBilinear(image, sx - 0.5, sy - 0.5);
      const i = y * ARCFACE_SIZE + x;
      tensor[i] = (r - 127.5) / 127.5; tensor[pixels + i] = (g - 127.5) / 127.5; tensor[2 * pixels + i] = (b - 127.5) / 127.5;
    }
  }
  return new ort.Tensor('float32', tensor, [1, 3, ARCFACE_SIZE, ARCFACE_SIZE]);
}

function normalize(v) {
  let sum = 0; for (const x of v) sum += x * x;
  const mag = Math.sqrt(sum) || 1; const out = new Array(v.length);
  for (let i = 0; i < v.length; i += 1) out[i] = v[i] / mag;
  return out;
}

/** Detect + embed every face in a bounded working image. The math here is the
 *  part that must stay byte-for-byte compatible with the server. */
async function embedWorkingImage(image) {
  const { tensor, scale } = toDetectorInput(image);
  const detOut = await detector.run({ [detector.inputNames[0]]: tensor });
  const faces = decodeDetections(detOut, scale).filter((f) => (f.box[2] - f.box[0]) >= MIN_FACE && (f.box[3] - f.box[1]) >= MIN_FACE);

  const results = [];
  for (let i = 0; i < faces.length; i += 1) {
    const input = alignFace(image, faces[i].landmarks);
    const recOut = await recognizer.run({ [recognizer.inputNames[0]]: input });
    const embedding = normalize(Array.from(Object.values(recOut)[0].data));
    results.push({ faceIndex: i, score: faces[i].score, embedding });
  }
  return results;
}

/** Detect + embed every face in one image Blob. Returns [{faceIndex, score, embedding[512]}]. */
export async function detectAndEmbed(blob) {
  const image = await toWorkingImage(blob);
  return embedWorkingImage(image);
}

/**
 * Detect + embed AND produce a gallery preview from a single decode — the photo
 * is large, so decoding it twice would be the slow part of indexing. Returns
 * { faces, preview }, where preview is a bounded WebP Blob (or null if WebP
 * encoding isn't available). The detection path is identical to detectAndEmbed.
 */
export async function detectEmbedAndPreview(blob, { previewMaxEdge = 480, previewQuality = 0.72 } = {}) {
  const bmp = await decodeBitmap(blob);
  const image = bitmapToWorkingImage(bmp);
  let preview = null;
  try {
    preview = await bitmapToPreview(bmp, previewMaxEdge, previewQuality);
  } catch {
    preview = null;
  }
  bmp.close?.();
  const faces = await embedWorkingImage(image);
  return { faces, preview };
}
