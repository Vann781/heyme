-- HeyMe — full schema bundle (tables prefixed heyme_). Generated from supabase/migrations/0001–0008.
-- Paste this whole file into the Supabase SQL Editor and Run.

-- ======================================================================
-- supabase/migrations/0001_init_extensions_helpers.sql
-- ======================================================================
-- 0001_init_extensions_helpers.sql
-- Extensions and the shared updated_at trigger function.
--
-- All of THIS project's tables and enum types are prefixed `heyme_` so they are
-- clearly separable from other tables already in the Supabase project.
--
-- NOTE: the SECURITY DEFINER authorization helpers (app_is_org_member, etc.)
-- live in 0004_rls.sql, defined AFTER the tables they read exist — a `language
-- sql` function is validated at creation, so it cannot forward-reference a table
-- created in a later migration.
--
-- Design note: the Express backend talks to Postgres with the Supabase
-- SERVICE ROLE key, which bypasses RLS. Server-side authorization in Express is
-- therefore the FIRST line of defence. RLS is the SECOND, defence-in-depth layer
-- that protects against any direct client access with the anon/authenticated key.

create extension if not exists pgcrypto;      -- gen_random_uuid()
create extension if not exists vector;         -- pgvector, 512-d face embeddings

-- Keep updated_at honest on any table that has the column.
create or replace function app_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;


-- ======================================================================
-- supabase/migrations/0002_core_schema.sql
-- ======================================================================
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


-- ======================================================================
-- supabase/migrations/0003_indexes.sql
-- ======================================================================
-- 0003_indexes.sql
-- Supporting indexes for scoping, lookups and retention sweeps. All index names
-- are prefixed `heyme_` to avoid collision with existing indexes in the project.
--
-- Deliberately NO pgvector ANN index (HNSW/IVFFlat). Per the cost policy,
-- an ANN index is not created without benchmark justification: searches are
-- event-scoped (<= ~5000 faces/event by quota), where an exact scan over the
-- event's vectors is cheap and avoids index build/memory cost on the free tier.
-- Revisit if per-event face counts or latency measurements justify it.

-- Tenancy / membership
create index heyme_idx_org_members_user        on heyme_organization_members (user_id);
create index heyme_idx_event_members_user      on heyme_event_members (user_id);

-- Events
create index heyme_idx_events_org              on heyme_events (organization_id);
create index heyme_idx_events_status           on heyme_events (status);
create index heyme_idx_events_available_until  on heyme_events (available_until);

-- Photos + biometrics (scoping + bulk delete)
create index heyme_idx_event_photos_event      on heyme_event_photos (event_id);
create index heyme_idx_face_index_event        on heyme_face_index (event_id);
create index heyme_idx_face_index_photo        on heyme_face_index (photo_id);
create index heyme_idx_face_index_expires      on heyme_face_index (expires_at);

-- Jobs
create index heyme_idx_index_jobs_event        on heyme_index_jobs (event_id);
create index heyme_idx_index_jobs_status       on heyme_index_jobs (status);
create index heyme_idx_index_jobs_lease        on heyme_index_jobs (lease_expires_at);
create index heyme_idx_index_job_items_job     on heyme_index_job_items (job_id);
create index heyme_idx_index_job_items_status  on heyme_index_job_items (status);

-- Sessions (lookup by token + retention sweep by expiry)
create index heyme_idx_verif_sessions_expires  on heyme_verification_sessions (expires_at);
create index heyme_idx_verif_sessions_user     on heyme_verification_sessions (user_id);
create index heyme_idx_search_sessions_token   on heyme_search_sessions (token);
create index heyme_idx_search_sessions_user    on heyme_search_sessions (user_id);
create index heyme_idx_search_sessions_expires on heyme_search_sessions (expires_at);

-- Invites + privacy + audit
create index heyme_idx_event_invites_event     on heyme_event_invites (event_id);
create index heyme_idx_event_invites_expires   on heyme_event_invites (expires_at);
create index heyme_idx_consent_event_user      on heyme_consent_records (event_id, user_id);
create index heyme_idx_audit_expires           on heyme_security_audit_logs (expires_at);
create index heyme_idx_deletion_requests_status on heyme_deletion_requests (status);


