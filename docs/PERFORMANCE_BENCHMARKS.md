# Performance Benchmarks

This document has two parts:

- **Part A — Search latency & time-to-first-thumbnail** (perf pass dated
  **2026-12-10**): the participant search path, its instrumentation, the
  architectural before/after, and what remains to be measured on the target.
- **Part B — Indexing memory footprint** (earlier pass): RAM optimization of the
  face-recognition indexing pipeline on Render's 512 MB free tier. Still valid;
  unchanged by this pass.

---
---

# Part A — Search latency & time-to-first-thumbnail

**Pass date:** 2026-12-10.
**Scope:** the public participant flow — open an event link, take three selfies,
tap "Find my photos", see matching photos. Targets Render free tier
(0.1 CPU / 512 MB, ~1-min cold start) + Supabase free (pgvector) + Google Drive
originals.

> **Read this first — what was and was NOT measured in this pass.** The only
> numbers measured here are the **synthetic, local matching-stage** timings in
> §A3 (produced by `backend/scripts/benchmark-search.js` on a dev machine). Warm
> p50/p95 **end-to-end on a real phone over a real network**, and the **live
> Supabase RPC / Storage** timings, were **not** measured — there was no access
> to the deployed Render/Supabase or a device. Everywhere a number is not
> present, the text says "not measured locally — measure on target" rather than
> inventing one. The handoff in §A5 lists exactly what the maintainer must
> capture.

---

## A1. Metrics defined

Two user-perceived metrics. Both end at a **real photo actually painted** —
pixels on glass — not at a spinner, a skeleton, a placeholder tile, or a
successful JSON/`200` response.

- **Primary — tap → first visible thumbnail.** From the participant tapping
  **"Find my photos"** to the first gallery thumbnail image having loaded and
  rendered (its `onLoad` has fired).
- **Secondary — event-link open → first visible thumbnail.** From the event link
  opening (landing page mount) to that same first painted thumbnail, so the
  selfie-capture + validation time is included in the whole-journey view.

**Explicitly does not count as "done":** a `200` from the search POST, the JSON
body arriving, the results route mounting, a spinner/progress bar, or a
grey/blurhash placeholder. Those are all *before* the metric's end. The clock
stops only when a genuine photo is visible.

---

## A2. Instrumentation

Two privacy-safe `[perf]` log lines were added — one on each side — so the
metrics above can be read from real searches without any bespoke tooling.

### Backend — one line per search

Emitted by `POST /api/e/:token/search` (`backend/src/routes/participant.js`):

```
[perf] search event=<uuid> validate=<ms> match=<ms> session=<ms> total=<ms> matched=<n>
```

- `validate` — selfie validation + embedding (ONNX) of the three uploaded selfies.
- `match` — the matching stage (`MatchingService.findMatches`): the in-DB RPC
  (`heyme_match_event_faces`) on the live path, or the JS fallback offline.
- `session` — the atomic session + ranked-results write (`heyme_create_search_session`).
- `total` — wall time across the whole handler.
- `matched` — number of photos returned.

**Enable / silence:** on **by default**; set `PERF_LOG=false` to silence
(`config.perf.log`, `backend/src/config.js`). Read these lines from the **Render
service logs**.

**Privacy:** the event id is an internal UUID and is safe to log. **No** selfies,
**no** embeddings, **no** session/share tokens, **no** Drive/photo URLs, and no
credentials are ever logged.

### Frontend — one line when the first thumbnail paints

Emitted once by `logFirstThumbnail()` (`frontend/src/lib/perf.js`) when the first
gallery thumbnail's `onLoad` fires:

```
[perf] tap->firstThumbnail=<ms>ms open->firstThumbnail=<ms>ms
```

The two start timestamps (`searchTapAt`, `eventOpenAt`) are carried through
router state from the event-link page to the results page, so no shared module
state is needed. `tap->` is the **primary** metric; `open->` the **secondary**.

**Enable:** set `VITE_PERF=true` at build/dev time → the line goes to
`console.info` (visible in the device browser console). When unset it still
fires, but on `console.debug`, so it never clutters a real user's console.

**Privacy:** only elapsed millisecond durations are logged — never tokens, URLs,
selfies or embeddings.

---

## A3. How to benchmark

### A3.1 Synthetic matching-stage benchmark (measured here)

`backend/scripts/benchmark-search.js` is a self-contained, no-PII, no-network
benchmark of the **matching stage only**. It builds a synthetic event of random
L2-normalized 512-d embeddings (the shape ArcFace produces) spread across
`faces/2` photos, plants a handful of near-matches to one selfie, then times
`MatchingService.findMatches` over `K` iterations per event size — using an
injected fake repo (`getEvent` / `loadEventEmbeddings` / `countPhotos`), exactly
like `backend/tests/matching.test.js`, so it needs no database.

