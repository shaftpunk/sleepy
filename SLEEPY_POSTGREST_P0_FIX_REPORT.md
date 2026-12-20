# Sleepy P0: non-retryable stale reconciliation

Prepared locally on 2026-12-20, `main` at `a4c73ae57536413d0021845132fdaef62a0dd376`. No production SQL, deployments, termination, restart, infrastructure upgrade, credential rotation, commit, push or App Store action occurred.

## Result

The minimal fix is implemented and verified locally, including **real isolated PostgREST 14.5**. The proposed migration preserves the exact revision condition and replaces only its deterministic business-conflict exception with:

```sql
RAISE SQLSTATE 'PT409' USING MESSAGE = 'Stale reconciliation';
```

The Edge runtime recognizes **both code `PT409` and exact message `Stale reconciliation`**, returning the existing public HTTP409 body `{"error":"subscription_operation_unavailable"}`. The existing legacy40001 mapping remains for transition. There is no new client error type, success response, retry loop, premium grant, receipt handling or ownership rule.

Seven stale requests through the actual affected-version PostgREST binary produced **seven rollbacks**. Those seven requests plus one valid request produced **eight service-role setup executions**. Every stale response was HTTP409/PT409. Both Edge-pinned supabase-js2.57.4 and installed shared SDK2.112.4 preserved that code/status. This establishes the new contract on that isolated binary, not the hosted production version or historical incident attribution.

## Precisely what changed

| File | Change |
|---|---|
| `supabase/proposed/p0/20261223080000_revenuecat_stale_conflict.sql` | Separate forward migration, intentionally outside automatic migrations. Rewrites one exact guarded statement in the installed function definition. |
| `supabase/functions/_shared/subscriptionRuntime.ts:17–20` | Four added lines: exact PT409/message match maps to the existing generic409 response. |
| `tests/postgrest-p0.test.cjs` | Focused compatibility, metadata, drift, concurrency/state, diagnostics and real PostgREST/SDK tests. |
| `SLEEPY_POSTGREST_ACTIVE_SESSION_DIAGNOSTICS.sql` | Read-only PID/session/wait/operation/version-hint and installed-contract diagnostics. |
| This report and `SLEEPY_POSTGREST_P0_ROLLOUT.md` | Inventory, evidence, limits, independent deployment/recovery plan and future hardening plan. |

No historical applied migration changed. The new migration uses `pg_get_functiondef` and replaces the **entire exact revision guard statement**, preserving all other current function text. It aborts on a missing/ambiguous guard and is idempotent when the exact safe guard is already installed. This avoids reinstalling a historical copy of subscription logic. `CREATE OR REPLACE FUNCTION` preserves the function identity, owner and privileges. Test comparisons verified identical body text except that statement, SECURITY DEFINER, volatility, configuration, owner, ACL and default arguments.

The migration has a2s lock timeout and15s statement timeout, one transaction and no data/schema/permission changes beyond function code. It does not catch or transform genuine engine serialization/deadlock errors. No existing exception handling in the function is broadened. Its version precedes the separate proposed performance migrations on December23; the hotfix is independently staged and reviewed.

## Error propagation and compatibility

1. PostgreSQL rejects missing/currently stale account revision at the same place, before purchase-intent consumption or funding mutation. SQLSTATE changes; rejection and transaction rollback do not.
2. PostgREST14.5 maps PT409 to HTTP409 and preserves `code`, `message`, `details`, `hint`; it does not enter the40001 retry path for PT409. Actual bounded HTTP tests verified this.
3. The pinned Edge Supabase client returns the structured error. `subscriptionRuntime.ts` matches exact code/message and throws the pre-existing generic `SubscriptionError(409,...)`.
4. `subscriptionHandlers.ts` catches it through the existing error path. It does **not** classify it as verified ownership conflict; only `subscription_ownership_conflict` is terminal for those webhook/maintenance paths. Stale failures remain failed/retryable on later invocations, not falsely processed/conflict.
5. `subscriptionReconciliationService.ts:14–18` maps the existing generic409 to `PurchaseFailure("context")`. This is deliberately not a new assertion that every HTTP409 means stale. Unrelated409 and engine40001 errors retain their existing generic handling; the new special case only recognizes the exact DB contract.
6. `revenueCatClient.ts` retains purchase proof in the existing pending/reconcile path and never treats an error as verified entitlement. `purchaseTestController.ts:26,59–77` keeps its existing five delays2/5/15/30/60s, ending at a timed-out state with Refresh/Restore. No retry count or UI code changed.

