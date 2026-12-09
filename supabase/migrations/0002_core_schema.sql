-- 0002_core_schema.sql
-- The full multi-tenant schema. Every temporary/sensitive entity carries
-- created_at + expires_at + ownership so retention (0005) can expire it.
--
-- All tables + enum types are prefixed `heyme_` to separate this project from
-- other tables in the same Supabase database.
--
-- Sensitivity legend (see docs/DATABASE_SCHEMA.md for the full matrix):
--   [A] minimal persistent account   [B] essential operational
--   [C] temporary sensitive (biometric / expiring)   [D] never collected

-- =========================================================================
-- Enums
-- =========================================================================
create type heyme_org_member_role   as enum ('owner', 'organizer');
create type heyme_event_status      as enum (
  'draft', 'source_connected', 'indexing', 'ready',
  'published', 'archived', 'expired', 'deleted'
);
create type heyme_invite_status     as enum ('pending', 'accepted', 'revoked', 'expired');
create type heyme_index_job_status  as enum (
  'pending', 'claimed', 'processing', 'paused',
  'completed', 'failed', 'cancelled', 'expired'
);
create type heyme_index_item_status as enum ('pending', 'processing', 'done', 'failed', 'skipped');
create type heyme_deletion_status   as enum ('pending', 'processing', 'completed', 'rejected');

