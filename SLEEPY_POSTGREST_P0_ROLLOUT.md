# Sleepy independent P0 rollout — approval required

Prepared2026-12-20. **Proposal only; none of these production actions has been executed.** This plan does not approve deployment, termination, restart, infrastructure upgrade, key rotation, web release or App Store changes. Build56 remains submitted as-is.

## Scope and order

1. Read-only live preflight, artifact isolation and authorization review.
2. Deploy backward-compatible Edge runtime to **subscription-reconcile, subscription-maintenance and revenuecat-webhook**, preserving existing configuration/authentication/secrets.
3. Verify all three functions are ACTIVE with expected versions, and inspect failures safely.
4. Apply **only** proposed migration `20261223080000_revenuecat_stale_conflict.sql` as a forward versioned migration.
5. Verify installed guard/ACL/metadata and monitor same-window setup/rollback/error/CPU/inbox indicators. Investigate any previously running loop separately; function replacement alone may not stop it.

Edge-first keeps both old and new DB contracts compatible. Old DB + new Edge still has the database40001 risk until step4. New DB + old Edge fails closed but maps stale PT409 to503, so a partial rollout is survivable rather than the desired final state. No app update, Vercel deployment or new iOS build is needed.

## Exact deployment surface

The **only source change** is four added lines in `supabase/functions/_shared/subscriptionRuntime.ts`, recognizing exact PT409/message and keeping the existing error body. Deploy these three existing entrypoints because they import that shared runtime:

- `supabase/functions/subscription-reconcile/index.ts`
- `supabase/functions/subscription-maintenance/index.ts`
- `supabase/functions/revenuecat-webhook/index.ts`

Their code and transitive dependencies otherwise come from the approved deployed baseline, not the dirty application tree. The repository's existing config has `verify_jwt=false` for these handlers because authentication is performed inside each handler. **Preserve the actual live settings after checking them**; do not use this hotfix to change JWT settings, entrypoints, secrets or service credentials.

Migration source: `supabase/proposed/p0/20261223080000_revenuecat_stale_conflict.sql`. It is outside `supabase/migrations` deliberately. The rollout staging export places **only this file** into its migrations folder after approval. Do not deploy the entire `supabase/proposed` tree or the pre-existing untracked admin migration. No other Edge Function is in scope.

Diagnostics, tests and reports are local review artifacts and are not deployed application code.

## Isolate the artifact without touching the working tree

Use a new scratch export of approved baseline `a4c73ae57536413d0021845132fdaef62a0dd376` (or another explicitly reviewed deployed baseline), using `git archive`. Do not make a commit, checkout/reset/restore or stage the working tree. Copy only the reviewed four-line runtime change and the P0 migration into that export. Compare the exported file with the baseline; source diff must be those four lines, and migration diff must be one new file.

The export must exclude all local application/API optimizations, existing `supabase/proposed` optimization SQL/functions, untracked admin migration and unrelated design/experiment files. Run tests from the review tree as documented; no build artifacts are needed for this server-only hotfix. Keep deployment identities and secrets in existing operator tooling; never print them in logs/reports.

For a later authorized operator, the deployment command shape is:

```text
supabase link --project-ref <verified-production-ref>
supabase functions deploy subscription-reconcile --project-ref <verified-production-ref>
supabase functions deploy subscription-maintenance --project-ref <verified-production-ref>
supabase functions deploy revenuecat-webhook --project-ref <verified-production-ref>
supabase db push --dry-run
```

Run from the isolated export with verified project linking/configuration. Do not link or deploy from this dirty workspace. Dry run must show **only20261223080000**; if anything else is pending, stop and resolve that difference. After the separate deployment approval and live preflight, the actual migration command in that same scratch export is `supabase db push`. These commands are instructions, not evidence of execution. If the installed CLI differs, review its local help before any connection and preserve the existing approved release workflow.

## Pre-deployment checks, read only

1. Confirm project identity/region, branch/ref and actual deployed Edge versions. Record existing `verify_jwt`, secrets **names only**, and handler auth paths. Verify deployed source baseline; old deployment source is not inferred just from HEAD.
2. Confirm backup/recovery status and the migration ledger. Ensure `public.revenuecat_apply(uuid,text,text,bigint,jsonb,uuid,text)` exists; record body hash privately, owner, SECURITY DEFINER, config, volatility, defaults and ACL. Do not export raw definitions; they may include sensitive text in other functions. Coordinate an exclusive function-deployment window to avoid simultaneous edits.
3. Run `SLEEPY_POSTGREST_ACTIVE_SESSION_DIAGNOSTICS.sql` as a whole. Run `SLEEPY_SERVICE_ROLE_DIAGNOSTICS.sql` twice5–15min apart for reset-aligned role/category/transaction deltas. Short sessions/transactions are not proof that no internal retries exist.
4. Confirm the installed guard is the expected legacy40001 statement (or already exactly safePT409). Any unexpected definition requires review; do not remove migration preconditions to force it through.
5. Save current inbox aggregates (counts by status/age, not customer IDs/payloads), Edge invocation/status counts, CPU user/system/iowait and alert times on UTC. Record any current loop candidate PID/backend start privately for support.
6. Verify that production verification will not invoke the old stale RPC as a negative control. **Never test40001 retry behavior against production.** Local direct-PG tests already established the old code, and the real affected PostgREST test exercised only the patched error.

