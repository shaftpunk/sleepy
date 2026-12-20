-- Sleepy: read-only, sanitized service-role diagnostics. Investigation 2026-12-20.
-- Owner runs manually in SQL Editor; agent has NOT queried production.
-- Run the WHOLE file. Save result sets locally, with collection time.
-- Repeat after 5-15 minutes using a NEW transaction. Subtract matching counters
-- only when reset timestamps, database, queryid, role and stats_since agree.
-- Optional extension views are discovered; absent views yield no rows, not errors.
-- No application RPC is executed. No raw SQL, cron commands, settings containing
-- secrets, request payloads, identifiers, network addresses or customer rows returned.
-- Permissions can still prevent catalog access: report the denied section, do not
-- grant privileges or remove READ ONLY to make this run.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '1s';
SET LOCAL timezone = 'UTC';

SELECT '00 context' AS section, jsonb_build_object(
  'collected_at', clock_timestamp(), 'server_version', current_setting('server_version'),
  'read_only', current_setting('transaction_read_only'),
  'postmaster_started', pg_postmaster_start_time(),
  'extensions', (SELECT jsonb_object_agg(extname, extversion) FROM pg_extension
    WHERE extname IN ('pg_stat_statements','pg_cron','pg_net','pg_graphql')),
  'pgss_view_available', coalesce(to_regclass('extensions.pg_stat_statements'),to_regclass('public.pg_stat_statements')) IS NOT NULL,
  'cron_view_available', to_regclass('cron.job_run_details') IS NOT NULL
) AS details;

SELECT '01 database transactions' AS section, jsonb_build_object(
  'collected_at',clock_timestamp(),'stats_reset',stats_reset,
  'commits',xact_commit,'rollbacks',xact_rollback,
  'rollback_fraction',round(xact_rollback::numeric/nullif(xact_commit::numeric+xact_rollback,0),6),
  'backends',numbackends,'deadlocks',deadlocks,'conflicts',conflicts,
  'sessions',sessions,'sessions_abandoned',sessions_abandoned,
  'sessions_fatal',sessions_fatal,'sessions_killed',sessions_killed,
  'active_time_ms',active_time,'idle_in_transaction_time_ms',idle_in_transaction_time,
  'blk_read_ms',blk_read_time,'blk_write_ms',blk_write_time
) AS details FROM pg_stat_database WHERE datname=current_database();

WITH rel AS (
 SELECT coalesce(to_regclass('extensions.pg_stat_statements_info'),to_regclass('public.pg_stat_statements_info')) AS name
), x AS (
 SELECT CASE WHEN name IS NULL THEN NULL ELSE query_to_xml(
  format('select jsonb_build_object(''stats_reset'',stats_reset,''deallocations'',dealloc) as payload from %s',name),false,false,'') END AS doc FROM rel
)
SELECT '02 statement reset and evictions' AS section, t.payload::jsonb AS details
FROM x CROSS JOIN LATERAL XMLTABLE('/table/row' PASSING x.doc COLUMNS payload text PATH 'payload') t;