-- ======================================================================
-- supabase/migrations/0004_rls.sql
-- ======================================================================
-- 0004_rls.sql
-- Row Level Security: enable on every table, DEFAULT DENY, then grant the
-- narrowest read/write a client could legitimately need. All tables carry the
-- `heyme_` prefix.
--
-- Two-layer model:
--   1. Express enforces authorization on every request (first line).
--   2. RLS (here) protects against any direct client access with the anon/
--      authenticated key (defence in depth).
-- The backend uses the SERVICE ROLE key, which bypasses RLS by design, so the
-- app keeps working while clients remain locked down.
--
-- Biometric + job internals (heyme_face_index, heyme_index_jobs,
-- heyme_index_job_items, heyme_verification_sessions, heyme_search_results,
-- heyme_usage_quotas, audit, deletion internals, platform_settings writes) get
-- RLS enabled with NO permissive policy for the authenticated role =>
-- fully default-deny to clients; service role only.

-- --- RLS helper functions --------------------------------------------------
-- Defined here (after 0002 created the tables) rather than in 0001: a
-- `language sql` function is validated at creation and cannot forward-reference
-- a not-yet-created table. All are SECURITY DEFINER with a pinned search_path so
-- policies can call them without tripping RLS recursion on the tables they read.

create or replace function app_is_platform_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((select is_platform_admin from heyme_profiles where id = auth.uid()), false);
$$;

create or replace function app_is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from heyme_organization_members
    where organization_id = p_org and user_id = auth.uid()
  );
$$;

create or replace function app_is_org_owner(p_org uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from heyme_organization_members
    where organization_id = p_org and user_id = auth.uid() and role = 'owner'
  );
$$;

create or replace function app_is_event_organizer(p_event uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from heyme_events e
    join heyme_organization_members m on m.organization_id = e.organization_id
    where e.id = p_event and m.user_id = auth.uid()
  );
$$;

create or replace function app_is_event_participant(p_event uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from heyme_event_members
    where event_id = p_event and user_id = auth.uid()
  );
$$;

-- Enable RLS everywhere ----------------------------------------------------
alter table heyme_profiles              enable row level security;
alter table heyme_organizations         enable row level security;
alter table heyme_organization_members  enable row level security;
alter table heyme_events                enable row level security;
alter table heyme_drive_sources         enable row level security;
alter table heyme_event_members         enable row level security;
alter table heyme_event_invites         enable row level security;
alter table heyme_consent_records       enable row level security;
alter table heyme_event_photos          enable row level security;
alter table heyme_face_index            enable row level security;
alter table heyme_index_jobs            enable row level security;
alter table heyme_index_job_items       enable row level security;
alter table heyme_verification_sessions enable row level security;
alter table heyme_search_sessions       enable row level security;
alter table heyme_search_results        enable row level security;
alter table heyme_usage_quotas          enable row level security;
alter table heyme_security_audit_logs   enable row level security;
alter table heyme_deletion_requests     enable row level security;
alter table heyme_platform_settings     enable row level security;

-- profiles: a user sees/edits only their own row; platform admin sees all.
create policy heyme_profiles_self_select on heyme_profiles
  for select to authenticated
  using (id = auth.uid() or app_is_platform_admin());
create policy heyme_profiles_self_update on heyme_profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and is_platform_admin = (select is_platform_admin from heyme_profiles where id = auth.uid()));
  -- note: is_platform_admin is not self-grantable (value must equal current value)

-- organizations: members can read; owners can update; platform admin all.
create policy heyme_orgs_member_select on heyme_organizations
  for select to authenticated
  using (app_is_org_member(id) or app_is_platform_admin());
create policy heyme_orgs_owner_update on heyme_organizations
  for update to authenticated
  using (app_is_org_owner(id));

-- organization_members: members can read their org's membership; owners manage.
create policy heyme_org_members_select on heyme_organization_members
  for select to authenticated
  using (app_is_org_member(organization_id) or app_is_platform_admin());
create policy heyme_org_members_owner_write on heyme_organization_members
  for all to authenticated
  using (app_is_org_owner(organization_id))
  with check (app_is_org_owner(organization_id));

