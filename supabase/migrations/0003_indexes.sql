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
