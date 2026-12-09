# Current System Audit

**Product:** Event-based personal photo retrieval (facial recognition), currently single-tenant.
**Target:** Privacy-first, zero-budget, multi-tenant platform — *A product by ITADAKI 17*.
**Audit date:** 2026-12-09
**Auditor:** Engineering (pre-implementation, Phase 1).

This document records the existing system exactly as it is today, what can be reused, and what blocks the target architecture. It is the factual baseline for every later phase. Nothing here is aspirational — it describes code that exists in the repo now.

---

## 1. Existing architecture

A single Node.js (Express 5) backend with a React 19 / Vite / Tailwind v4 frontend. One SQLite database (`better-sqlite3`). Face recognition runs **in-process on the backend** via `onnxruntime-node` (CPU). Google Drive is the photo source of truth; photos are never copied into the app's own storage.

```
Participant browser ─ React SPA
        │ (same-origin, httpOnly Lax cookie)
        ▼
Express backend ── routes/{auth,events,photos,admin,health}
        │                 │
        │                 ├── services/googleDrive  (Drive read-only, service account)
        │                 ├── services/faceRecognition (SCRFD + ArcFace, ONNX, in-process)
        │                 ├── services/indexing + indexQueue (background, 1 job at a time)
        │                 └── services/matching (event-scoped cosine search)
        ▼
SQLite: users, events, photos, face_embeddings, search_sessions, search_session_photos
```

**Two distinct Google identities, already separated correctly:**
- A **service account** (`drive.readonly`) reads the organizer's Drive. (`googleDrive.js`)
- **OAuth** (`openid email profile`) identifies participants. The client secret never leaves the backend. (`routes/auth.js`)

**Authorization today** is one flat allowlist: `ADMIN_EMAILS`. Any email on it is an organizer with access to *all* events; everyone else is a participant who can see *all* ready events. There is no concept of an organization, event ownership, or per-event membership. (`middleware/auth.js`, `config.js:67`)

---

## 2. Reusable modules

The core computer-vision and photo-delivery logic is solid and should be **kept**. The data model and authorization layer must be **replaced** for multi-tenancy. Nothing needs a full rewrite.

| Module | Verdict | Notes |
|---|---|---|
| `services/faceRecognition.js` | **Keep** | SCRFD detect + ArcFace embed, letterboxing, NMS, 5-point alignment, L2-normalized 512-d vectors. Clean, model-swappable. Only the model *weights* are a licensing problem (§7), not this code. |
| `services/matching.js` | **Keep** | Event-scoped cosine search, ranks by selfie "agreement" then score. Already never crosses events. Scores correctly stay server-side. |
| `services/googleDrive.js` | **Keep + extend** | Retry/backoff, pagination, nested traversal, Drive-ID validation, stream + buffer download. Needs: per-event folder registration, **folder-control proof** (not just "service account can read it"), incremental sync. |
| `services/indexing.js` | **Keep + harden** | Correct pipeline (download → decode → detect → embed → store, discard image). Needs RAM work (§4) and resumable checkpoints. |
| `services/indexQueue.js` | **Adapt** | In-memory single-job queue. Fine for one box; must become a DB-backed job table (`index_jobs`) with leases for the organizer-local indexer model. |
| `utils/imageConverter.js` | **Keep** | HEIC→JPEG in WASM, MIME/ext detection, `isProcessableImage`. Memory-heavy (§4) but correct. |
| `utils/selfieValidation.js` | **Keep** | Exactly-one-face rule, safe participant-facing messages. Reusable as-is. |
| `routes/photos.js` | **Keep (reference-quality)** | Per-photo authorization is already IDOR-safe: token → user → session → "did *this* search return *this* photo". Streams Drive→backend, no Drive URL leaks. This is the pattern §24/§25 ask for; it already exists. |
| `middleware/upload.js` | **Keep** | In-memory selfies, 15 MB cap, MIME allowlist, never written to disk. |
| `middleware/rateLimit.js` | **Keep** | Per-user search limiting already present on the search route. |
| Frontend `CameraCapture.jsx` | **Keep** | Live-only capture (no file picker — the anti-abuse control), full-screen dark UI, all camera error states, stops tracks on unmount, square center crop. Matches §21 Screen 5 almost exactly. |
| Frontend `SelfieSlot` / `EventPage` / `ResultsPage` / `Screen` | **Keep + restyle** | The flow already matches the ITADAKI UI references. Restyle to the design system (§30) and the new brand, don't rebuild. |
| `middleware/auth.js` (`ADMIN_EMAILS`) | **Replace** | Single-tenant allowlist. Becomes role/membership checks against `organization_members` / `event_members`. |
| `db/schema.sql` + `db/queries.js` | **Replace** | SQLite single-tenant schema → multi-tenant Postgres with RLS (§12), **if** the Supabase direction is approved (see decision note). |

