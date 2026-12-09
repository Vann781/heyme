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
