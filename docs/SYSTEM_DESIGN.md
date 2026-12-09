# System Design

The single source of architectural truth for the ITADAKI 17 event-photo
retrieval platform. Keep this in step with the code; other docs defer to it.

---

## 1. Final architecture (owner-approved)

```
                        itadaki17.tech (shared registrable domain)
                        │
  ┌─────────────────────────────────────┐       ┌──────────────────────────────┐
  │ photos.itadaki17.tech                │       │ photos-api.itadaki17.tech     │
  │ React + Vite  (Render Static Site)   │──────▶│ Node + Express (Render Web    │
  │ - participant + organizer SPA        │ HTTPS │ Service, native Node runtime) │
  │ - live camera capture                │ CORS  │ - auth, events, search,       │
  │ - transient in-memory gallery        │ creds │   photo streaming             │
  └─────────────────────────────────────┘       │ - face recognition (ONNX)*    │
                        ▲                         │ - matching (event-scoped)     │
       httpOnly cookie  │  Domain=.itadaki17.tech └──────────────┬───────────────┘
       Secure, SameSite=Lax                                      │ service-role
                                                                 ▼
                                               ┌──────────────────────────────┐
                                               │ Supabase                      │
                                               │ - Postgres (multi-tenant,RLS) │
                                               │ - Auth (Google OAuth)         │
                                               │ - pgvector (512-d)            │
                                               │ - pg_cron (retention sweep)   │
                                               └──────────────────────────────┘

  Organizer's own computer                      Google Drive (organizer-owned)
  ┌──────────────────────────┐  reads photos   ┌──────────────────────────────┐
  │ Local Indexing Utility   │────────────────▶│ Event folder (shared Viewer   │
  │ (reuses the Node CV code)│                 │ with platform service account)│
  │ - detect + embed faces   │  submits index  └──────────────────────────────┘
  │ - resumable jobs         │─────────────────▶ Supabase (via scoped job creds)
  └──────────────────────────┘
```

\* **Render free tier is 512 MB RAM.** The `large` model set (~400 MB resident)
plus request overhead is tight-to-infeasible there. Heavy **indexing** is moved
off Render to the organizer's machine. The backend still does **on-the-fly HEIC
conversion** during photo delivery, which must be memory-bounded (see the RAM
workstream). If secure participant-side inference cannot fit the budget, keep
automated biometric search on a controlled pilot + organizer-assisted fallback
(§22 of the brief) rather than weakening verification.

**Why not Cloudflare Workers:** `onnxruntime-node`, `sharp`, and
`better-sqlite3`/`pg` native paths don't run on the Workers runtime. Recognition
and streaming need a real Node process — hence Render Web Service. No Docker.

---

## 2. Trust & credential boundaries

| Credential | Lives where | Scope |
|---|---|---|
| Supabase **service-role** key | Render backend env only | Full DB; bypasses RLS. Never shipped to browser or indexer. |
| Supabase **anon** key | Frontend | Auth flows only; RLS applies. |
| Google **OAuth** client secret | Render backend env only | Participant identity. |
| Drive **service-account** key | Render backend env only | `drive.readonly`. Never to browser/indexer. |
| **Scoped job credentials** | Issued per indexing job to the local utility | Narrow, short-lived; submit index for one authorized event only. |

The local indexer is **untrusted input**: submissions are validated server-side
against the authorized event inventory before entering `face_index`.

---

## 3. Core flows (sequence)

### 3.1 Organizer: create → connect → index → publish
```
Organizer ─▶ API: create event (org auto-created/reused)         [events: draft]
Organizer ─▶ Drive: share folder with service account (Viewer)
Organizer ─▶ API: paste folder link → verify CONTROL (not just read)
          ◀─ drive_sources.control_verified = true        [events: source_connected]
API ─▶ Drive: list images (nested, MIME-filtered, paginated, dedup)
API ─▶ create index_job (PENDING) + index_job_items (per photo)
Local Utility ─▶ API: claim job (lease + heartbeat)              [events: indexing]
  loop per photo: download → (HEIC→JPEG) → detect → embed → submit record
  server validates record ∈ authorized inventory → face_index
Local Utility ─▶ API: job COMPLETED                              [events: ready]
Organizer ─▶ API: publish (gates: source, privacy, access, consent) [published]
          ◀─ event link + QR; available_until = now + 15 days (configurable)
```

