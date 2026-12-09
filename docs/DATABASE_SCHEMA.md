# Database Schema

Supabase PostgreSQL, multi-tenant, RLS-enforced. Migrations live in
`supabase/migrations/` (`0001`–`0005`). This document is the authoritative
classification of every table: purpose, sensitivity, retention, ownership,
deletion policy, and who may access it.

> **Table-name prefix:** every table and enum type this project creates is
> prefixed **`heyme_`** in the database (e.g. the `events` row below is the
> `heyme_events` table), so HeyMe's tables sit separately from other tables
> already in the Supabase project. The names in this document omit the prefix
> for readability; the migrations and `supabase/apply_all.sql` use the real
> `heyme_`-prefixed names. Helper functions keep their `app_` prefix.

**Access model (two layers):**
1. The Express backend connects with the **service-role** key and enforces
   authorization in code (first line).
2. **RLS** (`0004_rls.sql`) is default-deny and protects against any direct
   client access with the anon/authenticated key (defence in depth). Biometric
   and job-internal tables have **no** client policy at all — service-role only.

**Sensitivity key:** `[A]` minimal persistent account · `[B]` essential
operational · `[C]` temporary sensitive (biometric/expiring) · `[D]` never
collected (listed for completeness).

---

## Table matrix

| Table | Sens. | Purpose | Retention | Owner | Deletion | Client access (RLS) |
|---|---|---|---|---|---|---|
| `profiles` | A | Account identity mirror of `auth.users` (no passwords) | Until account deletion | self | cascade from `auth.users` | self row; platform admin all |
| `organizations` | B | Tenant | Until org deletion | org owner | manual/owner | org members read; owner writes |
| `organization_members` | B | Role within an org (owner/organizer) | Org lifetime | org owner | cascade with org/user | members read; owner writes |
| `events` | B | Event + lifecycle state | Event lifetime; `expired` after `available_until` | organizers | cascade with org | organizers+participants read; organizers write |
| `drive_sources` | B | One Drive folder per event + control-verification flag | Event lifetime | organizers | cascade with event | organizers only |
| `event_members` | B | Participant authorization for an event | Event lifetime | organizers | cascade | organizers manage; participant reads own |
| `event_invites` | B | Email/code invitations | Until `expires_at`/revoked | organizers | expire via cleanup | organizers only |
| `consent_records` | B | Consent (not pre-selected), bounded | Separately justified | self/event | cascade | subject + organizers read; subject inserts |
| `event_photos` | B | Photo **metadata** only — never bytes | Event lifetime | organizers | cascade | organizers R/W; participants read (published) |
| `face_index` | **C** | Event-scoped 512-d embeddings (temporary biometric) | Event lifetime; `expires_at` = `available_until`; deleted on expiry/deletion | organizers (via service role) | cleanup + cascade | **none — service role only** |
| `index_jobs` | C | Resumable indexing job + lease/heartbeat | Short after terminal state | organizers (service role) | cleanup | **none — service role only** |
| `index_job_items` | C | Per-photo checkpoints | With job | organizers (service role) | cascade | **none — service role only** |
| `verification_sessions` | C | Short-lived identity-verification session | Short, purpose-specific | self (service role) | cleanup | **none — service role only** |
| `search_sessions` | C | Fetch-credential token + TTL | **Max 120 min** | self | cleanup | participant reads OWN |
| `search_results` | C | Exact photo set a search may serve | With session | self (service role) | cascade | **none — service role only** |
| `usage_quotas` | B | Atomic quota counters | Rolling | platform/org | cleanup of stale windows | **none — service role only** |
| `security_audit_logs` | B | Non-sensitive audit (hashed IP) | Default 7 days | platform | cleanup | **none — service role only** |
| `deletion_requests` | B | Privacy/deletion requests | Until completed | self/platform | — | self R/insert; platform reads |
| `platform_settings` | B | Feature flags, emergency controls | Persistent | platform admin | — | platform admin reads; service role writes |

`[D]` **Never stored:** participant search history, cross-event facial profiles,
permanent facial profiles, browsing behavior, download history, marketing
profiles, device-fingerprint DBs, location history, copies of Drive albums, raw
camera video. No table exists for any of these by design.

---

## Key design points

- **UUID** PKs everywhere; **UTC** `timestamptz`; `updated_at` triggers on
  mutable tables.
- **Every temporary entity carries `created_at` + `expires_at` + ownership** so
  `app_run_retention_cleanup()` (`0005`) can expire it. The app also filters on
  `expires_at` at read time, so expired rows are inaccessible *immediately*,
  before physical deletion.
- **`face_index.event_id` is denormalized** (alongside `photo_id`) to make
  event-scoped matching and bulk deletion a single-table operation and to keep
  RLS/service-role queries simple.
- **pgvector `vector(512)`** stores the L2-normalized ArcFace embedding.
  Embeddings are only ever compared within one `model_tag` — never across
  models/versions. **No ANN index** is created (see `0003`): event-scoped exact
  scan is cheap at quota volumes and avoids free-tier index cost; revisit with
  benchmarks.
- **Biometric correctness note:** organizer-side computation does not by itself
  establish trust. Submitted index records are validated server-side against the
  authorized event inventory before they land in `face_index`.

---

## Mapping from the old SQLite schema

| Old (SQLite) | New (Postgres) | Change |
|---|---|---|
| `users` | `profiles` | Supabase Auth owns identity; no passwords; UUID. |
| `events` | `events` + `drive_sources` | Multi-tenant (`organization_id`), full lifecycle, Drive split out with control verification, availability window. |
| `photos` | `event_photos` | UUID, incremental-sync fields, status. |
| `face_embeddings` (BLOB) | `face_index` (`vector(512)`) | pgvector, `event_id` denormalized, `expires_at`, `model_tag`. |
| `search_sessions` | `search_sessions` | `user_id` now required, verification link. |
| `search_session_photos` | `search_results` | Renamed. |
| — | organizations, members, invites, consent, jobs, verification, quotas, audit, deletion, platform_settings | New for multi-tenancy, resumable jobs, privacy, quotas, platform admin. |