---

## 3. Data flow, as built today

**Indexing (organizer):** `POST /api/admin/events/:id/index` → `indexQueue.start()` returns `202` immediately → background `indexing.indexEvent()` lists Drive images, clears old rows, then per photo downloads to a Buffer, converts HEIC if needed, detects+embeds faces, writes `(photo, embeddings)` in one transaction, discards the bytes. Progress polled from an in-memory map.

**Search (participant):** `POST /api/events/:id/search` (rate-limited, 3 selfies in memory) → validate one face each → 3 embeddings → `matching.findMatches()` compares only this event's faces → creates a `search_session` with a random token + the exact matched photo IDs, TTL 120 min → returns photo IDs only.

**Delivery:** `GET /api/searches/:token/photos/:photoId` → re-authorize against the session's photo list → stream Drive→backend→browser (HEIC converted on the fly). `private, max-age=300`.

---

## 4. Performance bottlenecks (RAM) — the user's stated pain point

Measured peaks in the README: 351 MB models, 498 MB search, **685 MB indexing a 12 MP photo**. A 512 MB host OOMs; 1 GB is the floor. Root causes, with locations:

1. **Whole-file buffering.** `googleDrive.downloadFileToBuffer()` (`googleDrive.js:238`) concatenates the entire photo into one `Buffer` in memory. No size guard before buffering.
2. **Prefetch multiplies it.** `PREFETCH = 2` (`indexing.js:19`) keeps **up to 3 full photo buffers resident at once** (current + 2 prefetched downloads).
3. **HEIC conversion spikes.** `heic-convert` (libheif in WASM, `imageConverter.js:42`) holds the full decoded bitmap in WASM memory — the single largest transient.
4. **Full-resolution decode before downscale.** `sharp(...).rotate().resize(1600 inside)` (`faceRecognition.js:138`) decodes the full image before capping to the 1600 px working size; a 12 MP source is fully materialized first. No `limitInputPixels` / decompression-bomb guard.
5. **ONNX fixed cost.** ArcFace r50 session ≈ 400 MB resident; unavoidable floor while `large` is loaded.

**Important correction for the design:** an image **cannot** be face-detected on arbitrary byte "chunks" — detection needs the whole frame. The brief (§15) agrees. The real levers are: concurrency = 1, drop aggressive prefetch, stream-to-temp with size validation, inspect dimensions and enforce a decoded-pixel cap before full decode, downscale early, release buffers, clean temp files in `finally`, sweep stale temp on startup. All in-repo, reversible, and **stack-independent** — worth doing regardless of the infra decision below.

---

## 5. Security posture vs. the multi-tenant target

**Already good** (keep): per-photo object-level authorization (no IDOR), event-scoped matching (no cross-event compare), server-side scores, OAuth `state` CSRF check (`auth.js:78`), Drive-ID regex keeps user input out of Drive queries (`googleDrive.js:13`), selfies never persisted, httpOnly Lax cookie.

**Gaps for a public, multi-tenant deployment:**
- **Authorization is single-tenant.** `ADMIN_EMAILS` = global organizer power. No org/event ownership, so cross-tenant isolation (§11, §12) does not exist yet and cannot be tested.
- **No per-request CSRF token** beyond SameSite=Lax (state-changing routes rely on the cookie policy; acceptable same-origin, revisit under the new auth model).
- **No Turnstile / bot protection** on login, search, or access-request endpoints.
- **No CSP / security headers / restrictive CORS hardening** beyond the current CORS origin.
- **No quota enforcement** (§27) — nothing bounds events, photos, face records, or search attempts per org/user.
- **Identity assurance is weak** (§22): three live selfies + Google login prove *presence of a face + an account*, not that the face belongs to the account holder. No liveness / presentation-attack resistance. This is a genuine, product-level open problem, not a bug.
- **SSRF surface is low but present:** Drive file IDs are validated; folder registration in the new flow must keep user-supplied links from reaching arbitrary internal hosts.