### 3.2 Participant: invite → verify → search → gallery
```
Participant ─▶ invite link / code → Continue with Google (Supabase Auth)
API: authorize participant for event (event_members)  [else: request access]
Participant ─▶ consent screen (not pre-selected) → consent_records
Participant ─▶ identity verification (abstraction) → verification_sessions
Participant ─▶ 3 live selfies (in memory) → API search (rate-limited)
API: validate 1 face each → 3 query embeddings (transient)
API: event-scoped match over face_index → ranked photo set
API: create search_session (token, TTL ≤120m) + search_results
     discard selfies + query embeddings immediately
Participant ─▶ gallery: thumbnails via /searches/:token/photos/:id
API per photo: re-authorize (account+session+membership+availability+set)
     → stream Drive → backend → browser (HEIC converted on the fly)
```

### 3.3 Photo authorization (every single photo request)
```
valid account session? → owns this search session? → session not expired?
→ participant still authorized? → event still available? → photo ∈ result set?
→ photo still active in inventory?   all true ⇒ stream, else 404
```
A search ID alone never grants access. No Drive URL/file-ID ever reaches the
browser. This is the existing IDOR-safe pattern from `routes/photos.js`, extended
with membership + availability checks.

---

## 4. Data lifecycle

```
SELFIE            in RAM during search ───────────────▶ discarded at response
QUERY EMBEDDING   in RAM during match ────────────────▶ discarded at response
TEMP IMAGE FILE   during one indexing op ─────────────▶ deleted in finally{}
VERIFICATION SESS created ─▶ expires (short) ─────────▶ cleanup
SEARCH SESSION    created ─▶ expires ≤120m ───────────▶ cleanup (immediately inaccessible)
FACE INDEX        event lifetime ─▶ available_until ───▶ cleanup on expiry/deletion
EVENT             draft…published ─▶ available_until ──▶ expired ─▶ biometric deleted
```
`app_run_retention_cleanup()` (migration `0005`) runs every 10 min via pg_cron
(independent of Render being awake). Reads filter on `expires_at`, so expiry is
effective before physical deletion.

---

## 5. Release gates (not code — must be cleared before public biometric launch)

1. **Model weight licensing** — InsightFace weights are non-commercial/research
   (`docs/MODEL_LICENSES.md`). Public biometric search stays disabled until
   cleared or a permissive model is adopted + re-calibrated.
2. **Identity assurance** — selfies + Google login don't prove face ownership;
   no liveness yet. Keep automated biometric search on controlled pilots with an
   organizer-assisted fallback until a trusted mechanism exists (§22).
3. **DPDP / privacy** — unresolved items documented in
   `docs/PRIVACY_AND_RETENTION.md` must be closed.

These are tracked in `docs/IMPLEMENTATION_STATUS.md` (D3, D4) and
`docs/RELEASE_CHECKLIST.md`.

---

## 6. What is reused vs. new

- **Reused engine (unchanged logic):** `faceRecognition.js`, `matching.js`,
  `googleDrive.js`, selfie validation, camera capture, photo-delivery
  authorization pattern.
- **New perimeter:** Supabase data layer + RLS, multi-tenant authz
  (orgs/roles/members), resumable jobs, quotas, retention/cleanup, consent &
  privacy, organizer wizard, super-admin, security hardening.
- **Refactored:** data-access layer (`db/queries.js` → Postgres/pg), auth
  (`ADMIN_EMAILS` → Supabase Auth + membership), cookie Domain/CORS for the
  two-subdomain deployment.
```