-- events: organizers of the org read/write; authorized participants read;
-- platform admin reads.
create policy heyme_events_org_select on heyme_events
  for select to authenticated
  using (
    app_is_event_organizer(id)
    or app_is_event_participant(id)
    or app_is_platform_admin()
  );
create policy heyme_events_org_write on heyme_events
  for all to authenticated
  using (app_is_event_organizer(id))
  with check (app_is_event_organizer(id));

-- drive_sources: organizers only.
create policy heyme_drive_sources_org on heyme_drive_sources
  for all to authenticated
  using (app_is_event_organizer(event_id))
  with check (app_is_event_organizer(event_id));

-- event_members: organizers manage; a participant can see their own row.
create policy heyme_event_members_org on heyme_event_members
  for all to authenticated
  using (app_is_event_organizer(event_id))
  with check (app_is_event_organizer(event_id));
create policy heyme_event_members_self_select on heyme_event_members
  for select to authenticated
  using (user_id = auth.uid());

-- event_invites: organizers only (codes are redeemed server-side).
create policy heyme_event_invites_org on heyme_event_invites
  for all to authenticated
  using (app_is_event_organizer(event_id))
  with check (app_is_event_organizer(event_id));

-- consent_records: the subject can read/insert their own; organizers can read.
create policy heyme_consent_self on heyme_consent_records
  for select to authenticated
  using (user_id = auth.uid() or app_is_event_organizer(event_id));
create policy heyme_consent_self_insert on heyme_consent_records
  for insert to authenticated
  with check (user_id = auth.uid());

-- event_photos: organizers read/write; authorized participants may read
-- metadata of a published event. (Bytes are still only served via a valid
-- search session through the Express streaming endpoint.)
create policy heyme_event_photos_org on heyme_event_photos
  for all to authenticated
  using (app_is_event_organizer(event_id))
  with check (app_is_event_organizer(event_id));
create policy heyme_event_photos_participant_select on heyme_event_photos
  for select to authenticated
  using (app_is_event_participant(event_id));

-- search_sessions: a participant may read only their OWN sessions.
create policy heyme_search_sessions_self on heyme_search_sessions
  for select to authenticated
  using (user_id = auth.uid());

-- deletion_requests: a user may create and read their own requests.
create policy heyme_deletion_self_insert on heyme_deletion_requests
  for insert to authenticated
  with check (requested_by = auth.uid());
create policy heyme_deletion_self_select on heyme_deletion_requests
  for select to authenticated
  using (requested_by = auth.uid() or app_is_platform_admin());

-- platform_settings: platform admin may read; writes via service role only.
create policy heyme_platform_settings_admin_select on heyme_platform_settings
  for select to authenticated
  using (app_is_platform_admin());

-- NO policies for: heyme_face_index, heyme_index_jobs, heyme_index_job_items,
-- heyme_verification_sessions, heyme_search_results, heyme_usage_quotas,
-- heyme_security_audit_logs. RLS is enabled on them with no permissive policy
-- => authenticated clients are fully denied. These are reachable only through
-- the service-role backend.


-- ======================================================================
-- supabase/migrations/0005_retention_cleanup.sql
-- ======================================================================
-- 0005_retention_cleanup.sql
-- Centralized, automated retention over the `heyme_` tables. Expired rows become
-- inaccessible via the app immediately (the app filters on expires_at); this
-- physically removes them.
--
-- Runs on a schedule that does NOT depend on the Render backend being awake.
-- Preferred: Supabase pg_cron (below, guarded). Alternative documented in
-- docs/DEPLOYMENT.md: a GitHub Actions cron hitting a secured endpoint.

