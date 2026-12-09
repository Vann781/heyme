# Implementation Status

Single source of truth for the ITADAKI 17 platform transformation. Updated after every phase. **Never marks incomplete work as complete.**

**Last updated:** 2026-12-09
**Current product name:** configurable (UI references use "FindMyPhotos" as a placeholder; not yet approved as the permanent name).

**Infra direction (D1): DECIDED** — Render (static frontend `photos.itadaki17.tech` + native-Node web service `photos-api.itadaki17.tech`) + Supabase (Postgres + Auth + Google OAuth + pgvector + pg_cron). No Cloudflare. No Docker. Organizer-local indexing. See `docs/SYSTEM_DESIGN.md`.

## ✅ Working now, verified against the live Supabase project
- **Schema** applied (`heyme_` tables, RLS default-deny, retention cleanup, pgvector).
- **Data layer** (`backend/src/db/heyme.js`) — org/event/photo/512-d vector round-trip verified.
- **Auth** — Supabase Google sign-in → backend verifies token → **httpOnly cookie** (no token in JS); profile upsert; platform-admin bootstrap via ADMIN_EMAILS.
- **Multi-tenant organizer flow (API)** — create org (on first use) + event, publish, add participant; per-event authorization enforced server-side.
- **Participant flow (API)** — authorized event list, event-scoped search, search-session + photo-delivery authorization (IDOR-safe).
- **Frontend** — builds clean; Supabase "Continue with Google" wired; AdminPage (create/publish) + events/results pages on the new API; HeyMe branding.
- **Tests: 52/52 green** (serial), incl. a live integration suite (auth exchange, cross-tenant/IDOR, unpublished-event hiding) that skips without credentials.

## ⛔ Not working yet (needs more work / your input)
- **Photo indexing & search results** — code is built (`eventIndexer.js` + Drive-connect with control verification), but needs a live Google **Drive service account (Drive API enabled) + a test folder shared with it** to run end-to-end.
- **UI flows pending**: organizer Drive-connect wizard, participant invite/consent/verification screens, super-admin console, restyle to the reference mockups.
- **Release gates (D3 licensing, D4 verification)** remain — automated biometric search stays restricted.
- **Not deployed**; migrations applied but app not yet running on Render.

---

## Legend
- ✅ done & verified
- 🟡 in progress
- ⛔ blocked (reason noted)
- ⬜ not started

---

## Gating decisions (needed from owner before structural work)

| # | Decision | Why it blocks | Status |
|---|---|---|---|
| D1 | **Infrastructure direction**: keep Node + SQLite→Postgres on one host, OR move to Supabase + Cloudflare per brief §5/§36 | Determines the entire data layer, deploy target, and whether the recognition engine stays server-side. Native modules (ONNX/sharp/better-sqlite3) **cannot** run on Cloudflare Workers (audit §8). | ⛔ awaiting owner |
| D2 | **External accounts & credentials** | — | 🟡 **Supabase LIVE**: project created, `heyme_` schema applied, service client wired + verified (7/7 tables reachable from Node). Data layer uses supabase-js over HTTPS, so **no Postgres connection string needed**. Still needed: Google OAuth client + Google provider in Supabase (auth), Drive service account + test folder (indexing), Render account (deploy), Turnstile (optional). |
| D3 | **Model weight licensing** for public deployment (audit §7) | InsightFace buffalo_l weights are non-commercial/research. Public biometric launch may be legally blocked until resolved or model replaced. | ⛔ release gate |
| D4 | **Identity-assurance approach** for pilots (audit §5/§22) | True face-ownership/liveness can't be proven by selfies + Google login alone. Brief says restrict automated biometric search until solved. | ⛔ product decision |
| D5 | **Permanent product name** | Brief: keep configurable, don't assign without approval. | ✅ **HeyMe** (logo wired, attribution "An ITADAKI product", centralized in `frontend/src/brand.js`). Open: confirm "ITADAKI 7" vs "ITADAKI 17" wording + supply parent-company logo. |

---

## Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Repository audit | ✅ `docs/CURRENT_SYSTEM_AUDIT.md` written |
| 2 | Privacy foundation (data classification, retention `expires_at`, cleanup, cache policy) | 🟡 schema-level retention done (`0002`,`0005`); policy docs done (`PRIVACY_AND_RETENTION`, `BROWSER_CACHE_POLICY`); enforcement code not built |
| 3 | Auth & multi-tenancy (orgs, memberships, event authz, DB isolation) | ✅ **DONE + VERIFIED LIVE** — Supabase Auth (Google) → backend token verify → httpOnly cookie; `db/heyme.js` data layer; multi-tenant orgs/events/members; routes migrated; **52/52 tests green** incl. live integration (IDOR, cross-tenant). Backend boots clean on Supabase (SQLite removed from runtime). |
| 4 | Organizer experience (event wizard, Drive integration, access, publish) | 🟡 create/publish/add-member done; **Drive connect + folder-CONTROL verification done** (owner-match or proof-of-control marker, `getFolderInfo`/`folderHasItemNamed`); AdminPage has the connect→verify→process UI. Needs a live Drive service account to run end-to-end. |
| 5 | Local indexing (extract indexer, **RAM reduction**, resumable jobs, benchmarks) | 🟡 RAM reduction done; **`services/eventIndexer.js` built** — indexes a connected, control-verified Drive folder into `heyme_event_photos` + `heyme_face_index`, one event at a time, memory-bounded. Runs server-side (move off Render's 512 MB for `large`, or use small). Resumable job-lease system + benchmarks on real photos still pending. |
| 6 | Participant experience (invites, consent, verification, camera, gallery, delivery) | 🟡 sign-in (Supabase/Google) wired; events list/search/results pages rewired to new API; camera capture reused; **search runs once an event is indexed** (needs Drive); invite/consent/verification UI pending |
| 7 | Free-tier sustainability (quotas, cleanup, usage tracking) | 🟡 `usage_quotas` table + cleanup exist; enforcement code + limits doc (agent C) pending |
| 8 | Platform administration (super-admin, emergency flags) | 🟡 `platform_settings` + `is_platform_admin` exist; UI/endpoints not built |
| 9 | Production hardening (security/privacy/perf/integration/e2e tests, threat model) | ⬜ |
| 10 | Release assessment (gates incl. D3, D4) | ⛔ |

### Spine deliverables completed this session (by me)
- `supabase/migrations/0001_init_extensions_helpers.sql` — extensions (pgcrypto, vector), `updated_at` trigger, SECURITY DEFINER RLS helpers.
- `0002_core_schema.sql` — all 19 tables, enums, FKs, triggers.
- `0003_indexes.sql` — scoping/lookup/retention indexes; **no ANN index** (justified).
- `0004_rls.sql` — RLS enabled everywhere, default-deny, biometric tables service-role-only.
- `0005_retention_cleanup.sql` — `app_run_retention_cleanup()` + guarded pg_cron schedule.
- `docs/DATABASE_SCHEMA.md` — per-table classification matrix + old→new mapping.
- `docs/SYSTEM_DESIGN.md` — final architecture, trust boundaries, sequence diagrams, data lifecycle, release gates.

### Background agents — ALL COMPLETE (this session)
- **A — RAM optimization ✅:** memory knobs in `config.js` (concurrency=1, prefetch=1, stream-to-temp 8MB, maxFile 40MB, maxPixels 60MP, maxHeic 24MB, faceThreads min(2,cpus-1)); byte-bounded Drive downloads; metadata/`limitInputPixels` decompression-bomb guard; tensor dispose; `finally` temp cleanup; startup temp sweep; HEIC delivery cap in `photos.js`. New `backend/scripts/benchmark-indexing.js` + `docs/PERFORMANCE_BENCHMARKS.md`. **Backend tests 76/0 before+after.** Benchmark matrix intentionally unfilled (no real event photos available — do not fabricate).
- **B — Deployment ✅:** `render.yaml` (two free-tier native-Node services), `docs/DEPLOYMENT.md`, `docs/GOOGLE_DRIVE_SETUP.md`, `backend/.env.example`. Flagged required follow-ups: cookie `Domain` code change, Supabase env wiring, `FACE_MODEL=small` default, Turnstile, cleanup endpoint, Drive control verification.
- **C — Policy docs ✅:** `docs/MODEL_LICENSES.md` (weights = non-commercial-research-only, **release gate confirmed**), `docs/PRIVACY_AND_RETENTION.md` (DPDP gaps listed), `docs/BROWSER_CACHE_POLICY.md`, `docs/FREE_TIER_LIMITS.md` (Supabase/Render limits verified).

### Verification caveats (be honest)
- Migrations written, **not applied to a live DB** (needs D2). Not runtime-verified.
- RAM benchmark matrix unfilled — only a synthetic smoke test ran (peak RSS 392 MB on faceless images; not representative).
- `tensor.dispose()` guarded; not confirmed onnxruntime-node 1.27 exposes it (harmless no-op if not).

### Explicitly NOT done yet (next up, needs a real backend refactor)
- Backend data layer rewrite: `db/database.js` + `db/queries.js` → `pg`/Supabase (service role), parameterized, transactional.
- Auth refactor: `ADMIN_EMAILS` → Supabase Auth + Google OAuth + `organization_members`/`event_members` checks; cookie `Domain=.itadaki17.tech` + CORS.
- Versioned `/api/v1` routes, organizer event wizard, participant invite/consent/verification UI, super-admin, quota enforcement, full test suite.
- **No live Supabase/Render/OAuth provisioning** (needs owner credentials, D2). Migrations are written but **not yet applied to a live DB**, so not runtime-verified.

---

## Proposed immediate work (no owner decision required, fully reversible)

1. **Phase 5 (RAM):** concurrency=1, drop prefetch, stream-to-temp with size validation, decoded-pixel cap / decompression-bomb guard, early downscale, `finally` cleanup, startup temp sweep. Benchmark harness (no invented numbers — run against real models + sample photos when available).
2. **Phase 2 (retention):** add `created_at`/`expires_at` + ownership to temporary entities in the current schema, a scheduled cleanup task, and `docs/PRIVACY_AND_RETENTION.md` + `docs/BROWSER_CACHE_POLICY.md`.
3. **Branding/restyle groundwork:** CSS design tokens (§30) + configurable product name, so the existing screens can match the ITADAKI 17 UI references without a rebuild.

These improve the product under *any* outcome of D1, and don't touch external infrastructure.

---

## Done this session
- Full repository audit (`docs/CURRENT_SYSTEM_AUDIT.md`).
- This status tracker.

## Not done / not started
- Everything in Phases 3, 4, 7, 8, 10 (blocked on gating decisions).
- No external infrastructure provisioned. No production changes. No benchmarks run yet (models not confirmed downloaded in this environment).
