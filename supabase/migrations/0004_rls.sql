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
