# Sleepy service-role investigation: Logs Explorer

Prepared 2026-12-20. No production logs were queried by this agent. These queries were checked against the **current official ClickHouse Logs documentation**, not executed against the project's live schema. Old `FROM postgres_logs CROSS JOIN unnest(metadata)` examples are not the current documented interface.

**Priority hypothesis:** affected PostgREST builds can internally retry Sleepy's custom40001 stale apply without a fresh Edge invocation or begin RPC. See the main investigation and [upstream retry fix](https://github.com/PostgREST/postgrest/pull/4222). Large database error/setup counts with few gateway calls are compatible with this mechanism. Run Q7 and confirm the actual historical hosted build; the local CLI cache is not sufficient.

References: [Query logs with SQL](https://supabase.com/docs/guides/observability/advanced-log-filtering), [field reference](https://supabase.com/docs/guides/observability/log-field-reference), [Studio controls](https://supabase.com/docs/guides/observability/logs).

## Execution and privacy

1. Owner opens the **production** project, then Explorer → Run SQL → source **Logs**. Do not use the PostgreSQL SQL Editor for these queries.
2. Set the time range explicitly. Start with December 18, 2026 00:00:00 UTC through December 20 00:00:00 UTC; repeat December 2–17 in daily windows if retained. The SQL below additionally bounds timestamps. Explorer's selected range intersects the SQL range.
3. Run Q0 first. Missing map keys produce missing/empty values; they do not establish zero traffic. If fields differ, stop and compare the field reference. Never print map values, whole events, URLs, JWT claims, query strings, raw query text, IPs, headers or event messages into shared results.
4. Save aggregate results with project alias, UTC range, query number and collection time. Compare CPU warning times with the same UTC axis. Oslo was UTC+1 on these dates. The screenshot's “13:12” timezone is still unverified: search **both 12:12 and 13:12 UTC** until resolved. `timestamp` in the documented query interface is UTC; screenshot display settings can differ.
5. The documented result cap is **1,000 rows**. For per-minute results use six-hour slices (360 bins), and per-second results use ten-minute slices (600 bins). Aggregation counts matching retained events before the result limit; a top-N result is not a complete timeline.

Retention depends on project plan/configuration and the upgrade date. Verify the oldest retained event per source with Q0; upgrading does not establish that expired history was recovered. Logging can omit internal service connections, truncate messages and lack correlation IDs. No uniform sampling rate is assumed. A zero count means no matching **retained logged events**, not proof no operations occurred. Do not add counts from gateway, function invocation, console and database logs as if they were separate requests.

## Q0: availability, time coverage and field discovery

```sql
select source, count() as retained_events,
       min(timestamp) as first_utc, max(timestamp) as last_utc
from logs
where timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
  and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
group by source order by source limit 100;
```

```sql
select source, arrayJoin(mapKeys(log_attributes)) as field_name, count() as events
from logs
where source in ('edge_logs','postgres_logs','postgrest_logs','function_edge_logs','function_logs')
  and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
  and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
group by source, field_name order by source, events desc limit 1000;
```

Inspect field **names only**. In current docs gateway paths use `request.path`, function invocation paths use `request.pathname`; these are different keys. HTTP status is `response.status_code`; PostgreSQL SQLSTATE is `parsed.sql_state_code`. Numeric fields are stored as strings. Missing HTTP status must remain “missing”, not success or a measured status 0.

## Q1: API requests by sanitized endpoint, method and status

```sql
with api as (
 select log_attributes['request.path'] as p,
        log_attributes['request.method'] as method,
        if(empty(log_attributes['response.status_code']), 'missing',
           log_attributes['response.status_code']) as status
 from logs where source='edge_logs'
   and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
   and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
), safe as (
 select multiIf(
   match(p,'^/rest/v1/rpc/revenuecat_[a-z_]+([?]|$)'),
     extract(p,'^/rest/v1/rpc/revenuecat_[a-z_]+'),
   has(['/rest/v1/sleep','/rest/v1/feed','/rest/v1/diaper_changes',
        '/rest/v1/households','/rest/v1/household_members','/rest/v1/baby_households',
        '/rest/v1/notification_settings','/rest/v1/short_wakes',
        '/rest/v1/rpc/resolve_household_entitlements','/auth/v1/user'],splitByChar('?',p)[1]),
     splitByChar('?',p)[1], 'other_or_missing') as endpoint,
   method,status from api
)
select endpoint,method,status,count() as requests
from safe group by endpoint,method,status order by requests desc limit 500;
```

This allows only known static route names and RevenueCat RPC names. It deliberately merges other routes; expand with **known static names**, never dynamic customer paths. OPTIONS are shown separately. For status-only totals:

```sql
select if(empty(log_attributes['response.status_code']),'missing',
          log_attributes['response.status_code']) as status, count() as requests
from logs where source='edge_logs'
  and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
  and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
group by status order by requests desc limit 100;
```

## Q2: per-minute spikes and failures

Change the six-hour window sequentially to cover both days. Do not silently treat the first 1,000 minutes of a two-day query as complete coverage.

```sql
select toStartOfMinute(timestamp) as minute_utc,
 count() as gateway_requests,
 countIf(log_attributes['request.method']='OPTIONS') as options,
 countIf(toInt32OrZero(log_attributes['response.status_code'])>=400) as http_failures,
 countIf(empty(log_attributes['response.status_code'])) as missing_status
from logs where source='edge_logs'
 and timestamp >= toDateTime('2026-12-19 12:00:00','UTC')
 and timestamp < toDateTime('2026-12-19 18:00:00','UTC')
group by minute_utc order by minute_utc limit 1000;
```

For repeated requests to identical static RPC endpoints, use Q1's `api`/`safe` CTEs, add `toStartOfMinute(timestamp) as minute_utc` to `api`, carry it through `safe`, then group by `minute_utc,endpoint,method,status` over a ten-minute window. Identical endpoint does **not** establish identical parameters/caller. Conversely, a single gateway RPC can cause many internal transaction attempts on an affected build. A standalone targeted query follows:

```sql
select toStartOfMinute(timestamp) as minute_utc,
 extract(log_attributes['request.path'],'^/rest/v1/rpc/revenuecat_[a-z_]+') as endpoint,
 log_attributes['response.status_code'] as status,count() as requests
from logs where source='edge_logs'
 and match(log_attributes['request.path'],'^/rest/v1/rpc/revenuecat_[a-z_]+([?]|$)')
 and timestamp >= toDateTime('2026-12-19 13:10:00','UTC')
 and timestamp < toDateTime('2026-12-19 13:20:00','UTC')
group by minute_utc,endpoint,status order by minute_utc,requests desc limit 1000;
```

## Q3: Edge invocation frequency, status and deployment version

```sql
select toStartOfHour(timestamp) as hour_utc,
 if(has(['/functions/v1/subscription-maintenance','/functions/v1/subscription-reconcile',
         '/functions/v1/revenuecat-webhook','/functions/v1/check-feeding-reminders',
         '/functions/v1/sleep-notify','/functions/v1/sound-monitor-status',
         '/functions/v1/family-message','/functions/v1/send-push',
         '/functions/v1/send-native-push','/functions/v1/apple-account-erasure'],
        log_attributes['request.pathname']),
    log_attributes['request.pathname'],'other_or_missing') as function_route,
 log_attributes['version'] as version,
 if(empty(log_attributes['response.status_code']),'missing',
    log_attributes['response.status_code']) as status,
 count() as invocation_log_entries
from logs where source='function_edge_logs'
 and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
 and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
group by hour_utc,function_route,version,status
order by hour_utc,invocation_log_entries desc limit 1000;
```

If the result reaches 1,000 rows, partition by day/function. For suspected once-per-second maintenance, change to `toStartOfSecond(timestamp)` and filter one function over ten minutes; inspect counts rather than a paginated list of messages. Console entries are not invocation counts. Current handler diagnostics can distinguish RPC failures, but no schema for parsing their JSON string is assumed here. An HTTP 503 is not automatically a logged runtime exception; zero “Edge errors” does not prove all handlers returned success.

## Q4: PostgreSQL failures by SQLSTATE and database connection identity

```sql
select toStartOfHour(timestamp) as hour_utc,
 if(empty(log_attributes['parsed.sql_state_code']),'missing',
    log_attributes['parsed.sql_state_code']) as sqlstate,
 if(log_attributes['parsed.user_name'] in ('authenticator','service_role','postgres',
      'supabase_admin','supabase_realtime_admin','authenticated','anon'),
    log_attributes['parsed.user_name'],'other_or_missing') as role_group,
 count() as error_log_entries
from logs where source='postgres_logs'
 and log_attributes['parsed.error_severity'] in ('ERROR','FATAL','PANIC')
 and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
 and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
group by hour_utc,sqlstate,role_group order by hour_utc,error_log_entries desc limit 1000;
```

Split hourly bins further when capped. Reconcile 40001 separately from 53000, 57014, 42501, 42883, class 23 constraints, and other states. `parsed.user_name` can be the connection login (e.g. authenticator); it need not equal pg_stat_statements.userid after SET ROLE. Do not label all 40001 as “Stale reconciliation”: serialization failures share that state.

## Q5: exact stale-message frequency and failed privileged RPC candidates

```sql
select toStartOfSecond(timestamp) as second_utc,
 countIf(positionCaseInsensitive(event_message,'Stale reconciliation')>0) as stale_entries,
 countIf(log_attributes['parsed.sql_state_code']='40001') as all_40001,
 countIf(log_attributes['parsed.sql_state_code']='53000') as all_53000
from logs where source='postgres_logs'
 and log_attributes['parsed.error_severity']='ERROR'
 and timestamp >= toDateTime('2026-12-19 13:10:00','UTC')
 and timestamp < toDateTime('2026-12-19 13:20:00','UTC')
group by second_utc order by second_utc limit 1000;
```

Repeat shifted one hour earlier until screenshot timezone is established. For all-day counts use hourly bins.

```sql
select toStartOfHour(timestamp) as hour_utc,
 multiIf(positionCaseInsensitive(concat(event_message,log_attributes['parsed.query']), 'revenuecat_apply')>0,'revenuecat_apply',
         positionCaseInsensitive(concat(event_message,log_attributes['parsed.query']), 'revenuecat_begin')>0,'revenuecat_begin',
         positionCaseInsensitive(concat(event_message,log_attributes['parsed.query']), 'revenuecat_')>0,'other_revenuecat',
         positionCaseInsensitive(event_message,'Stale reconciliation')>0,'stale_without_named_rpc',
         'other') as rpc_category,
 log_attributes['parsed.sql_state_code'] as sqlstate,count() as error_log_entries
from logs where source='postgres_logs'
 and log_attributes['parsed.error_severity']='ERROR'
 and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
 and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
group by hour_utc,rpc_category,sqlstate order by hour_utc,error_log_entries desc limit 1000;
```

The query uses text internally for classification but returns none. These are **candidate** privileged RPC failures based on source code grants, not proof of caller identity. Compare with Q1 RPC statuses, Q3 function versions and existing sanitized `postgres_code` diagnostic aggregates. Logs may emit several lines for a single failure. Counts are entries until request/session correlation establishes deduplication.

## Q6: administrative/platform indicators without attribution overreach

```sql
select toStartOfHour(timestamp) as hour_utc,
 if(log_attributes['parsed.user_name'] in ('postgres','authenticator','service_role',
      'supabase_admin','supabase_realtime_admin','supabase_auth_admin','supabase_storage_admin'),
    log_attributes['parsed.user_name'],'other_or_missing') as role_group,
 multiIf(positionCaseInsensitive(log_attributes['parsed.application_name'],'postgrest')>0,'postgrest',
         positionCaseInsensitive(log_attributes['parsed.application_name'],'realtime')>0,'realtime',
         positionCaseInsensitive(log_attributes['parsed.application_name'],'cron')>0,'cron',
         positionCaseInsensitive(log_attributes['parsed.application_name'],'supavisor')>0,'supavisor',
         'other_or_missing') as application_group,
 log_attributes['parsed.backend_type'] as backend_type,count() as entries
from logs where source='postgres_logs'
 and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
 and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
group by hour_utc,role_group,application_group,backend_type order by entries desc limit 1000;
```

Application labels are hints, not authenticated origin. Successful SQL Editor actions may not be logged. Internal service connection logging is incomplete by design. Review existing organization audit/deployment history manually for configuration changes, SQL Editor activity, integrations, test automation and historical function versions; do not assume project PostgreSQL logs include organization audit events. Do not export actor identities. Ask Supabase support for internal attribution if retained gateway traffic is far below setup-statement deltas over the **same** interval.

## Q7: repeated stale errors on the same backend/session

This uses documented `parsed.process_id` and `parsed.session_id` fields **only if present in Q0**. It emits an opaque backend/session fingerprint, not connection addresses, users or queries. Backend IDs are operational identifiers, not customer identities; preserve the private mapping only with the owner/support if needed. Missing session/process values are not a valid common identity and are excluded/count separately below.

```sql
select toStartOfMinute(timestamp) as minute_utc,
 toString(cityHash64(concat(log_attributes['parsed.session_id'], ':',
                          log_attributes['parsed.process_id']))) as backend_session_fingerprint,
 count() as stale_error_entries,
 min(timestamp) as first_utc,max(timestamp) as last_utc
from logs where source='postgres_logs'
 and log_attributes['parsed.sql_state_code']='40001'
 and positionCaseInsensitive(event_message,'Stale reconciliation')>0
 and notEmpty(log_attributes['parsed.session_id'])
 and notEmpty(log_attributes['parsed.process_id'])
 and timestamp >= toDateTime('2026-12-19 13:10:00','UTC')
 and timestamp < toDateTime('2026-12-19 13:20:00','UTC')
group by minute_utc,backend_session_fingerprint
order by stale_error_entries desc limit 1000;
```

```sql
select count() as stale_entries,
 countIf(empty(log_attributes['parsed.process_id'])) as missing_process,
 countIf(empty(log_attributes['parsed.session_id'])) as missing_session
from logs where source='postgres_logs'
 and log_attributes['parsed.sql_state_code']='40001'
 and positionCaseInsensitive(event_message,'Stale reconciliation')>0
 and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
 and timestamp < toDateTime('2026-12-20 00:00:00','UTC');
```

Repeat the ten-minute query at12:10UTC as the alternative display timezone. Then expand using hourly bins across retained history. Concentrated repeated stale errors on one session, high setup/rollback deltas and few independent apply HTTP requests strongly support internal replay. A pooled backend can also serve many separate requests: fingerprint reuse **alone does not prove replay**. Ask support to correlate the actual RPC/backend and served PostgREST build. If available, privately match existing request/trace identifiers locally; do not assume they are populated or export them.

To check version hints already present in retained PostgREST logs without printing messages:

```sql
select toStartOfDay(timestamp) as day_utc,
 extract(event_message,'[Pp]ostgREST[ /v]*([0-9]+[.][0-9]+([.][0-9]+)?)') as version_hint,
 count() as matching_entries
from logs where source='postgrest_logs'
 and match(event_message,'[Pp]ostgREST[ /v]*[0-9]+[.][0-9]+')
 and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
 and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
group by day_utc,version_hint order by day_utc limit 100;
```

This parses an optional text hint, **not a guaranteed startup schema or authoritative deployment version**. No result is not evidence of a patched build. Obtain actual build/version and restart/upgrade UTC times from dashboard/support. A compute upgrade/restart could stop an old loop but would not fix its future trigger; whether that occurred here is unknown.

## Interpretation and requested evidence package

Return Q0 coverage/key inventory, Q1 endpoint/status totals, Q2 timelines around CPU alerts, Q3 maintenance/reconcile/webhook invocation/version counts, Q4 SQLSTATE distribution, Q5 stale cadence in both timezone candidates, Q6 service hints and **Q7 same-backend repetition/version hints**. Pair with two fresh runs of the read-only SQL, actual PostgREST build/patch and restart history, compute size and UTC CPU user/system/iowait charts. No API key, token, password, raw event or customer identifier is needed.

The first high-volume interval is more useful than another cumulative total. Confirm source retention before interpreting missing December 2 activity. No log query can recover already expired data or prove an unlogged internal component did not execute SQL.
