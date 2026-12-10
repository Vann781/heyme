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