create or replace function app_run_retention_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_result jsonb := '{}'::jsonb;
begin
  -- 1. Expire events whose availability window has passed.
  update heyme_events
     set status = 'expired'
   where status = 'published'
     and available_until is not null
     and available_until <= v_now;

  -- 2. Temporary sensitive data past its lifetime.
  delete from heyme_search_results
   where search_session_id in (select id from heyme_search_sessions where expires_at <= v_now);
  delete from heyme_search_sessions      where expires_at <= v_now;
  delete from heyme_verification_sessions where expires_at <= v_now;

  -- 3. Event biometric index + related: deleted once the event is expired/
  --    deleted, or the row's own expiry has passed.
  delete from heyme_face_index
   where (expires_at is not null and expires_at <= v_now)
      or event_id in (select id from heyme_events where status in ('expired', 'deleted'));

  -- 4. Invitations + short-lived diagnostics + audit logs past retention.
  update heyme_event_invites set status = 'expired'
   where status = 'pending' and expires_at is not null and expires_at <= v_now;
  delete from heyme_index_jobs
   where status in ('completed', 'failed', 'cancelled', 'expired')
     and expires_at is not null and expires_at <= v_now;
  delete from heyme_security_audit_logs
   where expires_at is not null and expires_at <= v_now;

  -- 5. Reclaim day-window quota counters that have rolled over.
  delete from heyme_usage_quotas
   where window_start is not null and window_start < (v_now - interval '2 days');

  v_result := jsonb_build_object('ran_at', v_now);
  return v_result;
end;
$$;

-- Schedule it every 10 minutes via pg_cron, if the extension is available.
-- Guarded so the migration still applies on instances without pg_cron; enable
-- "pg_cron" in the Supabase dashboard (Database > Extensions) to activate.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule(
      'heyme-retention-cleanup',
      '*/10 * * * *',
      $cron$ select app_run_retention_cleanup(); $cron$
    );
  else
    raise notice 'pg_cron not available; schedule app_run_retention_cleanup() externally (see docs/DEPLOYMENT.md).';
  end if;
exception when others then
  raise notice 'Could not schedule pg_cron job (%). Schedule app_run_retention_cleanup() externally.', sqlerrm;
end;
$$;


-- ======================================================================
-- supabase/migrations/0006_participant_links.sql
-- ======================================================================
-- 0006_participant_links.sql
-- Simplified participant flow: no account, no sign-in. A participant opens a
-- shared event link and searches for their own face. The link token is the
-- access credential to that event's search; the live selfies are the identity.
--
-- - events gain a public `share_token` (the link / QR).
-- - search_sessions.user_id becomes nullable (participants are anonymous); the
--   session token alone authorizes fetching that session's photos.

alter table heyme_events add column if not exists share_token text unique;
create index if not exists heyme_idx_events_share_token on heyme_events(share_token);

alter table heyme_search_sessions alter column user_id drop not null;


-- ======================================================================
-- supabase/migrations/0007_search_rpcs.sql
-- ======================================================================
-- 0007_search_rpcs.sql
-- Move exact event-scoped face matching + atomic search-session creation into
-- Postgres, so the Express backend does one round trip instead of fetching
-- vectors over the wire and ranking in JS. All objects carry the `heyme_`
-- prefix.
--
-- These RPCs are called with the Supabase SERVICE ROLE key, which bypasses RLS.
-- Anonymous / authenticated clients must NOT be able to call them, so every
-- function below is locked down: revoke from public + anon + authenticated,
-- grant execute to service_role only (see the lockdown block at the end).
--
-- Embedding math: embeddings are 512-d and L2-normalized, so for two normalized
-- vectors a,b the cosine similarity equals the dot product and equals
--   1 - (a <=> b)
-- where `<=>` is pgvector's cosine DISTANCE operator. The app compares this
-- SIMILARITY (not distance) against p_threshold (currently 0.4).

-- Ranked membership of a search result. `rank` records the 1-based position a
-- photo held in the result set at session-creation time, so the gallery can be
-- re-rendered in the exact same order on later fetches.
alter table heyme_search_results add column if not exists rank integer;

