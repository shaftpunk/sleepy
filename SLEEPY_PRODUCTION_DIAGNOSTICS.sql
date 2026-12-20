-- ============================================================================
-- Sleepy - production database diagnostics (READ-ONLY, aggregate only)
-- ============================================================================
-- How to run: Supabase Dashboard -> SQL Editor -> New query -> paste this whole
-- file -> Run. It is ONE statement and returns one table with the columns
--   section | item | details
-- Export it with "Download CSV" (or copy the results) and share that file.
--
-- What it does NOT do:
--   * no writes, no DDL, no temporary objects, no statistics reset;
--   * no row data from app tables: only catalog metadata, counters, sizes,
--     counts and normalized statement texts (constants replaced by $n);
--   * no names, emails, user/baby/household ids, IP addresses, query
--     parameters, cron commands (they can contain keys) or error messages.
-- Statement texts are limited to SELECT/INSERT/UPDATE/DELETE/WITH, cut to 160
-- characters, and dropped if they contain anything that looks like a secret.
-- Counters (calls, scans) cover the period since the last statistics reset,
-- shown in section 00.
-- Optional extensions (pg_stat_statements, pg_cron) are reported as
-- "not installed" instead of failing.
-- ============================================================================
with
hot(relname) as (values ('sleep'),('sleep_breaks'),('feed'),('diaper_changes'),('settling_attempts'),
  ('household_members'),('baby_households'),('households'),('babies'),('notification_settings'),('push_subscriptions'),
  ('prediction_pilot'),('prediction_outcomes'),('sleep_sound_events'),('native_push_installations')),