| Database | Edge | Client | Result / limit |
|---|---|---|---|
| Old40001 | New Edge | Build56/shared code | Same old public behavior if DB error returns. **Server infinite-retry hazard remains until migration**; Edge compatibility is not a substitute for it. |
| New PT409 | New Edge | Build56 | Same intended generic HTTP409/body; valid flows unchanged. No new iOS build required. |
| New PT409 | Existing Edge at HEAD | Build56 | Valid flows unchanged; stale response becomes generic503 because old Edge does not recognize PT409. Fails closed and preserves pending proof, but user may see temporary failure. This is tested and why Edge-first is recommended. |
| New PT409 | New Edge | Future57/shared TS | Same behavior; no dependency on future performance changes. |
| New PT409 | New Edge | Android using shared application code | Same transport/error contract. This repo has no Android target/device test; native Android SDK/store behavior is not claimed verified. |

The legacy40001 mapping is left generic; it is not renamed as a business-stale error. Genuine serialization failures still exist as engine errors and are not rewritten to PT409. The old runtime's503 fallback is safe but not the desired permanent rollout state. Deploy all three shared-runtime consumers before the DB change when practical.

## Official behavior and version verification

[Supabase's advisory](https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b) identifies custom40001 business exceptions as a retry hazard and recommends a non-retryable error contract. Existing looping requests can require separate containment after a function change. No containment was performed.

[PostgREST14 error documentation](https://docs.postgrest.org/en/v14/references/errors.html) specifies PT-prefixed HTTP status handling. Generic class40 failures ordinarily map to HTTP500 when returned; the existing Sleepy Edge mapping changes a returned40001 into its generic409. The infinite server retry can prevent any response on affected versions.

[PostgreSQL17 error codes](https://www.postgresql.org/docs/17/errcodes-appendix.html) identify40001 as serialization_failure,40P01 as deadlock_detected,42501 as insufficient_privilege,22023 as invalid_parameter_value,23514 as check_violation and53000 as insufficient_resources. [Serialization failure handling](https://www.postgresql.org/docs/17/mvcc-serialization-failure-handling.html) describes retrying genuine concurrency failures with the full decision-making transaction. A deterministic stale **RPC argument** cannot be repaired by replaying only apply with that argument.

Current/historical hosted PostgREST is **not established**. Local cached `.temp/rest-version` saysv14.5 but is dated August31 and is not production confirmation. PostgreSQL17.6 is the database engine version, not PostgREST. The official KB currently names17 as fixed while [upstream16.0 source](https://raw.githubusercontent.com/PostgREST/postgrest/v16.0/src/library/PostgREST/MainTx.hs) already uses `transactionNoRetry`; do not choose an infrastructure upgrade target from conflicting prose. The P0 business error contract works independently of that discrepancy.

Exact read-only verification is in the rollout and diagnostics: sanitized version hints from active PostgREST connections, existing response headers/startup logs, and support confirmation of served build/patch/restart history. Header absence or an overwritten `application_name` is not evidence of a safe build. Historical backend versions require retained logs/control-plane evidence, not today's SQL result.

## Regression evidence

| Check | Result |
|---|---|
| Existing Node test suite,63 files | **622 passed,0 failed,0 skipped**, with PGlite and real PostgreSQL proposal suites enabled. Existing test files/assertions unchanged. |
| New focused P0 suite | **6 passed,0 failed,0 skipped** with local PostgreSQL17.12 and PostgREST14.5 enabled. Transport test was rerun after adding both SDK versions and valid-request checks. |
| TypeScript (`tsc -b`) | Pass |
| ESLint (`eslint .`) | Pass |
| Deno check, all three subscription Edge entrypoints (`--no-config --no-lock`) | Pass |
| Production build (`vite build`, after TypeScript) | Pass; output outside repo in temporary directory |
| Native web build (`vite build --mode native`) | Pass; output outside repo |
| Active-session diagnostics | Executed successfully in explicit read-only local transaction; expected P0 code/ACL/metadata confirmed |
| Production / devices / Apple / RevenueCat live integration | Not run; not authorized or required to prove the changed transport contract |

Builds emitted existing large-chunk warnings. They are not introduced by a browser change: there is no browser application source change in this hotfix. No package manifest or lockfile changed.

Specific coverage:

- **Valid reconciliation and stale rejection:** real production function body in a synthetic household schema; successful funding assignment, stale PT409, newest result remains Plus. Missing account also rejects.
- **Concurrency/multiple devices/background/interactive/restore:** two independent PostgreSQL connections; old jobs rejected, latest job applied, interactive proof can still be applied with a fresh revision. This verifies correctness under chosen interleavings, **not a new scheduling priority or eventual-success guarantee under infinite contention**.
- **Atomicity and ownership:** exact body comparison plus unchanged existing tests; stale cannot consume a proof or change funding; another purchaser cannot claim the chain; ordinary client roles still cannot execute the privileged apply RPC.
- **Cancellation/renewal/grace/expiry/refund/billing retry:** existing provider classification tests plus post-migration DB state sequence. Cancellation retains access through verified validity, renewal extends it, grace stays bounded by provider logic, inactive/expired/refunded/billing-retry snapshots remove qualification.
- **TRANSFER/sharing/production versus sandbox:** unchanged provider parsing, audited transfer and permission tests; post-migration funded destination changes only through the existing transfer path, viewer sharing does not become write permission, sandbox does not grant production access. Existing sandbox-test-household tests also passed.
- **Repeated webhooks:** existing Edge terminal/transient classification tests and post-migration inbox dedup test; processed delivery is not repeated. Durable claiming and globally bounded maintenance retries remain separate work.
- **Bounded client recovery:** existing tests assert five attempts, timed-out pending state, no second charge, private proof reuse only in the same context, Refresh/Restore and ownership/authentication outcomes. The P0 patch does not itself guarantee that every external provider purchase will eventually converge; pending proof/state is retained rather than silently marked successful or discarded.
- **Unrelated409 errors:** new runtime tests cover different PT409 messages, code-less status409,23505,42501 ownership/permission,53000, genuine40001 and40P01. No new automatic retry or ownership-success classification is introduced.

### Real PostgREST test boundaries

Official GitHub Windows release14.5 binary, SHA-256 `a2dccfb3a759747569be7d0320e6c58ce920f422b913c245d5dd5bf7d44c57ad`, loopback PostgreSQL17.12, synthetic JWT/roles/data, no production credentials. A small fetch adapter strips only Supabase's `/rest/v1` gateway prefix for direct local PostgREST; the actual SDK error parsing is exercised. No hosted Supabase Auth/gateway/Edge infrastructure is reproduced.

Before starting HTTP tests, direct PostgreSQL execution must show PT409 from the patched function. **No unsafe legacy stale request was sent to PostgREST.** Five direct stale requests, one pinned SDK stale request, one shared SDK stale request and one direct valid request were sent. Each HTTP operation has a2s abort; SDK child has15s limit, test30s limit, local statements2s limit, entire isolated fixture120s watchdog. Both local servers are stopped after testing. No uncontrolled loop or production load was generated.

The initial transport harness needed the local PostgreSQL DLL directory in its child PATH and readiness polling until the schema cache was actually ready. Once corrected, direct public-schema RPC tests passed. This was test harness setup; it did not require application changes.

Reproduction tools/logs/build artifacts reside in `%TEMP%\sleepy-postgrest-p0`; PostgreSQL fixture folders use `%TEMP%\sleepy-p0-pg-*`. Dependencies reused the previous isolated tool directory; project dependencies unchanged. Test scenario business/request counts are bounded; large fixture/migration setup and the existing suite are not load tests.

## Error-code inventory and recurrence assessment

The source scan covered migrations (including the separate pre-existing untracked admin migration), proposed SQL and rollback SQL, functions/triggers/RPC bodies and server/client TypeScript. Historical files remain evidence of the original exception, not live patch status. No other explicit custom40001, custom40P01, named serialization_failure or named deadlock_detected raise was found. A production function not represented in this checkout could differ; the new diagnostics include a read-only candidate scan.

The inventory below lists each database raise site individually. Default P0001 exceptions and named42501 conditions are included for completeness; they are not all custom numeric assignments. The platform column describes HTTP behavior **if exposed through PostgREST**; anonymous migration blocks instead abort their direct SQL transaction and are not HTTP endpoints. Function labels distinguish anonymous migration guards from RPC bodies. Fixed validation messages are summarized as intended behavior; no query payload/customer data is included.

Code policy used for each row:

| Code | Platform behavior / risk / recommendation |
|---|---|
|40001 business stale | Affected server may retry indefinitely; **critical**, replace only this guard through the new migration. |
|42501 | Authorization denial, typically401/403 through PostgREST; no identified transaction-runner retry for this code. **Keep** authorization/ownership checks and current typed mapping. |
|53000 | Resource/rate-limit category, typically503 from PostgREST; Sleepy Edge maps to429. No40001 retry loop identified; **keep for P0**, reconsider a dedicated rate-limit contract only in separate work. |
|22023 | Invalid input, normally400; **keep**. |
|23514 | Constraint rejection, normally400; **keep** enforcement override guard. Do not confuse23503/23505 HTTP409 with stale conflict. |
|P0001 | Default explicit business/validation exception, normally400; **keep**. Migration precondition failures must abort rather than overwrite drift. |
|PT409 (new) | Deterministic business rejection, HTTP409 without40001 transaction retry; exact Edge code/message match; **apply only after approval**. |
|40P01 (engine only) | Genuine deadlock error; no custom raise found. Dependency-version retry policy may differ. Do not catch/translate engine errors as stale. |

| Function/block | Source:line | SQLSTATE | Intended behavior | Platform behavior | Risk / action |
|---|---|---|---|---|---|
| `public.create_household_with_baby` | `supabase/migrations/20261222100000_guardian_consent.sql:39` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_baby_for_household` | `supabase/migrations/20261222100000_guardian_consent.sql:58` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.give_guardian_consent` | `supabase/migrations/20261222100000_guardian_consent.sql:74` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `private.sandbox_test_households_guard` | `supabase/migrations/20261221100000_sandbox_test_households.sql:32` | `23514` | Sandbox testing requires an active household enforcement override | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.resolve_household_entitlements` | `supabase/migrations/20261221100000_sandbox_test_households.sql:94` | `42501` | Household unavailable or access denied | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_accept_event` | `supabase/migrations/20261221100000_sandbox_test_households.sql:165` | `42501` | Webhook identity conflict | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_conflict_event` | `supabase/migrations/20261221100000_sandbox_test_households.sql:181` | `P0001` | Conflict requires affected users | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.resolve_household_entitlements` | `supabase/migrations/20261220100000_household_plus_enforcement.sql:55` | `42501` | Household unavailable or access denied | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_household_with_baby` | `supabase/migrations/20261219120000_legacy_creation_notice.sql:10` | `P0001` | Oppdater Sleepy for å legge til et barn. Update Sleepy to add a child. | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_baby_for_household` | `supabase/migrations/20261219120000_legacy_creation_notice.sql:18` | `P0001` | Oppdater Sleepy for å legge til et barn. Update Sleepy to add a child. | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `private.check_new_share` | `supabase/migrations/20261219110000_client_compatibility.sql:44` | `42501` | Sharing unavailable | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `private.check_new_share` | `supabase/migrations/20261219100000_plus_gate.sql:33` | `42501` | Sharing unavailable | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `private.run_privacy_retention` | `supabase/migrations/20261218130000_privacy_retention_completion.sql:27` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_household_with_baby` | `supabase/migrations/20261218120000_privacy_launch_safeguards.sql:31` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_baby_for_household` | `supabase/migrations/20261218120000_privacy_launch_safeguards.sql:47` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.submit_privacy_request` | `supabase/migrations/20261218120000_privacy_launch_safeguards.sql:77` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `private.run_privacy_retention` | `supabase/migrations/20261218120000_privacy_launch_safeguards.sql:104` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.record_apple_erasure` | `supabase/migrations/20261218110000_apple_erasure.sql:15` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `private.complete_account_erasure` | `supabase/migrations/20261218110000_apple_erasure.sql:32` | `42501` | No matching pending request | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `private.complete_account_erasure` | `supabase/migrations/20261218110000_apple_erasure.sql:34` | `P0001` | No matching pending request | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `private.complete_account_erasure` | `supabase/migrations/20261218110000_apple_erasure.sql:42` | `P0001` | Recent Apple revocation required | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.request_account_erasure` | `supabase/migrations/20261218100000_account_erasure.sql:16` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261218100000_account_erasure.sql:39` | `P0001` | Unexpected audit trigger version | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.set_sleepy_audit_fields` | `supabase/migrations/20261218100000_account_erasure.sql:57` | `42501` | No matching pending request | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.set_sleepy_audit_fields` | `supabase/migrations/20261218100000_account_erasure.sql:60` | `P0001` | No matching pending request | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.set_sleepy_audit_fields` | `supabase/migrations/20261218100000_account_erasure.sql:73` | `P0001` | Erasure scope changed | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.set_sleepy_audit_fields` | `supabase/migrations/20261218100000_account_erasure.sql:81` | `P0001` | Verified parent successor required | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.set_sleepy_audit_fields` | `supabase/migrations/20261218100000_account_erasure.sql:107` | `P0001` | Missing account | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.prediction_report` | `supabase/migrations/20261213100000_prediction_admin.sql:10` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.confirm_break` | `supabase/migrations/20261213090000_sleep_breaks.sql:32` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.confirm_break` | `supabase/migrations/20261213090000_sleep_breaks.sql:36` | `P0001` | stale gap | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.confirm_break` | `supabase/migrations/20261213090000_sleep_breaks.sql:39` | `P0001` | changed | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `private.settling_sleep_change` | `supabase/migrations/20261212100000_settling_attempts.sql:54` | `P0001` | already sleeping | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.settle` | `supabase/migrations/20261212100000_settling_attempts.sql:73` | `42501` | missing identity | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.settle` | `supabase/migrations/20261212100000_settling_attempts.sql:75` | `P0001` | missing identity | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.settle` | `supabase/migrations/20261212100000_settling_attempts.sql:76` | `P0001` | invalid time | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.settle` | `supabase/migrations/20261212100000_settling_attempts.sql:81` | `P0001` | duplicate | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.settle` | `supabase/migrations/20261212100000_settling_attempts.sql:83` | `P0001` | stale attempt | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.settle` | `supabase/migrations/20261212100000_settling_attempts.sql:88` | `P0001` | overlap | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.settle` | `supabase/migrations/20261212100000_settling_attempts.sql:100` | `P0001` | overlap | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.settle` | `supabase/migrations/20261212100000_settling_attempts.sql:106` | `P0001` | unknown action | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.admin_traffic_48h` | `supabase/migrations/20261127120000_admin_traffic.sql:18` | `42501` | Authorization/permission rejection | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.register_live_activity_token` | `supabase/migrations/20261123120000_live_activity_tokens.sql:35` | `42501` | Authentication required | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.register_live_activity_token` | `supabase/migrations/20261123120000_live_activity_tokens.sql:43` | `P0001` | Invalid Live Activity registration | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.register_live_activity_token` | `supabase/migrations/20261123120000_live_activity_tokens.sql:50` | `42501` | Invalid installation credential | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.register_live_activity_token` | `supabase/migrations/20261123120000_live_activity_tokens.sql:56` | `42501` | Sleep unavailable | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_begin` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:104` | `53000` | Reconciliation rate limited | 503 at REST;429 at Edge; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_prepare` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:119` | `42501` | Purchase attempt required | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_prepare` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:122` | `42501` | Purchase context unavailable | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_prepare` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:128` | `42501` | Another purchase context is pending | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_apply` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:143` | `40001` | Stale reconciliation | Affected build can replay indefinitely | Critical: new forward migration |
| `public.revenuecat_apply` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:144` | `P0001` | Invalid verified snapshot | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_apply` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:147` | `42501` | Purchase context unavailable | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_apply` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:163` | `P0001` | Invalid verified source | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_apply` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:168` | `42501` | Subscription ownership conflict | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_apply` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:186` | `42501` | Subscription ownership conflict | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_apply` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:204` | `42501` | Subscription ownership conflict | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_transfer` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:233` | `42501` | Destination unavailable | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_transfer` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:237` | `42501` | No verified subscription | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_accept_event` | `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:262` | `42501` | Webhook identity conflict | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.resolve_household_entitlements` | `supabase/migrations/20261112091000_entitlement_foundation.sql:84` | `42501` | Household unavailable or access denied | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:9` | `P0001` | Household baseline drift: private.has_household_role | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:13` | `P0001` | Household baseline drift: private.can_access_baby | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:17` | `P0001` | Household baseline drift: private.is_household_member | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:21` | `P0001` | Household baseline drift: private.has_baby_role | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:25` | `P0001` | Household baseline drift: public.handle_new_user | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:29` | `P0001` | Household baseline drift: public.create_household_with_baby | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:33` | `P0001` | Household baseline drift: public.create_household_invitation | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:37` | `P0001` | Household baseline drift: public.accept_household_invitation | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:41` | `P0001` | Household baseline drift: public.create_baby_for_household | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:46` | `P0001` | Household baseline policy drift: babies_insert_authenticated | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:51` | `P0001` | Household baseline policy drift: babies_select_member | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:56` | `P0001` | Household baseline policy drift: babies_update_parent | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:61` | `P0001` | Household baseline policy drift: baby_households_select_member | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:66` | `P0001` | Household baseline policy drift: feed_insert_caregiver | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:71` | `P0001` | Household baseline policy drift: feed_select_household | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:76` | `P0001` | Household baseline policy drift: feed_update_caregiver | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:81` | `P0001` | Household baseline policy drift: household_members_select_member | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:86` | `P0001` | Household baseline policy drift: households_insert_authenticated | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:91` | `P0001` | Household baseline policy drift: households_select_member | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:96` | `P0001` | Household baseline policy drift: households_update_owner | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:101` | `P0001` | Household baseline policy drift: profiles_insert_own | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:106` | `P0001` | Household baseline policy drift: profiles_select_own | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:111` | `P0001` | Household baseline policy drift: profiles_update_own | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:116` | `P0001` | Household baseline policy drift: sleep_insert_caregiver | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:121` | `P0001` | Household baseline policy drift: sleep_select_household | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:126` | `P0001` | Household baseline policy drift: sleep_update_caregiver | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:128` | `P0001` | Household baseline RLS drift: babies | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:129` | `P0001` | Household baseline RLS drift: baby_households | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:130` | `P0001` | Household baseline RLS drift: household_invitations | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:131` | `P0001` | Household baseline RLS drift: household_members | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:132` | `P0001` | Household baseline RLS drift: households | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261112090000_household_authorization_baseline.sql:133` | `P0001` | Household baseline RLS drift: profiles | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20261111090000_end_sleep_command.sql:9` | `P0001` | RLS is required on public.% | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.end_sleep` | `supabase/migrations/20261111090000_end_sleep_command.sql:20` | `42501` | Authentication required | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.end_sleep` | `supabase/migrations/20261111090000_end_sleep_command.sql:26` | `42501` | Sleep unavailable or access denied | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.end_sleep` | `supabase/migrations/20261111090000_end_sleep_command.sql:32` | `22023` | Invalid sleep end time | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.end_sleep` | `supabase/migrations/20261111090000_end_sleep_command.sql:41` | `42501` | Sleep update denied | 401/403; no identified transaction replay | Keep; no P0 retry-code change |
| `public.set_native_push_registration` | `supabase/migrations/20261110120000_native_push_tokens.sql:39` | `P0001` | Authentication required | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.set_native_push_registration` | `supabase/migrations/20261110120000_native_push_tokens.sql:42` | `P0001` | Invalid registration | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.set_native_push_registration` | `supabase/migrations/20261110120000_native_push_tokens.sql:46` | `P0001` | Invalid device token | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.set_native_push_registration` | `supabase/migrations/20261110120000_native_push_tokens.sql:53` | `P0001` | Invalid installation credential | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_baby_for_household` | `supabase/migrations/20260926120000_create_additional_baby.sql:17` | `P0001` | Authentication required | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_baby_for_household` | `supabase/migrations/20260926120000_create_additional_baby.sql:21` | `P0001` | Household is required | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_baby_for_household` | `supabase/migrations/20260926120000_create_additional_baby.sql:31` | `P0001` | Only household owners and parents can add children | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_baby_for_household` | `supabase/migrations/20260926120000_create_additional_baby.sql:37` | `P0001` | Invalid child name | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.create_baby_for_household` | `supabase/migrations/20260926120000_create_additional_baby.sql:41` | `P0001` | Birth date cannot be in the future | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `anonymous migration block` | `supabase/migrations/20260908170000_sleep_sound_events.sql:14` | `P0001` | Missing table or RLS on public.% — review existing schema before installing sound monitoring | 400 at REST; no identified transaction replay | Keep; no P0 retry-code change |
| `public.revenuecat_apply` (installed by P0) | `supabase/proposed/p0/20261223080000_revenuecat_stale_conflict.sql:13` | `PT409` | Same stale-write rejection | HTTP409; one attempt in real14.5 tests | P0 fix; exact code/message Edge match |
| P0 precondition block | same migration:23,27 | `P0001` | Abort missing/ambiguous guard | Migration transaction abort | Keep; prevents overwriting drift |

## Questions answered

1. **Custom40001 hazard eliminated locally?** Yes, for the installed post-migration stale guard; proved through isolated PostgREST14.5. Proposed migration remains unapplied in production and historical source intentionally retains40001.
2. **Stale-write protection preserved?** Yes: identical revision predicate and remaining function body, rollback semantics, metadata and privileges; regression tests pass.
3. **Build56 compatible?** Yes with new Edge+DB; no client protocol change. DB-first partial rollout safely yields503 for stale errors until Edge is updated.
4. **New iOS build required?** No. Build56/submission are untouched.
5. **Edge deployment required?** Recommended and required for intended unchanged409 handling; database-only removes the custom retry trigger but existing Edge returns503 on PT409. Deploy the three shared-runtime consumers, no app/web deployment.
6. **Production verification remaining?** Actual function guard/metadata/ACL and migration ledger, existing Edge auth/secrets/config, hosted PostgREST build/history, active backend correlation, staged hotfix deploy and post-deploy counter/error/CPU/inbox observations. None was queried here.
7. **Other recurrence paths?** No other repository custom retryable transaction raise found. Genuine engine errors, unknown live drift and already-running old loops remain possible. Maintenance overlap/retry weaknesses are not fixed by P0.
8. **User-visible change?** An unlucky stale reconciliation returns promptly as the existing temporary conflict instead of potentially hanging/consuming resources. Valid purchases, subscriptions, sharing, access and UI remain unchanged. Concurrency can still defer activation; existing bounded recovery remains.
9. **Ready for deployment approval?** **Yes, the minimal local hotfix package is ready for review/approval**, with mandatory live preflight and post-deploy checks in the independent rollout. This is not a claim that production is fixed or broad release is approved.

## Preservation

Before P0 work, SHA-256 baselines covered294 pre-existing modified/untracked files: the prior291 plus the three investigation deliverables. This was rechecked after implementation/testing: all matched. Claude's API optimization files, existing proposed migrations, existing test assertions and unrelated untracked files are unchanged. The only tracked source diff added by P0 is four lines in the previously clean Edge runtime. No reformatting or destructive Git commands occurred.