A full threat model belongs in `docs/THREAT_MODEL.md` (Phase 9).

---

## 6. Data-retention problems

- **No `expires_at` on most entities.** Only `search_sessions` has a TTL. Events, photos, and `face_embeddings` live forever until manually cleared. The target (§8) needs `created_at` + `expires_at` + ownership on every temporary entity, plus automated cleanup.
- **No automated cleanup job.** `deleteExpiredSearchSessions` runs opportunistically inside the search route only; nothing sweeps on a schedule.
- **Event face indexes never expire.** They are persistent biometric records today. The target requires event-lifetime retention + deletion on expiry/deletion/privacy request.
- **No consent records, no deletion-request mechanism, no privacy-request path.**
- **`face_embeddings` has no event_id denormalized** — fine now (joined via photo), but event-scoped bulk deletion and RLS get simpler with it.

---

## 7. Model licensing — a hard blocker for public biometric search

The models are the InsightFace **buffalo_l** pack (SCRFD-10g detector + ArcFace r50 recognizer), pulled from the Immich Hugging Face mirror (`faceRecognition.js:31-60`).

**The InsightFace pretrained model weights are published for *non-commercial / research* use only.** Source-code licenses (MIT, etc.) do **not** grant rights to the weights. Running these weights in a **public, multi-tenant platform** is very likely outside their permitted use, regardless of whether the platform charges money.

Consequences:
- Treat public redistribution/deployment of these specific weights as **not approved** until rights are confirmed in writing.
- Keep the model behind the existing swappable interface (already true — good).
- For the **organizer-local indexer** (§14), the organizer runs inference on their own machine on their own photos, which is a materially different (and more defensible) posture than the platform serving inference — but the *weights' license still governs*. This needs a real answer, not an assumption.
- A permissively-licensed replacement model (with its own accuracy + privacy re-evaluation and threshold re-calibration) may be required before any public launch.

This is recorded in full in `docs/MODEL_LICENSES.md` (to be written) and is a **release gate**, not a code task.

---

## 8. Deployment blockers / migration requirements

- **Native modules vs. edge runtime.** `onnxruntime-node`, `sharp`, and `better-sqlite3` are native Node addons. They **cannot run on Cloudflare Workers.** Heavy indexing and on-the-fly HEIC conversion/photo streaming therefore **cannot** move to Workers as-is. The brief acknowledges this (§5). This is the central architectural fork (see decision note).
- **SQLite → Postgres** is a contained swap by design (all SQL is in `db/queries.js`), but RLS, pgvector, UUIDs, and multi-tenancy make it a real schema redesign, not a mechanical port.
- **Persistent disk required** for the SQLite DB and the ONNX models today; the model files are ~190 MB and are downloaded, not committed.
- **External accounts not yet provisioned / not in my control:** Supabase project, Cloudflare Pages+Workers, Turnstile, the Drive service account for the *platform*, and OAuth client for the production domain. All require the owner's action and credentials.
- **Secrets:** `SESSION_SECRET` must be set in prod (defaults to empty → logins reset on restart). No secrets are committed (good).

---

## 9. Summary: what to reuse vs. rebuild

- **Reuse the engine:** face recognition, matching, Drive access, photo-delivery authorization, camera capture, selfie validation, the participant flow screens. This is ~70% of the hard work and it already exists and works.
- **Rebuild the perimeter:** data model (multi-tenant + retention + RLS), authorization (orgs/roles/memberships), quotas, cleanup jobs, consent/privacy, organizer event wizard, super-admin, security hardening.
- **Fix in place (stack-independent, do first):** RAM optimization and retention `expires_at`/cleanup — both are pure wins under *any* final architecture.
- **Resolve before public biometric launch (not code):** model weight licensing (§7) and identity assurance (§5/§22). The brief itself says keep unrestricted automated biometric search **disabled** until these are satisfied.