Example safe metadata preflight, owner-run only:

```sql
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout='10s';
SELECT md5(prosrc) AS body_hash,prosecdef,provolatile,
       proowner::regrole::text AS function_owner,
       (proconfig @> ARRAY['search_path=""']) AS empty_search_path,
       has_function_privilege('anon',oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role',oid,'EXECUTE') AS service_execute
FROM pg_proc
WHERE oid=to_regprocedure('public.revenuecat_apply(uuid,text,text,bigint,jsonb,uuid,text)');
COMMIT;
```

## Hosted PostgREST version — exact read-only instructions

PostgreSQL is the database engine; `SELECT version()`/`SHOW server_version` do **not** identify the Data API server.

Preferred: use the sanitized `postgrest_version_hint` column in the active-session script. It extracts only a numeric PostgREST version from `application_name`; the connection role normally shows `authenticator`. An empty hint may mean an override, missing permissions or a service without that label, not a patched version.

[Supabase connection guidance](https://supabase.com/docs/guides/database/connection-management) identifies authenticator as the Data API role. [PostgREST connection-pool guidance](https://docs.postgrest.org/en/stable/references/connection_pool.html) documents its version-bearing application name. [PostgREST version guidance](https://postgrest.org/en/v11/references/admin.html) also describes the Server response header and startup logs. Gateway/CDN headers can hide the origin version.

Read existing successful Data API response headers in the browser's Network panel without issuing a mutation, or inspect existing PostgREST startup logs. Record a `postgrest/<version>` hint if present; a generic CDN `Server` header gives no Data API version. Avoid copying Authorization, apikey, cookies or full request URLs.

Historical December18–19 version: owner uses the current Logs Explorer interface (Explorer→Run SQL→Logs, explicit UTC range), with this aggregate query checked against the official current ClickHouse interface:

```sql
select toStartOfDay(timestamp) as utc_day,
 extract(event_message,'[Pp]ostgREST[ /v]*([0-9]+[.][0-9]+([.][0-9]+)?)') as version_hint,
 count() as entries
from logs where source='postgrest_logs'
 and match(event_message,'[Pp]ostgREST[ /v]*[0-9]+[.][0-9]+')
 and timestamp >= toDateTime('2026-12-18 00:00:00','UTC')
 and timestamp < toDateTime('2026-12-20 00:00:00','UTC')
group by utc_day,version_hint order by utc_day limit 100;
```

Confirm retained source/field coverage using `SLEEPY_LOGS_EXPLORER_QUERIES.md` Q0. No hint is not evidence of no old deployment. Ask Supabase support for the actual hosted build/patch during that period and now, plus restart/replacement events. Local `.temp/rest-version=v14.5` datedAugust31 is only a stale local hint. The current Supabase advisory's fixed-version prose differs from upstream16.0's no-retry implementation; support must clarify the actual hosted patch. **Do not upgrade infrastructure as part of this plan.** The business-error fix need not wait for historical version recovery.

## Exact migration SQL

This is identical to the separately versioned proposed file. It reads the installed definition, changes one exact guard and preserves the remainder. No full historical function body is reinstalled.

```sql
-- P0 ONLY. Proposed forward migration; not applied to production.
-- Keep outside the automatic migrations directory until separately approved.
-- Patch only the deterministic business conflict, never engine serialization errors.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';

DO $p0$
DECLARE
  target regprocedure := 'public.revenuecat_apply(uuid,text,text,bigint,jsonb,uuid,text)'::regprocedure;
  definition text;
  legacy_guard constant text := 'if not found or a.revision<>p_revision then raise exception ''Stale reconciliation'' using errcode=''40001''; end if;';
  safe_guard constant text := 'if not found or a.revision<>p_revision then RAISE SQLSTATE ''PT409'' USING MESSAGE = ''Stale reconciliation''; end if;';
BEGIN
  -- pg_get_functiondef retains the existing signature, body, SECURITY DEFINER,
  -- volatility and configuration. CREATE OR REPLACE retains owner and grants.
  -- Do not replace a historical copy of the rest of the business logic.
  SELECT pg_get_functiondef(target) INTO STRICT definition;
  IF strpos(definition, legacy_guard) = 0 THEN
    IF (length(definition) - length(replace(definition, safe_guard, ''))) / length(safe_guard) = 1 THEN
      RETURN; -- Already patched, without restoring the unsafe exception.
    END IF;
    RAISE EXCEPTION 'P0 precondition failed: expected revenuecat_apply revision guard not found';
  END IF;
  IF (length(definition) - length(replace(definition, legacy_guard, ''))) / length(legacy_guard) <> 1
     OR strpos(definition, safe_guard) <> 0 THEN
    RAISE EXCEPTION 'P0 precondition failed: ambiguous revenuecat_apply revision guard';
  END IF;
  EXECUTE replace(definition, legacy_guard, safe_guard);
END
$p0$;

COMMIT;
```

No schema-cache reload is expected for an unchanged signature/body-only replacement. Verify actual response behavior from approved synthetic testing and passive production telemetry rather than introducing an unrelated cache/reset operation. Existing cached/in-flight request behavior is why active-session observation remains necessary.

## Verification after each step

After Edge deployment: record all three new versions, confirm ACTIVE status and unchanged auth/secrets/config. Monitor401/403/503 and structured subscription diagnostics for unexpected changes. Old DB errors remain unsafe until the DB guard changes, so complete the planned sequence promptly; do not declare P0 fixed from Edge-only deployment.

After migration:

- Ledger contains exactly the P0 version added in this release. Active-session script reports PT409 and unchanged authorization/SECURITY DEFINER/search path. Compare preflight owner/config/defaults/ACL metadata.
- New function body hash differs as expected. A controlled private definition diff must be exactly the guard replacement; no raw function definition is attached to shared diagnostics.
- Observe real traffic passively: valid reconciliation success, PT409 diagnostic failures returning generic409 at Edge, no new custom40001 “Stale reconciliation” from new calls, no unanticipated503 surge, inbox progressing and no entitlement/ownership anomalies. Do not replay real purchases, mutate customer data or send fake production webhooks for this check.
- Counter observations before/after5–15min and after1h must use matching reset identities/role/category/queryid periods; monitor next hourly maintenance invocation and24h of normal activity. No active users means absence of errors alone does not exercise the contract.
- Check backend candidates and logs for **previously running**40001 loops. A continuing old loop does not automatically mean the new function is wrong; preserve evidence and request targeted containment approval.

The isolated real PostgREST14.5 test already proves HTTP409/PT409, valid200 response and one transaction attempt per request on this error. Hosted smoke testing that requires a synthetic household/account must be separately approved and isolated from customer state; no production write fixture is authorized here.

## Compatibility, availability and risk

| State | Behavior |
|---|---|
| New Edge + old DB | Legacy handling preserved; DB retry risk still present |
| New Edge + new DB + build56 | Intended409/body preserved; valid subscription behavior unchanged |
| Old Edge + new DB | Valid flows unchanged; stale fails closed as503 until Edge is updated |
| New DB/Edge + future57 or shared Android TS | Same unchanged error protocol; native Android device behavior not tested |

Expected application downtime: **none planned**. Edge replacement and a short function DDL transaction are designed for an online rollout. Existing requests can see transient errors; DDL lock acquisition is bounded by2s and migration execution by15s, so these are limits, not an observed duration/SLA. In-flight old retry workers may survive until separately stopped. No purchase charge, funding row, entitlement policy, household ACL or RLS rule is changed.

Main risks: unrecognized live function formatting/drift causes a safe abort; partial Edge rollout can temporarily produce503 on PT409; old worker continuation needs separate response; existing background retry/concurrency behavior can still defer activation. The live preflight and actual deployment/monitoring remain required even with local tests passing.

## Safe rollback / forward recovery

**Never restore the custom40001 business exception as rollback.** There is no unsafe down migration in this package.

- Before successful migration: a precondition/lock error rolls back the attempted DDL and leaves existing behavior unchanged. That means the original hazard is still unresolved; stop expanded rollout and review the definition, do not bypass the guard.
- After successful migration: retain PT409 and revision rejection. If an unrelated issue requires a different function revision, prepare a reviewed **new forward migration** preserving the safe error contract and security checks. Do not apply an old full function definition containing40001.
- Prefer keeping the additive Edge compatibility branch. If forced to revert Edge alone to the previous runtime, document the safe503 stale fallback, preserve DB PT409 and monitor bounded retries until a forward Edge correction. This is degraded compatibility, not removal of the database fix.
- Existing data needs no rollback because this migration performs no funding/household/customer writes. Do not “repair” a pending subscription by granting access, modifying ownership or consuming an intent manually.

## Active loops: correlation and emergency instructions for separate approval

The diagnostic file returns PID, backend start, sanitized connection role/operation, state, transaction/query ages and waits without raw SQL. Match PostgreSQL log `parsed.process_id` to that PID **and** session start/backend start. PIDs can be reused; one pooled backend can serve many unrelated requests. Repeated exact stale errors on the same session plus high setup/rollback deltas and few independent RPC requests support internal replay; a single matching row does not establish it. Query/transaction ages can remain short because every retry starts a new transaction.

Owner-run Logs Explorer example (replace the quoted PID placeholder; select the correct explicit UTC range):

```sql
select log_attributes['parsed.process_id'] as backend_pid,
       log_attributes['parsed.session_start_time'] as session_started,
       min(timestamp) as first_utc,max(timestamp) as last_utc,
       count() as stale_error_entries
from logs where source='postgres_logs'
 and log_attributes['parsed.process_id']='REPLACE_WITH_CONFIRMED_PID'
 and log_attributes['parsed.sql_state_code']='40001'
 and positionCaseInsensitive(event_message,'Stale reconciliation')>0
 and timestamp >= toDateTime('2026-12-19 12:00:00','UTC')
 and timestamp < toDateTime('2026-12-19 14:00:00','UTC')
group by backend_pid,session_started limit 100;
```

Verify fields first with Q0; message text is used only inside classification, never returned. Retention, field omissions and log aggregation can prevent confirmation. Check both timezone interpretations of the earlier13:12 screenshot until its display timezone is known.

If a loop is confirmed:

1. Capture safe counter/log/session evidence, exact PID+backend start and ownership of the affected RPC. Confirm P0 is installed or arrange the approved correction before normal background work resumes.
2. Prepare a **specific separate approval request** naming that backend, evidence, expected impact (one in-flight request fails and pool reconnects), and verification steps. Do not terminate every authenticator/service-role backend or an uncorrelated session.
3. After separate approval, an authorized operator/support may terminate the **confirmed** backend. If targeted action is unavailable, a project restart is a broader alternative requiring its own explicit approval and availability plan. No termination/restart command is embedded in the diagnostic file or executed here.
4. Re-run safe diagnostics in fresh transactions, verify that session ended, rollback/setup churn subsided and no replacement loop appears. Observe pending purchase/webhook convergence through normal approved flows; do not replay charges or overwrite funding.
5. Record intervention/UTC times and any transient failures. Leave statistics intact. A kill/restart without safe business-error contract can merely defer recurrence.

Application-side cancellation/circuit breakers cannot be assumed to stop a server-side retry already in flight. A fast repeating statement can also outlive a per-statement timeout. These are reasons for precise attribution and separately approved containment, not automatic destructive recovery.

## Separate subscription-hardening implementation plan

Do not add these architectural changes to the P0 migration:

| Priority | Design / correctness requirements | Verification before approval |
|---|---|---|
|1 | Per-user durable reconciliation coordination with lease owner/expiry and fencing; interactive work priority, with stale rejection preserved | Multiple devices, lease expiry, crashed workers, interactive purchase/restore overtaking background work, no stale overwrite |
|2 | Atomic webhook claim/lease (including duplicate delivery), immutable event identity and durable attempt count increment on **every** processing attempt | Two workers claim simultaneously; exactly one active owner; crash recovery; processed events stay terminal |
|3 | Bounded automatic attempts with `next_attempt_at`, exponential backoff+jitter and overall elapsed budget | Provider429/5xx/timeouts, superseded results and repeated failures cannot cause immediate hot loops or infinite automatic work |
|4 | Dead-letter/deferred state with alerting and operator replay policy; do not lose purchased proof or mark unverified work processed | Retry exhaustion, recovered provider, preserved audit/proof, safe replay with fresh begin/snapshot |
|5 | Maintenance job lease, bounded batches and total time/concurrency budget; monitor HTTP dispatch separately from actual completion | Overlapping cron/manual runs, pg_net timeout, function restart and partial batch progress |
|6 | Observable interactive priority and purchase recovery, preserving legitimate ownership conflicts | Pending purchase UI, Refresh/Restore, background starvation bounds, no second charge or unauthorized Plus |

Schema/API proposals require separate review. Busy/deferred background work should not advance revisions unnecessarily. Backoff must not reuse a stale apply revision forever; it should start a coordinated fresh reconciliation when eligible. Metrics use low-cardinality stage/outcome/retry-age/SQLSTATE/version, not customer identities. Any proposed runtime/error code must be checked against the hosted dependency retry behavior.

## Approval decision

The local P0 package is ready for **deployment approval**, conditional on the live read-only preflight and isolated artifact review. Approve only the three Edge deployments and this one forward migration, with monitoring; do not infer approval for termination/restart, performance rollout, broader hardening or App Store changes. Production remains unmodified.
