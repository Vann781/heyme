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
