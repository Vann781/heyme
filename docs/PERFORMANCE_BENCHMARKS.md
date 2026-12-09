# Performance Benchmarks — Memory Footprint

**Scope:** RAM optimization of the face-recognition indexing pipeline and the
on-the-fly HEIC delivery path, targeting **Render free tier: 512 MB RAM,
limited CPU, ephemeral filesystem**.

This document records the methodology, the configurable knobs and their
defaults, and how to reproduce the numbers. It is the companion to the code
changes made for the audit's §4 (`docs/CURRENT_SYSTEM_AUDIT.md`).

> **The benchmark matrix below is intentionally unfilled.** Real figures must be
> produced by running the harness against real event photos with the ONNX models
> downloaded. Do not paste estimated or remembered numbers into it — the harness
> prints measured values; copy those.

---

## 1. Background

The audit measured a peak of **~685 MB RSS while indexing a 12 MP photo** — an
instant OOM on a 512 MB host. The root causes (with locations) were:

1. `downloadFileToBuffer()` concatenated the whole file into one Buffer, no size
   guard. (`services/googleDrive.js`)
2. `PREFETCH = 2` kept up to three full photo buffers resident at once.
   (`services/indexing.js`)
3. `heic-convert` (libheif/WASM) holds the full decoded bitmap — the largest
   single transient. Used by indexing and by the photo-delivery path.
   (`utils/imageConverter.js`, `routes/photos.js`)
4. `sharp().rotate().resize(1600 inside)` decoded the image at full resolution
   before downscaling; no decompression-bomb guard. (`services/faceRecognition.js`)
5. The ONNX ArcFace r50 session is ~400 MB resident — a fixed floor, left as a
   reused singleton.

A face **cannot** be detected on arbitrary byte chunks — detection needs the
whole frame — so the levers are about *not holding more than one frame at a
time*, *refusing pathological inputs early*, and *decoding small*.

---

## 2. What changed

| Change | File | Effect |
|---|---|---|
| Download aborts past a byte ceiling | `services/googleDrive.js` | One oversized file can no longer exhaust the heap |
| Large files stream to a temp file; sharp decodes from the path | `services/indexing.js`, `services/googleDrive.js` | Compressed bytes never sit in the JS heap for big files |
| Prefetch depth configurable, default 1 (was fixed 2) | `services/indexing.js` | At most one photo resident instead of three |
| Temp file deleted in a `finally`; buffer reference nulled | `services/indexing.js` | No leak per photo |
| Startup sweep of the temp dir | `services/googleDrive.js`, `server.js` | Abandoned temp files from an interrupted run are cleared |
| Header inspected + `limitInputPixels` before decode; downscale on load | `services/faceRecognition.js` | Decompression-bomb guard; 12 MP source shrunk during decode |
| ONNX input/output tensors disposed after their data is read | `services/faceRecognition.js` | Large ORT buffers freed promptly (no-op if the build lacks `dispose`) |
| Inference threads lowered + configurable | `config.js`, `services/faceRecognition.js` | Fits Render's limited CPU |
| HEIC delivery path capped by input size | `routes/photos.js` | An oversized HEIC is refused (413), not risked, and never retained |

Per-file failures (corrupt / unsupported / oversized) are still tolerated: the
indexing loop counts them and moves on, exactly as before.

---

## 3. Configurable knobs and defaults

All live in `backend/src/config.js`, all env-overridable, all with
memory-conservative defaults.

| Env var | Config path | Default | Meaning |
|---|---|---|---|
| `INDEXING_CONCURRENCY` | `indexing.concurrency` | `1` | Photos processed at once. The in-process indexer is sequential by design. |
| `INDEXING_PREFETCH` | `indexing.prefetch` | `1` | Downloads kept in flight. `1` serializes download + processing (one photo resident). Clamped to ≥ 1. |
| `INDEXING_STREAM_TO_TEMP_BYTES` | `indexing.streamToTempThresholdBytes` | `8 MB` | Above this, a download streams to a temp file instead of buffering. |
| `INDEXING_MAX_FILE_BYTES` | `indexing.maxFileBytes` | `40 MB` | Hard per-file ceiling. Larger files are skipped with a clear error. |
| `IMAGE_MAX_WORKING_SIZE` | `image.maxWorkingSize` | `1600` | Longest edge a photo is worked at before detection. |
| `IMAGE_MAX_PIXELS` | `image.maxPixels` | `60,000,000` | Decoded-pixel ceiling (decompression-bomb guard). Larger images are skipped before decode. |
| `MAX_HEIC_BYTES` | `image.maxHeicBytes` | `24 MB` | Largest HEIC the delivery path will convert on the web service. |
| `FACE_THREADS` | `faceThreads` | `min(2, cpus-1)` | CPU threads per ONNX inference. Was `min(8, cpus-1)`. |
| `FACE_MODEL` | `faceModel` | `large` | `large` (SCRFD-10g + ArcFace r50, ~400 MB) or `small` (SCRFD-500m + MobileFaceNet, ~a tenth the size — fits 512 MB with headroom). |