**It times the matching stage only.** Not selfie embedding, not the session
write, not Drive/Storage, not the network, not a phone, not a cold start. It is
**not** an end-to-end or warm-prod number.

Run it from `backend/`:

```bash
node scripts/benchmark-search.js
node scripts/benchmark-search.js --sizes 500,2000,5000 --iterations 50
node scripts/benchmark-search.js --event <uuid>     # also time the live RPC (see below)
```

Flags: `--sizes` (comma-separated face counts, default `500,2000,5000`),
`--iterations` (per-size samples, default `50`), `--event` (a real event UUID to
also time the live RPC against).

**Measured, 2026-12-10** (dev machine; `node scripts/benchmark-search.js`,
threshold 0.4, 50 iterations, 512-d vectors). **SYNTHETIC / local — JS matching
path (the pre-RPC in-Node fallback):**

| Faces | Photos | Matched | p50 (ms) | p95 (ms) | min (ms) | max (ms) |
|---|---|---|---|---|---|---|
| 500 | 250 | 5 | 0.7 | 0.9 | 0.6 | 1.1 |
| 2,000 | 1,000 | 5 | 3.3 | 4.0 | 2.9 | 4.2 |
| 5,000 | 2,500 | 5 | 8.5 | 10.8 | 7.7 | 11.2 |

Reading these: even the **JS fallback** scores a full 5,000-face event (the
per-event quota ceiling, see `FREE_TIER_LIMITS.md`) in **~9 ms p50** on a dev CPU
— pure vector math is cheap. The in-DB RPC exists to avoid *streaming every
512-d embedding into the Node heap* on a 0.1-CPU / 512 MB host, not because the
arithmetic is slow; its win is in memory and transfer, not raw compute, and its
**live** latency (network + pgvector) is **not measured here** — see §A3.2.

> These are dev-machine numbers. The free Render instance has ~0.1 CPU, so
> absolute times there will be larger; treat the table as a *shape* (roughly
> linear in face count), not as the production figure.

### A3.2 Live RPC timing (optional, not measured in this pass)