-- userid identifies the role attributed by pg_stat_statements, NOT necessarily
-- the connection login, API caller, or role encoded in every request JWT.
-- A statement containing several set_config calls counts as ONE execution.
-- Affected PostgREST versions can internally replay a custom-40001 RPC: each
-- attempt may count setup and rollback WITHOUT another external HTTP request.
-- Version/patch status must be obtained from existing platform metadata/support;
-- PostgreSQL server_version and old local CLI rest-version cache are not proof.
WITH rel AS (
 SELECT coalesce(to_regclass('extensions.pg_stat_statements'),to_regclass('public.pg_stat_statements')) AS name
), x AS (
 SELECT CASE WHEN name IS NULL THEN NULL ELSE query_to_xml(format($q$
 WITH classified AS (
 SELECT CASE WHEN r.rolname IN ('service_role','authenticated','anon','postgres','authenticator',
  'supabase_admin','supabase_storage_admin','supabase_auth_admin','cli_login_postgres','supabase_realtime_admin')
  THEN r.rolname ELSE 'other_role' END AS role_group,
  s.queryid, s.calls, s.total_exec_time, s.rows,
  to_jsonb(s)->>'stats_since' AS stats_since,
  CASE
   WHEN s.query ILIKE '%%pg_stat_statements%%' THEN 'diagnostics'
   WHEN s.query ILIKE '%%set_config%%' AND s.query ILIKE '%%request.jwt.claims%%' THEN 'request_setup'
   WHEN s.query ILIKE '%%revenuecat_apply%%' THEN 'revenuecat_apply'
   WHEN s.query ILIKE '%%revenuecat_begin%%' THEN 'revenuecat_begin'
   WHEN s.query ILIKE '%%revenuecat_maintenance_work%%' THEN 'revenuecat_maintenance_work'
   WHEN s.query ILIKE '%%revenuecat_accept_event%%' THEN 'revenuecat_accept_event'
   WHEN s.query ILIKE '%%revenuecat_finish_event%%' THEN 'revenuecat_finish_event'
   WHEN s.query ILIKE '%%revenuecat_%%' THEN 'other_revenuecat'
   WHEN s.query ILIKE '%%realtime%%' AND s.query ILIKE '%%list_changes%%' THEN 'realtime_wal'
   WHEN s.query ILIKE '%%realtime%%' THEN 'other_realtime'
   WHEN s.query ~* '^\s*(rollback|abort)' THEN 'rollback_command'
   WHEN s.query ~* '^\s*(commit|end)' THEN 'commit_command'
   WHEN s.query ILIKE '%%notification%%' OR s.query ILIKE '%%push_subscriptions%%' OR s.query ILIKE '%%live_activity%%' THEN 'notification'
   WHEN s.query ILIKE '%%sleep%%' OR s.query ILIKE '%%feed%%' THEN 'tracking'
   WHEN s.query ILIKE '%%set_config%%' THEN 'other_settings'
   ELSE 'other' END AS category
 FROM %s s LEFT JOIN pg_roles r ON r.oid=s.userid
 WHERE s.dbid=(SELECT oid FROM pg_database WHERE datname=current_database())
 )
 (SELECT jsonb_build_object('scope','role_total','role',role_group,
  'calls',sum(calls),'total_exec_ms',sum(total_exec_time)) AS payload
 FROM classified GROUP BY role_group)
 UNION ALL
 (SELECT jsonb_build_object('scope','statement','role',role_group,'category',category,
  'queryid',queryid::text,'stats_since',min(stats_since),
  'calls',sum(calls),'total_exec_ms',sum(total_exec_time),'rows',sum(rows)) AS payload
 FROM classified GROUP BY role_group,category,queryid
 ORDER BY sum(calls) DESC LIMIT 150)
 $q$,name),false,false,'') END AS doc FROM rel
)
SELECT '03 statement counts by role/category/queryid (top 150)' AS section,t.payload::jsonb AS details
FROM x CROSS JOIN LATERAL XMLTABLE('/table/row' PASSING x.doc COLUMNS payload text PATH 'payload') t;

SELECT '04 safe configuration' AS section,jsonb_build_object('name',name,'value',setting) AS details
FROM pg_settings WHERE name IN ('track_functions','compute_query_id','pg_stat_statements.track',
 'pg_stat_statements.track_utility','pg_stat_statements.track_planning','pg_stat_statements.max',
 'pg_stat_statements.save','log_min_error_statement','log_min_messages','log_statement',
 'log_min_duration_statement','statement_timeout','idle_in_transaction_session_timeout',
 'transaction_timeout','pg_net.batch_size','pg_net.ttl','cron.log_run','cron.log_statement');

-- Only whitelisted non-secret role/database defaults; no full rolconfig,
-- setconfig, db-pre-request body, JWT secrets or connection strings.
SELECT '05 role/database defaults' AS section,jsonb_build_object(
 'role',CASE WHEN r.rolname IN ('authenticator','service_role','authenticated','anon','postgres') THEN r.rolname ELSE 'other_role' END,
 'scope',CASE WHEN s.setdatabase=0 THEN 'all_databases' ELSE 'this_database' END,
 'setting',split_part(v,'=',1),
 'value',CASE WHEN split_part(v,'=',1)='pgrst.db_pre_request' THEN '(configured; value suppressed)'
  WHEN split_part(v,'=',2) ~ '^[0-9a-zA-Z_., -]+$' THEN split_part(v,'=',2) ELSE '(suppressed)' END
) AS details
FROM pg_db_role_setting s LEFT JOIN pg_roles r ON r.oid=s.setrole
CROSS JOIN LATERAL unnest(s.setconfig) v
WHERE (s.setdatabase=0 OR s.setdatabase=(SELECT oid FROM pg_database WHERE datname=current_database()))
 AND split_part(v,'=',1) IN ('pgrst.db_tx_end','pgrst.db_pre_request','statement_timeout',
  'idle_in_transaction_session_timeout','default_transaction_isolation','default_transaction_read_only');

