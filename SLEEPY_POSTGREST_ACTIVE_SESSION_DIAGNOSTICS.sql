-- READ ONLY. Owner-run diagnostics; not executed against production by this agent.
-- Run the entire file. Repeat 3-5 times, 5-10 seconds apart in NEW transactions.
-- No termination, cancellation, restart, statistics reset or application RPC.
-- No raw query, JWT, request payload, connection address or customer identifier.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '1s';
SET LOCAL timezone = 'UTC';

SELECT clock_timestamp() AS collected_at_utc,
       current_setting('server_version') AS postgresql_version,
       current_setting('transaction_read_only') AS transaction_read_only;

SELECT clock_timestamp() AS collected_at_utc,
       pid AS backend_pid, backend_start AS backend_started_utc,
       CASE WHEN usename IN ('authenticator','service_role','authenticated','anon','postgres',
         'supabase_admin','supabase_realtime_admin','supabase_auth_admin','supabase_storage_admin')
         THEN usename ELSE 'other_role' END AS connection_role,
       CASE WHEN application_name ILIKE '%postgrest%' THEN 'postgrest'
         WHEN application_name ILIKE '%realtime%' THEN 'realtime'
         WHEN application_name ILIKE '%cron%' THEN 'cron' ELSE 'other_or_unknown' END AS service,
       substring(application_name FROM '(?i)PostgREST[ /v]*([0-9]+([.][0-9]+){1,2})') AS postgrest_version_hint,
       state, backend_type,
       round(extract(epoch FROM clock_timestamp()-xact_start)::numeric,3) AS transaction_age_s,
       CASE WHEN state='active' THEN round(extract(epoch FROM clock_timestamp()-query_start)::numeric,3) END AS active_query_duration_s,
       round(extract(epoch FROM clock_timestamp()-query_start)::numeric,3) AS last_query_age_s,
       wait_event_type, wait_event,
       CASE
         WHEN query ILIKE '%revenuecat_apply%' THEN 'revenuecat_apply_candidate'
         WHEN query ILIKE '%revenuecat_begin%' THEN 'revenuecat_begin_candidate'
         WHEN query ILIKE '%set_config%' AND query ILIKE '%request.jwt.claims%' THEN 'request_setup_candidate'
         WHEN query ILIKE '%revenuecat_maintenance_work%' THEN 'maintenance_selection'
         WHEN query ILIKE '%revenuecat_%' THEN 'other_subscription_rpc'
         ELSE 'other_or_unavailable'
       END AS operation
FROM pg_stat_activity
WHERE datname=current_database() AND pid<>pg_backend_pid()
  AND backend_type='client backend'
ORDER BY (query ILIKE '%revenuecat_apply%') DESC NULLS LAST, xact_start NULLS LAST, pid;

-- Metadata only: this does NOT call revenuecat_apply or exercise the unsafe guard.
SELECT CASE
  WHEN strpos(prosrc, 'RAISE SQLSTATE ''PT409'' USING MESSAGE = ''Stale reconciliation''')>0 THEN 'PT409'
  WHEN strpos(prosrc, 'raise exception ''Stale reconciliation'' using errcode=''40001''')>0 THEN 'legacy_40001'
  ELSE 'unexpected_definition_manual_review_required'
 END AS stale_error_contract,
 prosecdef AS security_definer,
 (proconfig @> ARRAY['search_path=""']) AS empty_search_path,
 has_function_privilege('anon',oid,'EXECUTE') AS anon_can_execute,
 has_function_privilege('authenticated',oid,'EXECUTE') AS authenticated_can_execute,
 has_function_privilege('service_role',oid,'EXECUTE') AS service_role_can_execute
FROM pg_proc WHERE oid=to_regprocedure('public.revenuecat_apply(uuid,text,text,bigint,jsonb,uuid,text)');

-- Candidates only: source inspection can match comments, catches or strings.
-- Output function names and counts, NEVER function definitions (may hold secrets).
SELECT n.nspname AS schema_name,p.proname AS function_name,
       CASE WHEN p.prosrc ~* '(40001|serialization_failure)' THEN '40001_candidate'
            ELSE '40P01_candidate' END AS code_category
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname IN ('public','private')
  AND p.prosrc ~* '(errcode[[:space:]]*=[[:space:]]*''(40001|40P01)''|raise[[:space:]]+sqlstate[[:space:]]+''(40001|40P01)''|raise[[:space:]]+(serialization_failure|deadlock_detected))'
ORDER BY 1,2;

-- pg_stat_activity's connection role may remain authenticator after SET ROLE;
-- it does NOT identify the effective role attributed to a setup statement.
-- Short transaction/query durations do not exclude repeated fast transactions.
-- No candidate here proves an infinite loop. Correlate PID + backend start with
-- postgres_logs parsed.process_id + parsed.session_start_time/session_id, repeated
-- exact stale-error counts, and same-window setup/rollback deltas. PID alone can
-- be reused and a pool backend can serve unrelated requests over its lifetime.
COMMIT;