pss as (select coalesce(to_regclass('extensions.pg_stat_statements'), to_regclass('public.pg_stat_statements'))::text as rel),
pssi as (select coalesce(to_regclass('extensions.pg_stat_statements_info'), to_regclass('public.pg_stat_statements_info'))::text as rel)
-- Optional extensions are read with query_to_xml (dynamic SQL built from
-- constants only). It is volatile, so CASE never evaluates it when the
-- extension is missing, and the statement still parses without it.
select * from (

-- 00 Context ------------------------------------------------------------------
select '00 context' as section, 'server' as item, jsonb_build_object(
  'postgres_version', current_setting('server_version'),
  'database_size', pg_size_pretty(pg_database_size(current_database())),
  'max_connections', current_setting('max_connections')::int,
  'shared_buffers', current_setting('shared_buffers'),
  'work_mem', current_setting('work_mem'),
  'statement_timeout', current_setting('statement_timeout'),
  'collected_at', now()) as details
union all
select '00 context', 'statistics period', jsonb_build_object(
  'database_stats_reset', (select stats_reset from pg_stat_database where datname = current_database()),
  'pg_stat_statements_reset', case when (select rel from pssi) is null then null else
    (select replace(replace(replace(array_to_string(xpath('/table/row/j/text()', query_to_xml(
      format('select to_jsonb(stats_reset)::text as j from %s', (select rel from pssi)), false, false, '')), ''),
      '&lt;','<'),'&gt;','>'),'&amp;','&')::jsonb) end)
union all
select '00 context', 'extensions', coalesce((select jsonb_object_agg(extname, extversion order by extname) from pg_extension
  where extname in ('pg_stat_statements','pg_cron','pg_net','pgsodium','supabase_vault','pg_graphql')), '{}'::jsonb)

-- 01 Relevant indexes (definitions) ---------------------------------------------
union all
select '01 indexes', t.relname || '.' || i.relname, jsonb_build_object(
  'definition', pg_get_indexdef(i.oid), 'valid', x.indisvalid, 'unique', x.indisunique, 'size', pg_size_pretty(pg_relation_size(i.oid)))
from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class t on t.oid = x.indrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public' and t.relname in (select relname from hot)
union all
select '01 indexes', 'INVALID index (left by a failed CREATE INDEX CONCURRENTLY)', jsonb_build_object('index', n.nspname || '.' || i.relname)
from pg_index x join pg_class i on i.oid = x.indexrelid join pg_namespace n on n.oid = i.relnamespace
where not x.indisvalid

-- 02 Index usage -----------------------------------------------------------------
union all
select '02 index usage', s.relname || '.' || s.indexrelname, jsonb_build_object(
  'idx_scan', s.idx_scan, 'idx_tup_read', s.idx_tup_read, 'idx_tup_fetch', s.idx_tup_fetch,
  'size', pg_size_pretty(pg_relation_size(s.indexrelid)))
from pg_stat_user_indexes s where s.schemaname = 'public' and s.relname in (select relname from hot)

-- 03 Table sizes and approximate rows (whole public schema) --------------------
union all
select '03 tables', c.relname, jsonb_build_object(
  'approx_rows', greatest(c.reltuples, 0)::bigint, 'live_rows_estimate', s.n_live_tup, 'dead_rows_estimate', s.n_dead_tup,
  'total_size', pg_size_pretty(pg_total_relation_size(c.oid)), 'total_bytes', pg_total_relation_size(c.oid),
  'last_autovacuum', s.last_autovacuum, 'last_autoanalyze', s.last_autoanalyze)
from pg_class c join pg_namespace n on n.oid = c.relnamespace left join pg_stat_user_tables s on s.relid = c.oid
where n.nspname = 'public' and c.relkind in ('r','p')

-- 04-06 Most expensive normalized statements, frequency and total time -----------
union all
select '04 statements (top 25 by total time)', 'pg_stat_statements', case when (select rel from pss) is null
  then jsonb_build_object('status', 'pg_stat_statements not installed') else
  (select replace(replace(replace(array_to_string(xpath('/table/row/j/text()', query_to_xml(format($q$
    select coalesce(jsonb_agg(t order by t.total_ms desc), '[]'::jsonb)::text as j from (
      select calls, round(total_exec_time::numeric, 0) as total_ms, round(mean_exec_time::numeric, 2) as mean_ms,
        round(max_exec_time::numeric, 0) as max_ms, rows, shared_blks_read, temp_blks_written,
        left(regexp_replace(query, '\s+', ' ', 'g'), 160) as statement
      from %s
      where query ~* '^\s*(select|with|insert|update|delete)\M'
        and query !~* '(password|secret|token|apikey|api_key|authorization|bearer|service_role_key|jwt_secret)'
      order by total_exec_time desc limit 25) t $q$, (select rel from pss)), false, false, '')), ''),
    '&lt;','<'),'&gt;','>'),'&amp;','&')::jsonb) end
union all
select '05 statement frequency (top 15 by calls)', 'pg_stat_statements', case when (select rel from pss) is null
  then jsonb_build_object('status', 'pg_stat_statements not installed') else
  (select replace(replace(replace(array_to_string(xpath('/table/row/j/text()', query_to_xml(format($q$
    select coalesce(jsonb_agg(t order by t.calls desc), '[]'::jsonb)::text as j from (
      select calls, round(total_exec_time::numeric, 0) as total_ms, round(mean_exec_time::numeric, 2) as mean_ms,
        left(regexp_replace(query, '\s+', ' ', 'g'), 160) as statement
      from %s
      where query ~* '^\s*(select|with|insert|update|delete)\M'
        and query !~* '(password|secret|token|apikey|api_key|authorization|bearer|service_role_key|jwt_secret)'
      order by calls desc limit 15) t $q$, (select rel from pss)), false, false, '')), ''),
    '&lt;','<'),'&gt;','>'),'&amp;','&')::jsonb) end
union all
select '06 total statement time', 'all statements', case when (select rel from pss) is null
  then jsonb_build_object('status', 'pg_stat_statements not installed') else
  (select replace(replace(replace(array_to_string(xpath('/table/row/j/text()', query_to_xml(format($q$
    select jsonb_build_object('statements_tracked', count(*), 'calls', sum(calls), 'total_exec_ms', round(sum(total_exec_time)::numeric, 0),
      'break_trigger_and_short_wakes_ms', round(sum(total_exec_time) filter (where query ~* '(sleep_breaks|short_wakes)')::numeric, 0),
      'entitlement_rpc_ms', round(sum(total_exec_time) filter (where query ~* 'resolve_household_entitlements')::numeric, 0),
      'reminder_queries_ms', round(sum(total_exec_time) filter (where query ~* '(notification_settings|feeding_reminder)')::numeric, 0))::text as j
    from %s $q$, (select rel from pss)), false, false, '')), ''),
    '&lt;','<'),'&gt;','>'),'&amp;','&')::jsonb) end

-- 07 Connections (counts only; no addresses, no query text) ----------------------
union all
select '07 connections', coalesce(a.usename::text, '(background)') || ' / ' || coalesce(a.state, a.backend_type),
  jsonb_build_object('connections', count(*), 'oldest_transaction_seconds', round(max(extract(epoch from now() - a.xact_start))::numeric, 0))
from pg_stat_activity a where a.datname = current_database() or a.datname is null
group by a.usename, coalesce(a.state, a.backend_type)
union all
select '07 connections', 'total vs max_connections', jsonb_build_object('total', (select count(*) from pg_stat_activity),
  'max_connections', current_setting('max_connections')::int)

-- 08 Lock contention --------------------------------------------------------------
union all
select '08 locks', 'waiting now: ' || l.locktype || ' ' || l.mode || coalesce(' on ' || c.relname, ''), jsonb_build_object('waiting', count(*))
from pg_locks l left join pg_class c on c.oid = l.relation where not l.granted
group by l.locktype, l.mode, c.relname
union all
select '08 locks', 'sessions by wait event (now)', coalesce((select jsonb_object_agg(k, n) from (
  select coalesce(wait_event_type, 'none') || ':' || coalesce(wait_event, '-') as k, count(*) as n
  from pg_stat_activity where datname = current_database() group by 1) w), '{}'::jsonb)
union all
select '08 locks', 'since stats reset', (select jsonb_build_object('deadlocks', deadlocks, 'conflicts', conflicts, 'temp_files', temp_files,
  'temp_bytes', pg_size_pretty(temp_bytes), 'rollbacks', xact_rollback, 'commits', xact_commit,
  'cache_hit_ratio', round(blks_hit::numeric / nullif(blks_hit + blks_read, 0), 4))
  from pg_stat_database where datname = current_database())

-- 09 Sequential scans (public tables with the most rows read by seq scans) --------
union all
select '09 sequential scans', s.relname, jsonb_build_object('seq_scan', s.seq_scan, 'seq_tup_read', s.seq_tup_read,
  'idx_scan', s.idx_scan, 'avg_rows_per_seq_scan', s.seq_tup_read / nullif(s.seq_scan, 0), 'n_live_tup', s.n_live_tup)
from pg_stat_user_tables s where s.schemaname = 'public' and s.seq_scan > 0

-- 10 Scheduled jobs (no command text: it may contain keys) ------------------------
union all
select '10 scheduled jobs', 'pg_cron', case when to_regclass('cron.job') is null
  then jsonb_build_object('status', 'pg_cron not installed') else
  (select replace(replace(replace(array_to_string(xpath('/table/row/j/text()', query_to_xml($q$
    select coalesce(jsonb_agg(t order by t.jobid), '[]'::jsonb)::text as j from (
      select j.jobid, j.jobname, j.schedule, j.active,
        j.command ilike '%check-feeding-reminders%' as calls_feeding_reminders,
        j.command ilike '%prune_invalid_breaks%' as calls_prune_invalid_breaks,
        r.runs_7d, r.failed_7d, r.avg_seconds, r.max_seconds, r.overlapping_runs_7d
      from cron.job j
      left join lateral (
        select count(*) as runs_7d, count(*) filter (where d.status <> 'succeeded') as failed_7d,
          round(avg(extract(epoch from d.end_time - d.start_time))::numeric, 2) as avg_seconds,
          round(max(extract(epoch from d.end_time - d.start_time))::numeric, 2) as max_seconds,
          count(*) filter (where d.start_time < d.prev_end) as overlapping_runs_7d
        from (select d0.*, lag(d0.end_time) over (order by d0.start_time) as prev_end
              from cron.job_run_details d0 where d0.jobid = j.jobid and d0.start_time > now() - interval '7 days') d
      ) r on true) t $q$, false, false, '')), ''),
    '&lt;','<'),'&gt;','>'),'&amp;','&')::jsonb) end

-- 11 Interrupted-sleep trigger: current definitions ---------------------------------
union all
select '11 break trigger', 'trigger on public.sleep: ' || tg.tgname, jsonb_build_object('definition', pg_get_triggerdef(tg.oid), 'enabled', tg.tgenabled)
from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'sleep' and not tg.tgisinternal
union all
select '11 break trigger', 'function ' || n.nspname || '.' || p.proname, jsonb_build_object(
  'version', case when p.prosrc ~ 'short_wakes w where w\.sleep_id=b\.sleep_id' then 'today (20261213090000_sleep_breaks)'
                  when p.prosrc ~ 'successor' then 'proposed (20261223091000_incremental_break_invalidation)' else 'unknown - compare definition' end,
  'security_definer', p.prosecdef, 'md5', md5(p.prosrc), 'definition', pg_get_functiondef(p.oid))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where (n.nspname, p.proname) in (('private','invalidate_breaks'), ('public','confirm_break'), ('public','recent_short_wakes'),
  ('public','prune_invalid_breaks'), ('public','due_feeding_reminders'), ('public','claim_feeding_reminders'))
union all
select '11 break trigger', 'sleep_breaks volume', (select jsonb_build_object('breaks', count(*), 'babies_with_breaks', count(distinct baby_id),
  'max_breaks_one_baby', (select max(n) from (select count(*) n from public.sleep_breaks group by baby_id) m))
  from public.sleep_breaks)

-- 12 Realtime publication and reminder workload (counts) ---------------------------
union all
select '12 realtime', 'supabase_realtime publication', coalesce((select jsonb_agg(schemaname || '.' || tablename order by tablename)
  from pg_publication_tables where pubname = 'supabase_realtime'), '[]'::jsonb)
union all
select '12 realtime', 'replica identity', coalesce((select jsonb_object_agg(c.relname, c.relreplident) from pg_class c
  join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in (select relname from hot)), '{}'::jsonb)
union all
select '12 reminders', 'notification_settings', (select jsonb_build_object('enabled', count(*) filter (where feeding_reminder_enabled), 'total', count(*))
  from public.notification_settings)
) diagnostics
order by section, item;