-- =========================================================================
-- Exact, event-scoped face matching
-- =========================================================================
-- For the single event p_event_id, score every indexed face against the three
-- live selfies, keep photos where at least one selfie reaches threshold, and
-- return one best row per photo with a deterministic ranking.
--
--   sim_k      = 1 - (embedding <=> p_selfie_k)      -- cosine similarity, k=1..3
--   best_sim   = greatest(sim1, sim2, sim3)
--   agreement  = count of k where sim_k >= p_threshold   (0..3)
--   QUALIFIES  iff best_sim >= p_threshold (>= one selfie reaches threshold)
--
-- Best face per photo is chosen by agreement desc, then best_sim desc. Final
-- output is ordered agreement desc, best_similarity desc, photo_id asc — the
-- photo_id is the STABLE final tie-break so identical scores never reorder.
create or replace function heyme_match_event_faces(
  p_event_id  uuid,
  p_selfie1   vector(512),
  p_selfie2   vector(512),
  p_selfie3   vector(512),
  p_threshold double precision
)
returns table(
  photo_id        uuid,
  file_name       text,
  mime_type       text,
  agreement       integer,
  best_similarity double precision
)
language sql
stable
security definer
set search_path = public
as $$
  -- one row per indexed face in this event, with each selfie's similarity
  with face_scores as (
    select
      f.photo_id,
      (1 - (f.embedding <=> p_selfie1))::double precision as sim1,
      (1 - (f.embedding <=> p_selfie2))::double precision as sim2,
      (1 - (f.embedding <=> p_selfie3))::double precision as sim3
    from heyme_face_index f
    where f.event_id = p_event_id
  ),
  -- collapse the three selfie sims into best_sim + agreement per face
  scored as (
    select
      s.photo_id,
      greatest(s.sim1, s.sim2, s.sim3) as best_sim,
      ( (s.sim1 >= p_threshold)::int
      + (s.sim2 >= p_threshold)::int
      + (s.sim3 >= p_threshold)::int ) as agreement
    from face_scores s
  ),
  -- a face qualifies iff at least one selfie reached threshold
  qualifying as (
    select sc.photo_id, sc.best_sim, sc.agreement
    from scored sc
    where sc.best_sim >= p_threshold
  ),
  -- best face per photo: agreement first, then similarity
  best_per_photo as (
    select distinct on (q.photo_id)
      q.photo_id,
      q.agreement,
      q.best_sim
    from qualifying q
    order by q.photo_id, q.agreement desc, q.best_sim desc
  )
  select
    b.photo_id,
    p.file_name,
    p.mime_type,
    b.agreement,
    b.best_sim as best_similarity
  from best_per_photo b
  join heyme_event_photos p on p.id = b.photo_id
  order by b.agreement desc, b.best_sim desc, b.photo_id asc;
$$;

-- =========================================================================
-- Atomic search-session creation
-- =========================================================================
-- Insert the session row and its ranked result set in ONE transaction (a
-- plpgsql function body is atomic): if either insert fails the whole thing
-- rolls back, so no partial / usable session with a half-written result set can
-- ever exist. rank is assigned from the array ordinality (1-based), preserving
-- the ranking order the caller computed via heyme_match_event_faces.
create or replace function heyme_create_search_session(
  p_token      text,
  p_event_id   uuid,
  p_user_id    uuid,
  p_expires_at timestamptz,
  p_photo_ids  uuid[]
)
returns heyme_search_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session heyme_search_sessions;
begin
  insert into heyme_search_sessions (token, event_id, user_id, expires_at)
  values (p_token, p_event_id, p_user_id, p_expires_at)
  returning * into v_session;

  -- only write results when there is at least one photo
  if p_photo_ids is not null and array_length(p_photo_ids, 1) is not null then
    insert into heyme_search_results (search_session_id, photo_id, rank)
    select v_session.id, u.photo_id, u.ord::int
    from unnest(p_photo_ids) with ordinality as u(photo_id, ord);
  end if;

  return v_session;
end;
$$;