-- =========================================================================
-- [A] Identity — mirrors Supabase auth.users (never stores passwords)
-- =========================================================================
create table heyme_profiles (
  id                 uuid primary key references auth.users(id) on delete cascade,
  email              text,                        -- verified email, from the provider
  display_name       text,
  is_platform_admin  boolean not null default false,  -- set only by service role
  status             text not null default 'active',  -- active | suspended
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- =========================================================================
-- [B] Tenancy
-- =========================================================================
create table heyme_organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        text unique,
  status      text not null default 'active',     -- active | suspended
  created_by  uuid references heyme_profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table heyme_organization_members (
  organization_id uuid not null references heyme_organizations(id) on delete cascade,
  user_id         uuid not null references heyme_profiles(id) on delete cascade,
  role            heyme_org_member_role not null default 'organizer',
  created_at      timestamptz not null default now(),
  primary key (organization_id, user_id)
);

-- =========================================================================
-- [B] Events + Drive source
-- =========================================================================
create table heyme_events (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references heyme_organizations(id) on delete cascade,
  title            text not null,
  description      text,
  event_date       date,
  location         text,
  cover_photo_id   uuid,                           -- FK added after heyme_event_photos exists
  status           heyme_event_status not null default 'draft',
  -- Availability window: participants can only search while within it.
  published_at     timestamptz,
  available_until  timestamptz,                    -- default 15 days after publish (app-set)
  indexed_at       timestamptz,
  created_by       uuid references heyme_profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- One Drive folder per event. Ownership/control must be verified separately —
-- the service account being able to READ a folder is NOT proof of control.
create table heyme_drive_sources (
  id                uuid primary key default gen_random_uuid(),
  event_id          uuid not null unique references heyme_events(id) on delete cascade,
  drive_folder_id   text not null,
  folder_url        text,
  control_verified  boolean not null default false,
  verified_at       timestamptz,
  last_synced_at    timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Participant authorization for an event (explicit — no public galleries).
create table heyme_event_members (
  event_id    uuid not null references heyme_events(id) on delete cascade,
  user_id     uuid not null references heyme_profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table heyme_event_invites (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references heyme_events(id) on delete cascade,
  -- Either an emailed invite or a shareable code. Code is a credential, not
  -- blanket authorization: redeeming it grants heyme_event_members, access is
  -- still enforced server-side.
  email       text,
  code        text unique,
  status      heyme_invite_status not null default 'pending',
  created_by  uuid references heyme_profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz
);

-- [B] Consent — separately justified, bounded retention.
create table heyme_consent_records (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid references heyme_events(id) on delete cascade,
  user_id        uuid references heyme_profiles(id) on delete cascade,
  consent_type   text not null,                  -- e.g. 'biometric_search'
  consent_version text not null,
  granted        boolean not null,               -- never pre-selected in the UI
  created_at     timestamptz not null default now()
);

-- =========================================================================
-- [B] Photo references — metadata only, never the image bytes
-- =========================================================================
create table heyme_event_photos (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid not null references heyme_events(id) on delete cascade,
  drive_file_id  text not null,
  file_name      text not null,
  mime_type      text not null,
  drive_modified_at timestamptz,                 -- for incremental sync
  status         text not null default 'active', -- active | removed (deleted in Drive)
  created_at     timestamptz not null default now(),
  unique (event_id, drive_file_id)
);

alter table heyme_events
  add constraint heyme_events_cover_photo_fk
  foreign key (cover_photo_id) references heyme_event_photos(id) on delete set null;

-- =========================================================================
-- [C] Biometric index — TEMPORARY event-scoped biometric records.
--     Default-deny for clients (0004). Only the service role reads these.
-- =========================================================================
create table heyme_face_index (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references heyme_events(id) on delete cascade,  -- denormalized for scoping + bulk delete
  photo_id     uuid not null references heyme_event_photos(id) on delete cascade,
  face_index   integer not null default 0,
  -- 512-d L2-normalized ArcFace embedding. Compare only within one model/version.
  embedding    vector(512) not null,
  model_tag    text not null,                    -- e.g. 'buffalo_l/arcface_r50'
  created_at   timestamptz not null default now(),
  expires_at   timestamptz                       -- set to event.available_until
);

-- =========================================================================
-- [C] Resumable indexing jobs (organizer-local utility submits results)
-- =========================================================================
create table heyme_index_jobs (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid not null references heyme_events(id) on delete cascade,
  status         heyme_index_job_status not null default 'pending',
  total_items    integer not null default 0,
  processed_items integer not null default 0,
  failed_items   integer not null default 0,
  -- Lease: a claimed job is leased to one worker; heartbeats extend it.
  leased_by      text,
  lease_expires_at timestamptz,
  last_heartbeat_at timestamptz,
  model_tag      text,
  error          text,                           -- short, no sensitive values
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  expires_at     timestamptz
);

-- Per-photo checkpoints so an interrupted job resumes instead of restarting.
create table heyme_index_job_items (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references heyme_index_jobs(id) on delete cascade,
  photo_id      uuid not null references heyme_event_photos(id) on delete cascade,
  status        heyme_index_item_status not null default 'pending',
  faces_found   integer not null default 0,
  attempts      integer not null default 0,
  updated_at    timestamptz not null default now(),
  unique (job_id, photo_id)
);

-- =========================================================================
-- [C] Verification + search sessions — short-lived, server-controlled
-- =========================================================================
create table heyme_verification_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references heyme_profiles(id) on delete cascade,
  event_id     uuid not null references heyme_events(id) on delete cascade,
  status       text not null default 'pending',  -- pending | verified | failed
  method       text,                             -- abstraction point (§22)
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null              -- short, purpose-specific
);

create table heyme_search_sessions (
  id              uuid primary key default gen_random_uuid(),
  token           text not null unique,          -- the fetch credential
  user_id         uuid not null references heyme_profiles(id) on delete cascade,
  event_id        uuid not null references heyme_events(id) on delete cascade,
  verification_id uuid references heyme_verification_sessions(id) on delete set null,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null           -- max 120 minutes
);

-- Exactly which photos a search returned. Access is checked against this set.
create table heyme_search_results (
  search_session_id uuid not null references heyme_search_sessions(id) on delete cascade,
  photo_id          uuid not null references heyme_event_photos(id) on delete cascade,
  primary key (search_session_id, photo_id)
);

-- =========================================================================
-- [B] Quotas, audit, privacy, platform
-- =========================================================================
-- Atomic quota counters keyed by scope. Enforced server-side under a row lock.
create table heyme_usage_quotas (
  id           uuid primary key default gen_random_uuid(),
  scope_type   text not null,                    -- 'organization' | 'event' | 'user' | 'platform'
  scope_id     uuid,                             -- null for platform
  metric       text not null,                    -- 'active_events' | 'photos' | 'face_records' | 'searches_day' ...
  used         bigint not null default 0,
  limit_value  bigint not null,
  window_start timestamptz,                      -- for per-day windows
  updated_at   timestamptz not null default now(),
  unique (scope_type, scope_id, metric, window_start)
);

-- Short-retention, non-sensitive. Never log selfies, embeddings, tokens, creds.
create table heyme_security_audit_logs (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid references heyme_profiles(id) on delete set null,
  action       text not null,
  target_type  text,
  target_id    uuid,
  ip_hash      text,                             -- hashed, not raw IP
  created_at   timestamptz not null default now(),
  expires_at   timestamptz                       -- default now()+7 days (app-set)
);

create table heyme_deletion_requests (
  id           uuid primary key default gen_random_uuid(),
  requested_by uuid references heyme_profiles(id) on delete set null,
  subject_type text not null,                    -- 'account' | 'event' | 'photo' | 'biometric'
  subject_id   uuid,
  status       heyme_deletion_status not null default 'pending',
  created_at   timestamptz not null default now(),
  completed_at timestamptz
);

create table heyme_platform_settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references heyme_profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);

-- =========================================================================
-- updated_at triggers
-- =========================================================================
create trigger t_heyme_profiles_updated     before update on heyme_profiles
  for each row execute function app_set_updated_at();
create trigger t_heyme_orgs_updated         before update on heyme_organizations
  for each row execute function app_set_updated_at();
create trigger t_heyme_events_updated       before update on heyme_events
  for each row execute function app_set_updated_at();
create trigger t_heyme_drive_sources_updated before update on heyme_drive_sources
  for each row execute function app_set_updated_at();
create trigger t_heyme_index_jobs_updated   before update on heyme_index_jobs
  for each row execute function app_set_updated_at();
create trigger t_heyme_index_items_updated  before update on heyme_index_job_items
  for each row execute function app_set_updated_at();
create trigger t_heyme_quotas_updated       before update on heyme_usage_quotas
  for each row execute function app_set_updated_at();