If Supabase env is configured (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` in
`backend/.env`) **and** a real `--event <uuid>` is passed, the script also times
`repo.matchEventFaces` against that event and prints a line labelled
**"RPC (live)"** (random selfie vectors — it measures DB + round-trip latency,
not match quality). Without both, it prints a one-line skip note and does
nothing else. This path was **not** exercised in this pass (no deployed DB
access). Note the printed RPC time includes the network round-trip to Supabase,
so it is an upper bound on in-DB execution time, not the in-DB figure itself.

### A3.3 Reading the per-request `[perf]` timings from real searches

- **Backend:** tail the Render logs and read the `[perf] search …` line per
  search. `match` isolates the matching stage on the live RPC path; `total`
  minus (`validate`+`match`+`session`) is the handler overhead.
- **Frontend:** build/run with `VITE_PERF=true`, open the device browser console,
  run a real search, and read `tap->firstThumbnail` (primary) and
  `open->firstThumbnail` (secondary).

Pair them: the backend `total` is a lower bound inside the frontend `tap->`
number (the rest is upload, network, JSON, and the thumbnail fetch+paint).

---

## A4. Architectural before / after (per stage)

Numbers appear **only** for the stage actually measured (matching, §A3.1).
Everywhere else: *not measured locally — measure on target* (§A5).

### §2 Matching — JS heap-scan → in-DB pgvector RPC

- **Before:** page **every** 512-d embedding for the event into the Node heap and
  score each in JavaScript. On a 0.1-CPU / 512 MB host, loading thousands of
  2 KB vectors is the costly part — memory and transfer, not the dot products.
- **After:** a single Supabase RPC `heyme_match_event_faces(event_id, selfie1,
  selfie2, selfie3, threshold)` does exact pgvector cosine scoring **in the
  database** and returns photos already ranked by **agreement desc,
  best_similarity desc, photo_id asc** (a stable, deterministic order). Exact
  scan, no ANN index — events are scoped and capped (≤ 5,000 faces/event), so an
  exact scan is both correct and fast enough. The JS path is retained as a
  behaviour-identical offline fallback (and is what §A3.1 benchmarks).
- **Measured (synthetic, local):** JS path ~0.7 ms (500 faces) → ~8.5 ms p50
  (5,000 faces), §A3.1. **Live in-DB RPC latency: not measured locally — measure
  on target.**

### §3 Results delivery — two fetches → one paint

- **Before:** the search POST returned match ids only; the results page then made
  a **second** request for event metadata + the gallery before it could paint.
- **After:** the search POST returns the **full gallery payload** (event, token,
  expiry, ranked photos), so the results page paints **without** a second
  metadata round-trip. The results `GET` is kept for refresh / direct links. The
  session row and its ranked results are written in **one atomic RPC
  transaction** (`heyme_create_search_session`), so there is never a usable
  partial session.
- **Effect:** one fewer round-trip on the critical path before first paint.
  **Magnitude: not measured locally — measure on target** (read `tap->` before vs
  after).

### §4 Thumbnails — full Drive original → stored WebP preview

- **Before:** gallery thumbnails streamed the **full Drive original** per tile
  through the 0.1-CPU backend.
- **After:** private per-photo **WebP previews** (480px long edge, quality 72) are
  generated **in the organizer's browser during indexing** (reusing the single
  decode) and stored in a **private Supabase Storage bucket**. The gallery uses
  these previews (first tile prioritized, the rest lazy-loaded); the full-screen
  viewer and downloads still use Drive originals. Old events with no stored
  preview get an **on-demand server-side WebP** fallback.
- **Effect:** the first painted thumbnail is a small WebP from Storage, not a
  full original off the hot path — directly targeting the §A1 metrics.
  **Byte sizes / fetch+paint time: not measured locally — measure on target.**

### §5 Selfie upload + request shape

- **Before:** selfies uploaded at full capture resolution; an expired-session
  delete ran inside the search request.
- **After:** selfies are **downscaled client-side to 640px / JPEG 0.82** before
  upload (smaller bodies, faster uploads on mobile data); independent backend
  reads (kill-switch + event lookup) run **concurrently**; the in-request
  expired-session delete was **removed** — the scheduled retention sweeper owns
  it, while expiry is still checked on **every** read, so nothing stale is served.
- **Effect:** smaller upload payload and less work on the request path.
  **Upload-size / latency delta: not measured locally — measure on target.**

### §1 Instrumentation

Added the backend and frontend `[perf]` lines described in §A2 — the means of
measuring everything above on the target.

---

## A5. Honest limitations & HANDOFF

### What this pass did NOT measure

- **Warm end-to-end p50/p95 on a real phone over a real network** — the primary
  and secondary §A1 metrics. Not measured: no device + deployed stack available.
- **Live Supabase RPC latency** (`heyme_match_event_faces`) and **Storage preview
  fetch** latency. Not measured: no deployed DB/Storage access.
- **Cold-start impact** (Render spins down after ~15 min idle; ~1-min first-request
  delay). Not measured.
- Everything in §A4 except the synthetic matching stage (§A3.1).

### What the maintainer must capture (and how)

1. **Backend per-stage timings** — tail the **Render service logs** and collect
   `[perf] search …` lines across real searches. Record `validate` / `match` /
   `session` / `total` / `matched`. (On by default; `PERF_LOG=false` silences.)
2. **Frontend time-to-first-thumbnail** — build/run the frontend with
   **`VITE_PERF=true`**, open the **device browser console**, run real searches,
   and collect `[perf] tap->firstThumbnail` (primary) and `open->firstThumbnail`
   (secondary).
3. **Live RPC** — run `node scripts/benchmark-search.js --event <uuid>` from
   `backend/` with Supabase env set, to get the RPC (live) latency line (upper
   bound: includes the round-trip).
4. **For every recorded figure, note the conditions:** sample size (how many
   searches), event size (photos / face records), network (wifi vs cellular),
   device, and **local vs deployed** (dev machine vs Render/Supabase + a phone).
   Warm vs cold (first request after idle) should be flagged separately.

### Sample-size caveat

Report a **p95 only when the sample supports it** (rule of thumb: ≥ ~20 samples;
more for a stable tail). With a handful of searches, report the **median and the
raw values** and say so — do not present a p95 computed from too few points as if
it were stable.

---
---

# Part B — Indexing memory footprint

**Scope:** RAM optimization of the face-recognition indexing pipeline and the
on-the-fly HEIC delivery path, targeting **Render free tier: 512 MB RAM,
limited CPU, ephemeral filesystem**.

This part records the methodology, the configurable knobs and their defaults,
and how to reproduce the numbers. It is the companion to the code changes made
for the audit's §4 (`docs/CURRENT_SYSTEM_AUDIT.md`). It is unchanged by the
2026-12-10 search pass above.

> **The benchmark matrix below is intentionally unfilled.** Real figures must be
> produced by running the harness against real event photos with the ONNX models
> downloaded. Do not paste estimated or remembered numbers into it — the harness
> prints measured values; copy those.

---

## B1. Background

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

## B2. What changed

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

## B3. Configurable knobs and defaults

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

## B4. The harness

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

## B5. Benchmark matrix — TO BE FILLED BY RUNNING THE HARNESS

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

## B6. Status in this repository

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