-- =========================================================================
-- Gallery fetch by session token
-- =========================================================================
-- Return the session's photos (with event context) in rank order, but only
-- while the session is live (token matches and not expired). The LEFT JOINs
-- mean a session with zero results still yields ONE row with null photo columns
-- — that is intended; the backend filters the null rows out.
create or replace function heyme_session_gallery(p_token text)
returns table(
  session_id  uuid,
  event_id    uuid,
  event_title text,
  expires_at  timestamptz,
  photo_id    uuid,
  file_name   text,
  rank        integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id        as session_id,
    s.event_id,
    e.title     as event_title,
    s.expires_at,
    r.photo_id,
    p.file_name,
    r.rank
  from heyme_search_sessions s
  join heyme_events e on e.id = s.event_id
  left join heyme_search_results r on r.search_session_id = s.id
  left join heyme_event_photos p on p.id = r.photo_id
  where s.token = p_token
    and s.expires_at > now()
  order by r.rank asc nulls last;
$$;

-- =========================================================================
-- Lockdown: service role only (clients are fully denied)
-- =========================================================================
revoke all on function heyme_match_event_faces(uuid, vector, vector, vector, double precision) from public;
revoke all on function heyme_match_event_faces(uuid, vector, vector, vector, double precision) from anon, authenticated;
grant execute on function heyme_match_event_faces(uuid, vector, vector, vector, double precision) to service_role;

revoke all on function heyme_create_search_session(text, uuid, uuid, timestamptz, uuid[]) from public;
revoke all on function heyme_create_search_session(text, uuid, uuid, timestamptz, uuid[]) from anon, authenticated;
grant execute on function heyme_create_search_session(text, uuid, uuid, timestamptz, uuid[]) to service_role;

revoke all on function heyme_session_gallery(text) from public;
revoke all on function heyme_session_gallery(text) from anon, authenticated;
grant execute on function heyme_session_gallery(text) to service_role;


-- ======================================================================
-- supabase/migrations/0008_previews.sql
-- ======================================================================
-- 0008_previews.sql
-- Private, lightweight photo previews + a single-round-trip authorization check
-- for serving a photo to a live search session. All objects carry the `heyme_`
-- prefix.
--
-- Like 0007, the function here is called with the SERVICE ROLE key and is
-- locked down so anon / authenticated clients cannot call it.

-- =========================================================================
-- Preview metadata on the photo row
-- =========================================================================
-- preview_key is the object key of the downscaled preview in the private
-- storage bucket below; preview_generated_at records when it was produced so a
-- stale/missing preview can be regenerated. Image bytes are never stored in
-- Postgres — only this reference.
alter table heyme_event_photos
  add column if not exists preview_key          text,
  add column if not exists preview_generated_at timestamptz;

-- =========================================================================
-- Private storage bucket for previews
-- =========================================================================
-- public = false: the bucket is NOT world-readable. No storage RLS policy is
-- granted to anon / authenticated, so the bucket is fully private and only the
-- service-role backend (which bypasses storage RLS) can read or write preview
-- bytes. A participant never touches storage directly — they fetch a preview
-- through the Express endpoint, which authorizes the request against a live
-- search session (see heyme_authorize_session_photo below) and then streams the
-- bytes.
--
-- Byte lifecycle: reclaiming storage BYTES is done by the backend via the
-- storage API — SQL cannot reliably reclaim object storage. Note that expired
-- previews are already UNREACHABLE without a delete: access requires a live
-- (unexpired) search session, and the retention sweeper (0005) deletes expired
-- sessions and their results. Previews should still be purged by the backend /
-- external cleanup when an event is expired or deleted, to free the bytes.
insert into storage.buckets (id, name, public)
values ('heyme-previews', 'heyme-previews', false)
on conflict (id) do nothing;

-- =========================================================================
-- Collapsed session-photo authorization
-- =========================================================================
-- Return the photo's serving metadata (+ preview key) ONLY when the requesting
-- session legitimately contains that photo: a session with token = p_token
-- exists AND is not expired AND p_photo_id is one of that session's results.
-- Otherwise zero rows. This folds the session lookup + membership check + photo
-- metadata fetch into one round trip for the streaming endpoint.
create or replace function heyme_authorize_session_photo(
  p_token    text,
  p_photo_id uuid
)
returns table(
  photo_id      uuid,
  event_id      uuid,
  drive_file_id text,
  file_name     text,
  mime_type     text,
  preview_key   text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id as photo_id,
    p.event_id,
    p.drive_file_id,
    p.file_name,
    p.mime_type,
    p.preview_key
  from heyme_search_sessions s
  join heyme_search_results r on r.search_session_id = s.id
  join heyme_event_photos p on p.id = r.photo_id
  where s.token = p_token
    and s.expires_at > now()
    and p.id = p_photo_id;
$$;

-- =========================================================================
-- Lockdown: service role only (clients are fully denied)
-- =========================================================================
revoke all on function heyme_authorize_session_photo(text, uuid) from public;
revoke all on function heyme_authorize_session_photo(text, uuid) from anon, authenticated;
grant execute on function heyme_authorize_session_photo(text, uuid) to service_role;


