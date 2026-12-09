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