**Render free-tier suggestion:** on 512 MB, `FACE_MODEL=small` gives the most
headroom; the `large` model's ~400 MB session leaves little room and should be
validated with the harness before relying on it. Heavy indexing is intended to
move to the organizer's own machine, where `large` and a higher `FACE_THREADS`
/ `INDEXING_PREFETCH` are appropriate.

---

## 4. The harness

`backend/scripts/benchmark-indexing.js`, wired as an npm script.

It runs the **real** `FaceRecognitionService` pipeline over a directory of local
images — no Google Drive, no database. It reports:

- **peak `process.memoryUsage().rss`** (polled every 50 ms, so mid-decode spikes
  are caught), plus RSS at baseline and after model load;
- **throughput** (photos/second) and **average / median / max per-photo time**;
- **failure rate** (corrupt / undecodable / oversized files are skipped and
  counted);
- face count and HEIC count.

To mirror the optimized indexing path, files above the stream-to-temp threshold
are handed to the pipeline as a path (sharp decodes straight from disk, as it
does for a streamed temp file); smaller files are read into a buffer first, as a
Drive download would produce.

Every number it prints is measured at runtime. It fabricates nothing.

### Running it

```bash
# From the repo root
npm run benchmark -- /path/to/sample-photos
npm run benchmark -- /path/to/sample-photos --limit 100
npm run benchmark -- /path/to/sample-photos --json results-large.json

# Or from backend/
npm run benchmark -- /path/to/sample-photos

# Try the small model for a 512 MB host
FACE_MODEL=small npm run benchmark -- /path/to/sample-photos
```

Prerequisites: `npm install` in `backend/`, and `npm run models:download` so the
ONNX weights exist in `backend/models/`.

---

## 5. Benchmark matrix — TO BE FILLED BY RUNNING THE HARNESS

Run the harness against each dataset below, on the target environment (Render
free tier for the delivery/web service; the organizer's machine for the indexer
profile), and paste the harness's printed values. **Leave a cell blank until it
has a measured value — do not estimate.**

Record for each run: `FACE_MODEL`, `FACE_THREADS`, `INDEXING_PREFETCH`, host RAM.

| Dataset | Model | Images | Peak RSS (MB) | Throughput (photos/s) | Avg/photo (ms) | Failure rate | Notes |
|---|---|---|---|---|---|---|---|
| 100 photos (typical event) | large | 100 | | | | | |
| 100 photos | small | 100 | | | | | |
| 500 photos | small | 500 | | | | | |
| 1000 photos | small | 1000 | | | | | |
| High-res (≥ 24 MP each) | large | | | | | | confirms downscale-on-load caps RSS |
| Corrupted / truncated files | — | | | | | | expect skipped + counted, no crash |
| HEIC (iPhone) | — | | | | | | exercises libheif path + `MAX_HEIC_BYTES` guard |
| Interrupted run | — | | — | — | — | — | kill mid-run; restart; confirm temp dir swept and event re-indexable |

### Baseline vs. optimized

To show the improvement, check out the pre-change commit, run the same dataset,
and record the peak RSS beside the optimized figure. (The audit's pre-change
reference point is ~685 MB indexing a 12 MP photo.)

| Dataset | Peak RSS before (MB) | Peak RSS after (MB) |
|---|---|---|
| | | |

---

## 6. Status in this repository

The code changes and the harness are in place and the backend test suite passes
(`npm test`, 76/76). The harness has been **smoke-tested** end to end — it loads
the real ONNX models, runs detection, skips a deliberately corrupt file, and
reports a tracked peak RSS — but only against **synthetic, faceless** images, so
those numbers are **not** representative of real indexing (no ArcFace embedding
runs when there are no faces) and are deliberately **not** recorded in the matrix
above.

Representative figures require real event photos (including HEIC and high-res)
on the target host. Until the harness is run that way, the matrix stays empty on
purpose.