WITH activity AS (
SELECT CASE WHEN usename IN ('service_role','authenticated','anon','postgres','authenticator',
  'supabase_admin','supabase_realtime_admin','supabase_auth_admin','supabase_storage_admin') THEN usename ELSE 'other_role' END AS role_group,
 CASE WHEN application_name ILIKE '%postgrest%' THEN 'postgrest'
  WHEN application_name ILIKE '%realtime%' THEN 'realtime'
  WHEN application_name ILIKE '%cron%' THEN 'cron' ELSE 'other_or_unknown' END AS service,
 CASE WHEN query ILIKE '%revenuecat_apply%' THEN 'revenuecat_apply_candidate'
  WHEN query ILIKE '%set_config%' AND query ILIKE '%request.jwt.claims%' THEN 'request_setup_candidate'
  ELSE 'other_or_unavailable' END AS operation_group,
 state,backend_type,wait_event_type,wait_event,xact_start,query_start,backend_start
 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()
)
SELECT '06 current activity (no query text)' AS section,jsonb_build_object(
 'role',role_group,'service',service,'operation',operation_group,
 'state',state,'backend_type',backend_type,'wait_event_type',wait_event_type,'wait_event',wait_event,
 'connections',count(*),'oldest_transaction_age_s',max(extract(epoch FROM clock_timestamp()-xact_start)),
 'oldest_query_age_s',max(extract(epoch FROM clock_timestamp()-query_start)),
 'oldest_backend_age_s',max(extract(epoch FROM clock_timestamp()-backend_start))
) AS details FROM activity
GROUP BY role_group,service,operation_group,state,backend_type,wait_event_type,wait_event;

-- Function statistics can be empty when track_functions=none, or SQL functions
-- are inlined. They are not a reliable failed-RPC counter.
SELECT '07 function activity' AS section,jsonb_build_object(
 'function',funcname,'calls',calls,'total_ms',total_time,'self_ms',self_time
) AS details FROM pg_stat_user_functions
WHERE funcname ~ '^(revenuecat_|notify_sleep_event$|feeding_reminder_member$|live_activity_end_targets$|supported_plus_scopes$|run_privacy_retention$|run_base_privacy_retention$|complete_account_erasure$)';

WITH x AS (
 SELECT CASE WHEN to_regclass('cron.job') IS NULL THEN NULL ELSE query_to_xml($q$
 SELECT jsonb_build_object('job',case when jobname in ('check-feeding-reminders','sleepy-subscription-maintenance','sleepy-privacy-retention') then jobname else 'other_job' end,
  'active',active,'schedule',case when schedule ~ '^[0-9*/,@a-z -]+$' then schedule else '(suppressed)' end) AS payload
 FROM cron.job$q$,false,false,'') END AS doc
)
SELECT '08 current cron schedules (commands suppressed)' AS section,t.payload::jsonb AS details
FROM x CROSS JOIN LATERAL XMLTABLE('/table/row' PASSING x.doc COLUMNS payload text PATH 'payload') t;

WITH x AS (
 SELECT CASE WHEN to_regclass('cron.job_run_details') IS NULL THEN NULL ELSE query_to_xml($q$
 WITH runs AS (
 SELECT d.jobid,d.start_time,d.end_time,d.status,
  max(coalesce(d.end_time,now())) over(partition by d.jobid order by d.start_time,d.runid rows between unbounded preceding and 1 preceding) AS prior_end
 FROM cron.job_run_details d WHERE d.start_time>=now()-interval '7 days'
 ), labelled AS (
 SELECT r.*,case when j.jobname in ('check-feeding-reminders','sleepy-subscription-maintenance','sleepy-privacy-retention') then j.jobname else 'other_or_deleted_job' end AS job_group
 FROM runs r LEFT JOIN cron.job j ON j.jobid=r.jobid
 )
 SELECT jsonb_build_object('job',job_group,
  'utc_day',date_trunc('day',r.start_time),'status',r.status,'runs',count(*),
  'max_duration_s',max(extract(epoch FROM r.end_time-r.start_time)),
  'overlap_starts',count(*) filter(where r.start_time<r.prior_end)) AS payload
 FROM labelled r
 GROUP BY job_group,date_trunc('day',r.start_time),r.status
 $q$,false,false,'') END AS doc
)
SELECT '09 retained cron runs (not asynchronous HTTP completion)' AS section,t.payload::jsonb AS details
FROM x CROSS JOIN LATERAL XMLTABLE('/table/row' PASSING x.doc COLUMNS payload text PATH 'payload') t;

-- A null stats_reset is NOT proof of a December 2 database-counter start.
-- Missing/evicted failed statements cannot be reconstructed from pgss.
-- Catalog settings do NOT reveal environment-only PostgREST configuration.
-- Cron history can be pruned; zero recorded overlaps does not cover Edge lifetime.
-- Short xact/query ages do not rule out a looping request: internal transaction
-- retries repeatedly start new transactions. Do not terminate anything from
-- this aggregate report. Correlate same-backend error history with support.
COMMIT;
