# Sleepy: historical service-role investigation

Investigation date: 2026-12-20. Repository: `C:\Users\larsm\sleepy`, branch `main`, HEAD `a4c73ae57536413d0021845132fdaef62a0dd376`. Investigation only. No production connection, SQL execution, deployment, source fix, migration, commit, push or App Store action. Existing modifications and proposals are preserved.

## Executive summary

**Most likely: a stale `revenuecat_apply` request entered PostgREST's known unbounded `40001` transaction-retry behavior. HIGH confidence as the leading explanation, not yet CONFIRMED in production.** Each internal retry can execute service-role setup, raise the same deterministic stale exception and roll back, without a new external request or `revenuecat_begin`. This reconciles the small account/revision/invocation counts with very large setup/rollback totals. The missing decisive evidence is the deployed historical PostgREST build and backend-correlated error timeline.

An official Supabase advisory describes this exact custom-40001 retry failure class. Upstream source verifies the retry boundary includes request setup and the main RPC. Local PostgreSQL experiments reproduced the counter pattern and a strictly capped model replayed one stale RPC ten times without another begin. An actual PostgREST binary was not run locally. Normal hourly maintenance, a one-minute reminder and native polling cannot explain98M **without amplification**; one unlucky request can seed an internal loop, so their ordinary invocation rates do not rule out that trigger.

The supplied December20 windows show no comparable ongoing rollback storm: **HIGH confidence for those windows only**. A retry storm is a plausible major CPU contributor (**MEDIUM**, pending temporal CPU correlation); Realtime's dominant recorded SQL elapsed share does not identify CPU usage and omits failed execution time.

Subscription overlap can seed the deterministic stale failure. Duplicate application downloads are independently established. The RevenueCat error sample and bulk counters **may belong to the same amplified incident**, rather than necessarily being separate. Keep the revision fence, but prioritize a reviewed **non-retryable business-conflict error contract** and confirm PostgREST version/patch status before concurrency hardening alone. No fix is implemented. Leave build56 submission unchanged; **do not approve wider rollout** before this risk and the existing device/rollout gates are resolved.

## Leading root-cause chain: deterministic 40001 amplified below the application

1. Reconciliation A commits `revenuecat_begin`, receiving revisionN. Another reconciliation or transfer advances that account toN+1.
2. A calls the separate apply RPC withN. The database's preserved correctness guard raises custom SQLSTATE40001 becauseN is stale.
3. Affected PostgREST transaction runners interpret40001 as retryable serialization failure. They retry **that apply RPC transaction**, including setup, with the same arguments. They do **not** rerun the Edge handler's earlier begin/provider snapshot.
4. Account revision remains newer, so retrying the sameN cannot repair the business conflict. Successful setup is counted, failed apply execution may be omitted from pg_stat_statements, and each attempt adds a rollback. No account revision increment, webhook delivery or new Edge invocation is needed per attempt.
5. The loop can consume CPU until interrupted. The original Edge/HTTP caller can time out while backend activity continues; actual Sleepy lifecycle and stop event still require evidence.

This is a repository business-error choice interacting with a documented dependency defect, not evidence of malicious external load or a general Supabase platform failure.

Official evidence:

- [Supabase advisory](https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b), updated Dec4, explicitly identifies custom40001 RPCs as a source of indefinite transaction retries on affected PostgREST14 deployments. It cautions that existing looping requests can outlive a function change. This report does not authorize backend termination/restart.
- [PostgREST v14.5 MainTx source](https://raw.githubusercontent.com/PostgREST/postgrest/v14.5/src/PostgREST/MainTx.hs), lines90–102, runs request variables and main action inside its selected transaction wrapper. [hasql-transaction1.0.1.4 source](https://raw.githubusercontent.com/nikita-volkov/hasql-transaction/1.0.1.4/library/Hasql/Transaction/Private/Sessions.hs) retries40001 after abort with no counter/delay in that implementation. The exact dependency in Sleepy's hosted build is not established.
- [Upstream fix PR4222](https://github.com/PostgREST/postgrest/pull/4222) removes automatic40001 retries. [v16.0 source](https://raw.githubusercontent.com/PostgREST/postgrest/v16.0/src/library/PostgREST/MainTx.hs) uses `transactionNoRetry`, and [v16.0 changelog](https://raw.githubusercontent.com/PostgREST/postgrest/v16.0/CHANGELOG.md) records the fix. **Version documentation discrepancy:** the current Supabase KB says fixed in17, while upstream16.0 contains the fix and an earlier Supabase copy says16. Do not pick an upgrade target from the conflicting prose; have support identify the hosted build and patch actually serving this project.

Local cached metadata `supabase/.temp/rest-version` contains **v14.5**, with LastWriteTimeUtc2026-08-31 08:29:17. This is **historical local cache**, not a fresh production observation or proof of the Dec18 build. It strengthens relevance enough to prioritize version verification; it must not be reported as confirmed current PostgREST14.5.

What fits: exact custom40001 in Sleepy's source; service-role apply; near setup/rollback ratio; tiny successful apply/begin/revision counts; no need for a1Hz cron or high HTTP volume. What remains inconsistent/unexplained: only52,082 retained errors versus98M possible failures, the displayed once-per-second cadence, unknown counter periods and hosted version. Retention, aggregation or omitted logs **could** explain gaps, but no particular suppression/sampling policy is asserted. These prevent a CONFIRMED production attribution.

## Scope and evidence quality

Reviewed the seven existing audit, optimization, rollout, diagnostics, device and stale-reconciliation documents; `supabase/proposed/README.md` and proposed SQL/function; relevant source, Git history and release records. The requested root-cause report did not exist when work began. Existing reports contain hypotheses and synthetic measurements; their readiness scores and cost estimates are not new production evidence.

Evidence classes used here:

- **CONFIRMED**: directly observed repository behavior, Git object or new bounded local experiment. Production facts supplied by the owner are identified as supplied, not independently queried.
- **HIGH / MEDIUM / LOW**: strength of a hypothesis, with supporting and contrary evidence below; no numeric probability implied.
- **RULED OUT**: only within a stated scope or cadence.
- **INSUFFICIENT EVIDENCE**: origin, timing or necessary measurements unavailable.

At entry there were 35 tracked modified files and 38 untracked status entries, including directories. Tracked changes included application performance work, test changes and `supabase/.temp/cli-latest`; no tracked Edge Function changes were present. Existing untracked admin tooling/migration, design kits, experiments, bundle and release documents were excluded from edits. The separate proposals remain unapplied. A SHA-256 preservation manifest was captured for 291 existing modified/untracked files before creating these deliverables.

The earlier credential scan is a handover result, not a repeated 247-revision scan in this continuation. No evidence here establishes a leaked service-role key. Operator tooling is not uniformly “public keys only”: two privileged scripts are documented below. One contains a hardcoded account password; its value and account identifiers are intentionally omitted. It has no request loop and is not evidence of service-role key exposure.

## Git checkpoint resolved

The exact search `git log --all --since=2026-12-02 --until=2026-12-21 -G 'createClient' -- supabase/functions` independently returns **four** commits:

| Commit | Author and committer date, Oslo (+01:00) | Relevant change and finding |
|---|---|---|
| `55757f9` | Dec 18 22:21:06 | Isolated erasure IPA; adds Apple erasure, reminder authentication/membership check, retires legacy `send-push`. Finite loops. |
| `e7d02b9` | Dec 18 22:38:12 | Main notification security/erasure work substantially overlaps the preceding isolated commit. Not two independent new traffic generators. |
| `896f8d3` | Dec 19 11:44:38 | Recovers privacy and notification work; generic push content, retention controls and erasure. No tight reselect-until-success loop. |
| `c768ae7` | Dec 19 12:13:13 | Adds Plus scope checks to family and sound paths; one extra RPC per applicable path, not recursive execution. |

Searching only `SUPABASE_SERVICE_ROLE_KEY` produces three of these, not four. Searching `service_role` across migrations produces more. The checkpoint's unnamed search cannot be known exactly, but the reproducible four-match `createClient` search is identified rather than silently equated with every privileged change.

Every commit touching Edge Functions in this date window is the above four plus:

| Commit | Oslo date/time | Finding |
|---|---|---|
| `0c3b321` | Dec 19 11:56:32 | Fixes stray `export` in sleep handler and validates push destinations. A broken module can fail before database work; it does not execute millions of setup statements internally. Deployment exposure of that intermediate source is unproven. |
| `5ec64ee` | Dec 19 12:24:46 | One `sleepy_client_supported` RPC for purchase prepare/transfer; switches scope calls to supported-client wrapper; adds client to sound lease. No loop. |
| `839dcf9` | Dec 19 15:55:46 | Adds bounded activation retries and terminal **verified ownership-conflict** classification. Changes maintenance event eligibility, not stale revision handling. Still no per-user reconciliation lease. |

Other relevant database/history changes were reviewed:

- `4050329`, `be97fd9`, `f2f68a1`: prediction observations/multi-household enrollment and merge. No privileged HTTP driver.
- `9dc760c`, `fa96b21`: settling transitions and validations. Database triggers/atomic operations, not a service-role polling worker.
- `31777d9`: interrupted-sleep view, confirmation RPC and invalidation trigger; potential query cost, not 98 million service-role request setups. Only two production breaks are supplied, so large synthetic trigger costs do not establish current CPU cause.
- `3b49e2a`: retention holds/cascade protections; fixed list of retention categories, not mutation-dependent loop advancement.
- `625f72c`: legacy creation compatibility notice. Rejections are relevant to app errors but normally authenticated, not a demonstrated privileged traffic source.
- **`2fb67c3`**, Dec 19 14:04:11: server household enforcement resolver and client policy; no Edge Function change or new maintenance cadence. Migration filename `20261220100000` is **not** deployment date.
- `f2f6195`: guardian consent and erasure deadline migration; no service-role worker or retry loop. `df764fa` later removes the waiting-period wording in the UI.
- **`5e61782`**, Nov 11 19:50:37 +01:00: introduces the sole `Stale reconciliation` exception in migration `20261113090000`. `git log -S` finds no subsequent removal. Filename date differs from commit date.

No deleted/renamed Edge/script path was returned by the date-window `--diff-filter=DR` search. The important removed implementation is an in-place replacement: old `send-push` was a broadcast handler; current source returns 410 without constructing a client. The old code selected subscriptions once, ran `Promise.allSettled` over that array and deleted dead subscriptions once per element. Failed deletion left future work but did not reselect in that invocation. Old reminder source had **less** membership work and weaker handler authentication; external repeated invocation is conceivable, but no evidence of it is supplied. Do not confuse lack of handler authentication with proof that the deployed gateway admitted unauthenticated requests.

### Commit time versus actual rollout

`docs/release-handover.md` records, rather than proves through fresh platform inspection:

- Dec 19 **12:18:57–12:19:05 UTC**: five migrations from clean `625f72c` export; web around 12:20 UTC. This includes privacy/retention/client-support changes. Earlier security release records place `e7d02b9` as previous deployed web; they do not give a complete function-version timeline for Dec 18.
- Build 52 release around **14:10 UTC**; server enforcement migration whose filename says Dec 20 was deployed Dec 19.
- Build 53 release from `632016d`/`839dcf9`: RevenueCat webhook v9→v10, reconcile v11→v12, maintenance v9→v10. The record does not give a precise deployment instant for each function.
- Build 54 consent migration about **19:21 UTC**, web and Apple processing afterwards. No submission action was taken here.

A known 12:49 UTC TRANSFER was processed at 15:00 on its sixth recorded delivery; a 14:37 event remained retryable. These support subscription convergence problems, not high-frequency invocation. All dates need actual platform deployment versions/times before causal correlation. Changes to an Edge Function are deployed independently of a Vercel web push; native clients can remain older still.

## Complete privileged execution inventory

Counts below are **application-issued service-role operations**, before transport retries and PostgreSQL internal statements. Critically, **Q does not bound internal transaction attempts on an affected PostgREST build**. A single apply can be retried indefinitely below these finite handlers. Auth Admin HTTP requests are separated from PostgREST; neither necessarily corresponds one-for-one to the setup counter. `Q` is operations/invocation, `lambda` is external invocations/s. Without server amplification, potential application rate is `Q × lambda`: **there is no defensible global maximum RPS in this source**. Finite arrays are not necessarily small arrays. Handler failure/exit descriptions mean an error actually returns from the dependency; a hanging internal retry may prevent that exit.

Symbols: N=returned enabled reminder settings, D=due eligible settings (D≤N), W=dead web registrations cleaned, T=dead native registrations disabled, L=returned Live Activity registrations, U=distinct webhook users (≤20), M=maintenance users (≤5). Cardinalities are per invocation. Returned row limits/platform execution limits can reduce actual work; do not assume a particular production API row cap.

| Path and source anchor | Trigger/calling service | Operations and maximum loops/retries | Failure/exit, concurrency/recursion and rate |
|---|---|---|---|
| `functions/_shared/subscriptionRuntime.ts:11,37`; `subscriptionHandlers.ts:27–42,56–100`; `subscription-reconcile/index.ts` | Authenticated purchase/restore/refresh/prepare/transfer through Edge | Reconcile/restore Q≤2 (begin/apply). Prepare and transfer Q≤4 including support and prepare/transfer RPC. Cancel Q=1. Entitlement resolve uses **caller JWT**, not service role. | Any failed RPC exits request; no RPC retry in reconcile. Per-device serialization does not protect against webhook/another device/maintenance. External rate unbounded by this handler; begin rate limit below. No self-invocation. |
| Same runtime; `subscriptionHandlers.ts:102–127`; `revenuecat-webhook/index.ts` | Credential-verified RevenueCat webhook | Accept once, ≤20 reconciliations, finish/conflict once: Q≤42. Duplicate terminal event Q=1. Failure usually exits user loop then attempts one finish(false). | No immediate retry. Delivery retries external. Accept's row lock ends before reconcile; no durable in-flight claim. Concurrent deliveries possible. Rate ≤42 lambda; not 42 spontaneous requests/s. |
| Same runtime; `subscriptionHandlers.ts:129–149`; `subscription-maintenance/index.ts`; migrations `20261113090000:274`, `20261221100000:190` | Credential-verified hourly cron HTTP dispatch | Work Q=1; ≤1 event with U≤20 users, one finish/conflict; ≤5 account refreshes: Q≤52. Typical 2-user event plus 5 accounts Q≤16. **Not** a while-pending drain. | Individual failures counted then finite next item; work lookup/finish failure exits. Unlimited retries **across future invocations**, no backoff/claim/lease. Different invocations can overlap even if cron SQL does not. Average scheduled max 52/3600=0.0144 ops/s. |
| `functions/check-feeding-reminders/index.ts:44,60,83,95,111,199,217,290` | One-minute cron, secret header checked first | One settings select; membership and latest feed per eligible setting; web/native lookup and one success marker per due setting. Conservative Q≤1+2N+3D+W+T. Finite N then returned subscriptions. | Some errors throw/500; feed/subscription failures continue to next setting; failed marker leaves due next minute. No same-tick reselect. No claim in deployed source; overlap can duplicate sends. At N=1,D=0 Q≤3/min; N=5,D=0 Q≤11/min. No recursion. |
| `functions/sleep-notify/index.ts:90–105,148,165,181,207,224,251`; `sleep-notify/liveActivities.ts:12–58` | Database sleep insert/end trigger → pg_net → secret-verified Edge | Five core selects at full web path; native select ≤1; LA target RPC ≤2 and cleanup conservative ≤2L; web/native cleanup W+T. Q≤8+W+T+2L; old baby-name select added ≤1. | Validates row/event and exits if stale/absent; errors return 500; dead-token cleanup does not restart select. LA delivery one retry after 750ms, rechecks current eligibility, finite Promise.all over initial rows. Concurrent transitions possible. Writes tokens/subscriptions, **not sleep**; no direct feedback to sleep trigger. |
| `functions/_shared/nativePush.ts:4–31` | Helper called by sleep, reminder, family or test function | If configured: 1 token select + ≤T disables; one APNs attempt per returned token. | Catches delivery errors then next element; failed disable is not retried in-place. No recursion. Counts included in parent totals. |
| `functions/family-message/index.ts:48,78,82,88,102,134,157,198` | Authenticated user family alert via Edge | Links, scope RPC, members, web registrations + native lookup; Q≤5+W+T. Finite returned registrations. | Membership/scope failures stop; dead-token errors move on. Concurrent user calls possible; no recursive worker. Rate ≤Q lambda. |
| `functions/send-native-push/index.ts:17–20` | Authenticated diagnostic push action | Q≤1+T through native helper; Auth getUser uses caller identity. | No retries/internal loop beyond finite tokens; response exits. May run concurrently. |
| `functions/sound-monitor-status/index.ts:14,24,34–49` | Native sound start (lease issue) and remote validate | Issue Q≤1 privileged scope RPC, plus caller-authenticated sleep/Auth checks. Validate: **4 PostgREST** operations (sleep, links, members, scope) + **1 Auth Admin** getUserById. No DB loop. | Any failure/ended sleep/missing membership fails closed. `ios/NativeSoundCore/.../RemoteValidityPolicy.swift:4–8`: poll ≥20s, no pending overlap; URLSession 10s timeout/watchdog. Rate/device ≤0.2 PostgREST ops/s in regular continuous polling; startup/foreground extras are event-driven. No recursive database writes. |
| `functions/apple-account-erasure/index.ts:55–59` | Reauthenticated Apple erasure request | One service RPC `record_apple_erasure`; caller Auth check first, two external Apple requests before record. | Fail/return 503 asks user to retry; no automatic handler retry or delete-until-empty. Apple HTTP calls have 10s timeout. Concurrent actions possible; record idempotency separate. Q=1. |
| `scripts/diagnose-live-activity-end.ts:10–22` | Manually launched privileged operator script | Q≤2: sleep select and target RPC, then one APNs request. | Validation errors exit; no loop/retry; concurrent only if launched repeatedly. Not executed here. |
| `scripts/reset-password.mjs:4,26` | Manually launched operator script | One Auth Admin update, **zero explicit PostgREST** queries. | Error exits, no loop; contains sensitive hardcoded account material (not reproduced). Internal Auth SQL is implementation-dependent, not one request_setup per run. Not executed here. |
| Historical `send-push/index.ts` before `55757f9`/`e7d02b9` | Legacy client broadcast through Edge | Q≤1+W: select once + dead registration deletes; finite Promise.allSettled. Current handler Q=0, HTTP 410. | No immediate cleanup retry or sleep write. Handler lacked its own equivalent current user/scoping checks; deployed gateway/version needs verification. Historical external abuse remains LOW, not proven. |

Paths in this table account for seven current service-key-bearing Edge implementation files (the shared subscription runtime serves three deployed entrypoints), two operator scripts, and the proposed reminder implementation: **ten current non-test files using the key** when proposals are counted. Fixtures/tests contain synthetic references and are not production workers. The native helper and Live Activity module receive the privileged client rather than reading the key themselves; they are still privileged execution paths.

### SQL, triggers, retention and proposed work

- `notify_sleep_event`, migration `20260921120000:119–183`: one pg_net POST for applicable sleep start/end, catches dispatch errors; no retry loop. An INSERT with completed historical sleep is skipped, and UPDATE requires the genuine end transition. Trigger HTTP success does not imply successful asynchronous handler completion.
- RevenueCat service-only SQL RPCs include begin/apply/prepare/transfer/cancel/accept/finish/maintenance and later conflict handling. Apply loops over supplied verified sources; runtime caps sources at 12. These nested SQL operations are **not extra HTTP invocations**. With `pg_stat_statements.track=all`, nested statement counts may appear separately; never sum them as API calls.
- `revenuecat_begin:104–108` allows30 successful begins per account/window then raises53000. With five accounts roughly150/minute can advance revisions in steady state; the limiter **does not bound internal retries of a separate apply RPC**, or the number of failing requests attempting begin. Across long intervals,1,019 revisions contradict tens of thousands of **independently started** legitimate apply jobs if periods/lifetimes match. They are fully compatible with millions of **replays of one stale apply**. An external loop of begin53000 failures remains another possibility, but lacks the direct automatic-retry evidence of40001.
- Account completion, `20261218100000:55–111`, is postgres-only direct SQL, not service-role callable. Its ownership transfer loop is over a fixed query result; failed mutation raises and aborts. Later privacy safeguards preserve direct operator control. Erasing sleep can trigger database logic but DELETE does not call the insert/end HTTP trigger. No recursive HTTP purge.
- Retention `20261218120000:99–127` and `20261218130000:23–95`: postgres-only, fixed four base and five additional category rules, one count/delete per category and optional audit insert. No repeated “select eligible, delete, repeat until empty” loop. Weekly cron cannot generate per-request service-role setup internally by this SQL.
- Settling updates can update sleep, but inspected triggers have no HTTP-to-sleep-write feedback from the notification handler. Invalidating breaks mutates breaks; it does not recursively mutate sleep.
- `supabase/proposed/20261223091000...` adds service-only bounded break pruning; `...093000...` adds due/claim/complete reminder RPCs; proposed function falls back to existing logic. **Not deployed**, not a historical source. No action taken on proposals.
- Test/CI scripts examined use bounded fixtures/checks and signing/status polling. Apple build-status polling is not Supabase service traffic. No repository CI scheduled high-frequency privileged query driver was found. This cannot exclude commands run outside the repository or repeated manual launches.

### Timeout and loop qualifications

Subscription RevenueCat HTTP helper retries at most twice/request, up to five pages and 500 items, with 3.5s request signals and a 25s deadline checked between operations. Apple verification has up to two requests/transaction and a separate 25s batch deadline, after RevenueCat completes. **The earlier report's “entire snapshot bounded at 25s” is too strong**: these are separate budgets with checks between calls; parsing/verification and final calls can extend elapsed time. Neither helper restarts reconciliation or creates an unbounded DB loop.

Most service-role Supabase DB calls lack an explicit application AbortSignal. APNs uses a 15s signal; web push paths lack a uniform whole-invocation deadline. Slow finite invocations can overlap later invocations. Missing deadlines create overlap/availability risk, but do not by themselves generate additional requests. Do not apply current local browser SDK retry behavior to pinned Edge `supabase-js@2.57.4`; installed browser PostgREST source has bounded idempotent retries, not an unlimited RPC retry. POST reconciliation RPCs have no explicit retry in repository handlers.

## December 18–19 and the separate counters

Supplied: 52,082 PostgreSQL errors/7 days, 161,158 total log requests and 67.6% success. These may be dashboard aggregates of different sources. Do not divide across sources as if each log entry is one transaction. No evidence proves all 52,082 errors are stale reconciliations. The sample has stale errors on consecutive displayed seconds; timezone and per-second multiplicity must be verified.

The exception at apply requires a revision mismatch. Overlapping reconciliations or a transfer can create it (**CONFIRMED mechanism**). A returned-but-rolled-back begin can also do so without concurrency; see the additional local experiment below. External callers supplying old revisions are another possible route outside the reviewed handler flow. Source code does not prove the actual December 19 driver. Hourly maintenance history of 168 runs/7 days and no cron overlaps strongly contradicts a maintenance schedule firing every second during that retained period. pg_cron's completed SQL usually only enqueues HTTP work; duration ≈0.05s says nothing about Edge completion. Release records separately describe pg_net's **1,000ms timeout**, which is neither a scheduler interval nor an automatic retry loop.

Corrections to the previous stale report:

- “52k errors cannot account for98M rollbacks” compares retained entries with a cumulative counter; it cannot exclude a common retry storm with incomplete/differently bounded logging. The known retry mechanism directly invalidates the inference that subscription traffic is too small merely because external deliveries/revisions are small.
- Realtime deliberate authorization rollback is a candidate, not an established explanation of the ratio. Attribution to service_role weakens a simple client-JWT authorization explanation; PostgreSQL role-attribution behavior still requires care.
- Concurrency is a possible initial trigger, not proof of one new reconciliation per stale error. Internal apply retries reuse the same revision and do not call begin. Low successful apply/begin counts therefore do **not** rule out the leading hypothesis.
- Even constant 1Hz logged errors would take 14.47h for 52,082 entries but **3.12 years** for 98.37M executions. This does not exclude a second faster source.

### Latest activity, using supplied snapshots only

| Window | Seconds | Commit delta | Rollback delta | Setup delta (all roles) | Realtime delta |
|---|---:|---:|---:|---:|---:|
| A→B, 21:41:58→21:43:16 UTC | 78 | 232 | 0 | 6 | 154 |
| B→C, 21:43:16→21:55:26 UTC | 730 | 2,760 | 5 | 205 | 1,441 |

B→C rates: commits 3.781/s, rollbacks 0.00685/s, setup 0.2808/s, Realtime 1.974/s. These are short-window totals, **not fresh service-role-specific deltas**. They strongly contradict a then-active 60–569/s rollback source, while being compatible with normal polling/cron/traffic. New snapshots must group setup by role and query identity.

Separate supplied samples use different collection instants: Realtime cumulative 848,340 versus snapshot A 848,530, and setup totals differ as roles/instants differ. Do not combine them into a single artificial simultaneous snapshot.

## PostgreSQL/PostgREST failure behavior

[PostgREST transactions](https://docs.postgrest.org/en/v16/references/transactions.html) document transaction-scoped request settings before the main query, rollback on database failure and optional deliberate rollback configuration. OPTIONS does not start such a transaction. A read-only GET is **not inherently a rolled-back transaction**. Normally a successful request commits.

[PostgreSQL 17 pg_stat_statements](https://www.postgresql.org/docs/17/pgstatstatements.html) records execution statistics for successful statement completion; a statement that fails during execution can have no execution increment while preceding completed setup remains counted. Counters are not undone when the transaction later rolls back. Planning, eviction, tracking level, per-entry `stats_since` and independent resets affect comparisons.

| Failure class | Can follow completed setup and increment rollback? | Caveat/evidence needed |
|---|---|---|
| RPC RAISE, stale40001, begin53000 | Yes |40001 has the additional version-dependent PostgREST retry risk above;53000 is not that same retry condition. Actual source/SQLSTATE mix needed. |
| Constraint violation (class 23), SQL permission error 42501 | Yes | Successful setup need not imply main operation success. JWT/gateway denial **before** DB access differs. |
| Statement timeout/cancel 57014 | Yes, if main execution started after setup | Client disconnect does not guarantee server cancellation; completion may continue. |
| Missing function/relation | Sometimes | Database execution/planning failure can roll back; PostgREST schema-cache rejection may happen **before transaction setup**. Do not count every HTTP 404/PGRST202 as a DB rollback. |
| Request cancellation/network failure | Sometimes | May occur before connection, during setup or after commit; needs server evidence. |
| Explicit ROLLBACK / configured `db-tx-end` / permitted `Prefer: tx=rollback` | Yes, without application error | Configuration-dependent. No such deliberate application HTTP preference found in reviewed paths. Environment-only PostgREST config is not visible from repository/catalog alone. |
| Internal DB/RLS/platform worker | Possible | Could use similar settings without an external HTTP request. Matching SQL prefix is not an authenticated producer identity. |

`pg_stat_statements.userid` is attribution at execution, not necessarily original connection identity. The local setup statement that changed role was itself recorded under service_role. `pg_stat_activity.usename` and PostgreSQL connection logs may instead show authenticator. Thus “99.969% service_role” does not identify a unique key, Edge Function or originating network service.

No raw query text is exported by the new SQL, even normalized text: normalization does not guarantee all embedded literals/secrets were removed. Settings and cron commands are similarly restricted.

## Bounded isolated reproduction

New experiment ran on **local PostgreSQL 17.12**, loopback `127.0.0.1`, synthetic role/function only, fresh databases, no project credentials, notifications or subscription/provider requests. `pg_stat_statements` preloaded. Each scenario used ten transactions (40 transaction/setup/main/end commands plus fewer than 20 setup/observation commands), below 100 simulated DB operations/scenario. Queries had a 1.5s timeout, connection timeout 3s and process watchdog 45s. No statistics were reset. Local server stopped after runs.

| Scenario | Setup executions attributed to service_role | Main executions recorded | Rollback delta | Raised errors |
|---|---:|---:|---:|---:|
| Setup → synthetic function raises 40001 → rollback, ×10 | 10 | 0 | 10 | 10 |
| Setup → successful SELECT → explicit rollback, ×10 | 10 | 10 | 10 | 0 |
| Setup → successful SELECT → commit, ×10 | 10 | 10 | 0 | 0 |

Procedure: `BEGIN`; execute a SELECT setting search_path, role, empty synthetic JWT claims and method; issue main statement; `ROLLBACK` or `COMMIT`. Observe from another connection after the worker disconnects so statistics flush. No PostgREST server was involved: this validates PostgreSQL counter semantics for the documented transaction sequence, not production transport behavior. A synthetic failing function is not the production subscription function. No production load was generated.

A fourth, minimal revision fixture used **one sequential worker**, two transactions and fewer than 25 commands. A synthetic begin updated revision0→1 and returned1, then explicitly rolled back. A subsequent apply compared returned1 with persisted0 and raised40001. Result: `returned_revision=1`, `persisted_revision=0`, `concurrent_workers=1`. A30s process watchdog and1.5s statement timeout bounded this scenario. This shows that **stale text alone cannot prove concurrency** if successful begin transactions were deliberately rolled back. It does not show that PostgREST production used rollback mode. A global always-rollback setting would also prevent expected successful subscription writes, so known successful state changes argue against a persistent global setting; selective/historical behavior needs effective configuration evidence. The local fixture is not a replay of the actual RevenueCat SQL.

A fifth scenario modeled the **upstream40001 retry boundary**, capped at10 attempts under30s process/1.5s statement limits, fewer than60 commands. One logical RPC retained argument revision1 while the database held revision2. Each retry began a new transaction, set service-role request variables, called the same failing apply and rolled back. Result: **1 logical request,10 setup executions,10 rollbacks,10 errors,0 begin replays**. The10 iterations took15.12ms on this local fixture; this small sample is **not a sustained benchmark** or hosted capacity measurement. The actual PostgREST binary/hasql library was not executed; Docker engine was unavailable, so a bounded Node driver modeled the verified source boundary instead. No unbounded reproduction was attempted.

Scratch reproduction and results are in `%TEMP%\sleepy-service-role-investigation\` (`reproduce.mjs`, `reproduction-results.json`, `revision.mjs`, `revision-reproduction.json`, `retry.mjs`, `retry-reproduction.json`); new dependencies installed there only, not in repository manifests. Database files are synthetic. The new diagnostic SQL also ran inside its read-only transaction on this local server: optional extensions absent, pg_stat_statements present, and synthetic cron catalog branches all passed. The final SQL was rechecked with pgss and cron fixtures. This is syntax/behavior validation, not proof of production catalog privileges or version equivalence to17.6.

## Quantitative feasibility

Use N=98,371,283 **setup statement executions**, not 4× that number because the statement calls set_config four times. Rollback count 98,353,237 differs by 18,046, but those counters can cover different periods. Needed rate is N/T. Workers below assume one counted setup per HTTP transaction and a sustained **100ms** round trip (10 ops/s/worker), ignoring backoff/provider latency; they are illustrative lower requirements, not measured latency or platform capacity.

| Required completion period | Required setup executions/s | Sequential 100ms workers required |
|---|---:|---:|
| 1 second | 98,371,283 | 9,837,129 |
| 1 minute | 1,639,521.383 | 163,953 |
| 1 hour | 27,325.356 | 2,733 |
| 6 hours | 4,554.226 | 456 |
| 12 hours | 2,277.113 | 228 |
| 24 hours | 1,138.557 | 114 |
| 48 hours | 569.278 | 57 |
| 18 days | 63.253 | 7 |
| 19 days | 59.924 | 6 |

The exact Dec 2 reset time was not supplied, so Dec 2→20 is modeled as **18–19 days**. This window applies to statement statistics; the null database reset does not establish the rollback period. If some counter entries have later `stats_since` or were evicted, their active period may be shorter.

At 1, 5, 10, 20, 50, 100 and 200ms/transaction, one sequential worker needs respectively **1.14, 5.69, 11.39, 22.77, 56.93, 113.86 and 227.71 days**. Full-window completion requires average latency ≤15.8–16.7ms; 48h requires ≤1.76ms. A continuous nearby direct DB client could be much faster than external HTTP, so a single loop cannot be universally ruled out. An ordinary external sequential HTTP loop at 20–200ms cannot complete this volume even over 18–19 days. For reconciliation including provider round trips, these optimistic latencies are particularly unrealistic.

No exact Supabase Edge runtime duration is assumed. If one **external** worker lived only400s,10 ops/s yields4,000 setups, requiring **24,593 worker lifetimes**; at150s it yields1,500, requiring **65,581 lifetimes**. These illustrative HTTP-worker bounds **do not apply to an internal PostgREST retry that survives its caller**. That distinction makes the leading hypothesis mathematically different from a missing application loop.

For an internal DB retry with a hypothetical mean1ms/attempt (1,000/s), the required concurrent retry workers for the periods1s,1min,1h,6h,12h,24h,48h,18d and19d are respectively **98,372;1,640;28;5;3;2;1;1;1**. A single worker needs27.33h at1ms,54.65h at2ms,5.69days at5ms or11.39days at10ms. At0.1ms it needs2.73h. These latency assumptions are estimates, but show **one or a few internal workers are compatible**, unlike tens of millions of external invocations. Short local timing supports plausibility only; production rate/backends/CPU are missing. A1Hz source by itself remains incompatible.

### Candidate-specific bounds and compatibility

For any unscheduled candidate **without internal amplification**, required invocation rate over **each** period above is `required_setup_rate / Q`; with duration L seconds and sequential transactions, required concurrent transaction workers are `ceil(required_setup_rate × L)`. Q values bound application-issued requests only. Affected PostgREST stale-apply retries are the explicit exception and are evaluated separately.

| Candidate | Q / sustained rate under stated assumptions | Minimum invocations/devices or duration for N | Assessment |
|---|---|---|---|
| **PostgREST stale-apply retry** | One RPC can have unbounded transaction attempts on affected build | One persistent worker at1ms/attempt≈27.33h; at5ms≈5.69days; no begin repetition required | **HIGH leading explanation**, needs historical hosted version/backend correlation. Could be seeded by any reconciliation caller below. |
| Hourly maintenance | ≤52 per invocation; ≤0.0144/s average | ≥1,891,756 runs; hourly ≈216 years. 18–19 days produces ≤22,464–23,712 operations. | RULED OUT as sole source at supplied hourly cadence. Extra external invocations remain unmeasured. |
| Reminder idle, N=1 | ≤3/min =0.05/s | ≈62.4 years; ≤77,760 in 18 days | RULED OUT as sole source at observed size/cadence. |
| Reminder N=5, not due | ≤11/min=0.1833/s | ≈17.0 years; ≤285,120 in 18 days | Same; enabled settings supplied as **1**, not 5 accounts=5 preferences. |
| Reminder due with cleanup | ≤1+5N+W+T per tick | To average 63.25/s at one tick/min requires ≈3,795 ops/tick; at N=1 requires ~3,789 cleanup operations/tick | No supplied token cardinality supports this; repeated successful cleanup depletes tokens. Failed cleanup stays eligible but later tick only. LOW externally driven/large historical population; normal tick RULED OUT. |
| Sound polling | 4 PostgREST/20s=0.2/s/device; 5 total service calls includes Auth | ≥2,847 devices continuously for 48h, or ≥317 devices for 18d; 1 device ≈15.6 years | Normal small-user polling LOW. Device numbers do not establish all transactions roll back. |
| Purchase reconcile/restore | ≤2 PostgREST per request | ≥49,185,642 actions, 284.64 actions/s over48h, 31.63/s over18d | No local action/retry source supports this. Failed begin can consume Q=1 and requires more actions; limiter doesn't bound failed traffic. LOW as known app behavior. |
| Prepare/transfer | ≤4 per action | ≥24,592,821 actions; ≥142.32/s over48h | User-triggered, no internal rescheduling. LOW. |
| Webhook, extreme U=20 | ≤42 per invocation | ≥2,342,174 deliveries; ≥13.55/s over48h | Far above supplied inbox/event/revision evidence; unknown failed-before-accept traffic can't be inferred from inbox. LOW. |
| Sleep notification | ≤8+W+T+2L (historical +1) | At illustrative Q=10, ≥9,837,129 trigger deliveries; at48h ≥56.93 invocations/s | ~965 retained sleep rows cannot alone prove lifetime writes, but no feedback driver or supplied churn supports this. LOW. |
| Family notifications | ≤5+W+T | At Q=5 ≥19,674,257 actions;48h ≥113.86/s | Finite sends/cleanup, no driver; LOW. |
| Native push test / old send-push | ≤1+T / ≤1+W | At Q=1 N invocations, 569.28/s over48h | Requires external mass invocation, not contained loop. Historical gateway exposure unknown: LOW. |
| Apple erasure / diagnostic script | 1 / ≤2 PostgREST | N erasure requests / ≥49.19M diagnostic launches | No looping driver; erasure RPC normally commits. LOW. |
| Password script | 0 explicit PostgREST; 1 Auth Admin | Cannot derive N from these requests without Auth internal behavior | RULED OUT as explicit setup-loop implementation, not all possible Auth infrastructure activity. |
| Client duplicate downloads | Authenticated; sample 47 non-OPTIONS/s, including Auth | 47/s continuous18d=73.09M total requests, **not service-role requests** | CONFIRMED separate inefficiency; RULED OUT as direct privileged explanation. Can add database/Realtime load indirectly. |
| External failed RPC / direct DB loop / internal worker | Q and cadence unknown | Must meet N/T table; one sub-16ms sequential DB loop could meet full window | MEDIUM transaction-pattern class; individual source INSUFFICIENT EVIDENCE. |

Examples for all periods: if maintenance were externally invoked at Q=52, divide the rate table by52 (1,891,755.4 invocations/s for1s, 31,529.3/s for1min, 525.49/s for1h, 87.58/s for6h, 43.79/s for12h, 21.90/s for24h, 10.95/s for48h, 1.216/s for18d). Those are not the observed hourly schedule. The same formula covers all finite fan-out candidates without inventing undocumented global RPS limits.

For stale applies, each successful begin enables one **application-issued apply request**, but that request may be retried indefinitely by affected server code. Five accounts at nominal30/min cap nominal begins, **not SQL retry attempts**. Supplied lifetime revisions1,019 are compatible with one or a few looping applies. Transfers also increment revision, so revision sum is not a clean begin count. “Normal external workload fails the volume test” remains supported; “RevenueCat cannot generate98M transactions” is not supported.

The 1.7545M ms of setup SQL time averages about **0.0178ms/setup**. It is not end-to-end latency and cannot justify a 56k/s HTTP loop. Total recorded SQL9.147M ms≈2.54h over the collection window likewise cannot explain CPU saturation timing or account for failed statements excluded from execution totals.

## Hypothesis assessment

| Hypothesis | Rating | Supporting evidence | Contradicting/limiting evidence; next discriminator |
|---|---|---|---|
| PostgREST internally retries stale revenuecat_apply40001 | **HIGH leading historical explanation; not CONFIRMED** | Official advisory, version-specific upstream source, exact Sleepy exception, cached14.5 hint, bounded model and counter semantics | Current/historical hosted build unverified;52k log count/1Hz display not reconciled. Need backend-correlated SQLSTATE/cadence, lifecycle/version and CPU timeline. |
| Successful setup then failed operation explains main-query count discrepancy | CONFIRMED mechanism; HIGH within leading hypothesis | Documentation + real PG reproduction; dominant setup and rollback totals | No aligned historical deltas/caller. Need Q1/Q4/Q5/Q7 logs and role-specific snapshots. |
| Setup then intentional rollback explains bulk activity | MEDIUM mechanism candidate; origin INSUFFICIENT EVIDENCE | Same count shape reproduced without errors; errors much fewer than rollbacks | No repository tx=rollback driver/config evidence. Obtain effective PostgREST configuration and internal worker attribution. |
| Bulk setup and bulk rollbacks share a producer | HIGH working hypothesis | Near ratio plus known retry chain predicts this shape | Reset windows differ; totals alone cannot prove exact matching. Need simultaneous interval correlation. |
| Millions of independent RevenueCat reconciliations generated98M | LOW; normal external cadence RULED OUT | Source has concurrent callers | Revisions/invocations oppose independent jobs, but **do not oppose replays of one apply**. |
| Repeated begin failures/53000 from external or old caller | LOW | Failing begins avoid both revision increment and execution stats, reproducing shape | No high-frequency driver identified; seven-day logged volume far smaller. SQLSTATE/API timeline decisive. |
| Maintenance every second | RULED OUT for supplied retained cron history | Would fit isolated one-second error cadence mechanically |168 hourly runs,24/day, no cron overlaps. Extra/manual endpoint invocations outside cron not ruled out. |
| Reconciliation overlap causes sampled stale errors | MEDIUM historical attribution; CONFIRMED possible mechanism | Exact exception, independent begin/apply, concurrent callers, observed stale text | Driver/version/timezone and revision-period reconciliation missing. Returned-but-rolled-back begin also reproduces stale mismatch sequentially. No proof all52k share cause. |
| Reminder cleanup/notification feedback caused bulk churn | LOW; direct recursive path RULED OUT in reviewed code | Failed markers/cleanup can leave work eligible; historical weaker auth | No in-call reselect or sleep write; low current size/cadence. Need old invocation/token counts. |
| Realtime authorization rollback/internal polling caused bulk setup | LOW attribution | Internal workers can do DB work outside gateway logs; Realtime elapsed time high | service_role grouping is not evidence of client authorization; WAL call count is far smaller. Need version-specific component attribution, not assumption. |
| Known dependency retry defect interacts with Sleepy's custom40001 | CONFIRMED defect class; HIGH project hypothesis | Official advisory/upstream patch, exact custom error present | Need actual served build and historical backend confirmation; not a finding of generic Supabase infrastructure failure. |
| External automation/historical administrative operation | INSUFFICIENT EVIDENCE | Not fully observable from repo; direct DB loop feasible | No execution record. Review existing run logs/platform audit and ask support if retained evidence missing. |
| Current app duplication | CONFIRMED from supplied API sample and previous local work |47 non-OPTIONS in1s and repeated query categories | Mostly caller-JWT operations; separate from privileged bulk source. |
| Realtime is CPU-warning root cause | INSUFFICIENT EVIDENCE |65.6% recorded SQL execution time, active≈2 calls/s | Elapsed time includes waits and excludes failed statement time; warning timestamps/compute CPU split missing. |
| Stale retry storm contributed substantially to CPU warnings | MEDIUM | Repeated transaction abort/setup work fits CPU load; failed query time omitted from successful pgss totals | Need warning UTC times and interval/backend CPU correlation; cannot quantify contribution. |
| Extreme bulk rollback incident active in latest windows | HIGH evidence against, bounded to observations |0 then5 rollbacks in78/730s | Short windows miss bursts and don't prove remediation. Repeat sampling and alerts. |

### One incident or several?

1. Bulk setup and bulk rollback likely share the internally retried stale-apply producer; **HIGH hypothesis**, not confirmed.
2.52,082 logged errors may contain subscription and unrelated failures. Exactly how many belong to the bulk incident remains **INSUFFICIENT EVIDENCE** because periods/log completeness differ. The leading chain **can connect them**; retained entries are only0.053% of cumulative rollbacks if compared directly, which requires explanation rather than automatic separation.
3. Sampled stale errors identify the revision-fence failure class and may be a visible portion of the same amplified incident. **MEDIUM** that overlap originally seeded it; the retry can persist without further overlap. They are not safely dismissed as a separate harmless low-volume problem.
4. Retry churn is a **MEDIUM** CPU-warning hypothesis, with Realtime and other workload contributions unresolved until time correlation.
5. App request duplication is **CONFIRMED** independently and remains in deployed build56, while local reductions are unshipped. It is a distinct direct source of authenticated work and may amplify Realtime load.

## Remaining evidence and priority

**First: preserve and attribute, before changing behavior.** Owner should run the new read-only SQL twice5–15min apart and the log queries. No production operation is authorized for this agent. Required evidence:

1. **Historical and current hosted PostgREST build/patch**, whether its transaction runner retries40001, and component restart/replacement times (including compute/Pro upgrade). Cached14.5 alone is insufficient. Exact reset instants, per-entry stats_since, eviction/tracking settings and matching role/queryid/rollback deltas remain necessary.
2. First and last UTC high-churn interval. Current logs' retention/coverage for Dec2–20, actual counts by source, SQLSTATE and endpoint/status; distinguish 40001 stale text,53000 rate limit,57014 cancellations and pre-DB PGRST errors.
3. CPU-warning UTC times, compute size and changes around Pro upgrade, CPU user/system/iowait, memory/I/O/connection charts, Realtime connection/WAL workload and interval execution deltas. Pro plan upgrade alone does not establish compute size.
4. Actual Edge deployment/version times and hourly/minute invocation counts for maintenance,reconcile,webhook,reminder,sleep-notify,sound and retired broadcast. Include pg_net HTTP completion/timeout aggregates, not just successful pg_cron enqueue durations. Do not export HTTP headers/body or queue URLs.
5. Backend/session-correlated stale errors and replay cadence (Q7), matching to internal component/version; same RPC replay versus independent jobs. Effective PostgREST db-tx-end/pre-request config also distinguishes alternate mechanisms. Catalog role attribution alone cannot supply this.
6. Aggregate account creation/deletion/reset history and lifetime period for1,019 revisions; sanitized replay/test/automation and administrative configuration history, including previously documented unattributed gate change. Do not request customer IDs.

**Then, subject to approval (nothing implemented here):**

- **First remove the deterministic-business-error40001 retry hazard through a reviewed error contract**, keeping the revision comparison/rejection and funding/ownership protections intact. Use a non-retryable business-conflict SQLSTATE/HTTP409 contract with matching Edge/client classification, and verify behavior on the actual hosted PostgREST build. This is a recommendation, not an implemented SQL patch. Confirm an appropriately patched hosted version with support; conflicting16/17 docs prevent an unverified blanket upgrade instruction. A running old request may require separate operator containment even after code changes; no termination/restart is performed or authorized here.
- Then harden reconciliation: atomic durable claims, per-user coordination, bounded attempts/backoff/jitter and reliable diagnostics. Single-flight alone does not cure an already looping stale apply. Do not make stale apply succeed or assign ownership on uncertainty.
- Review the1s maintenance HTTP timeout separately; align enqueue/response/Edge-completion monitoring and avoid replaying work simply because the dispatch client timed out. Current hourly retry logic remains a recurrence risk.
- Complete existing Phase1/2 real-device, sharing/revocation/payment/native acceptance gates; deploy approved changes in stages after the current submission constraints permit. Keep proposed indexes/trigger/reminder work separately reviewed. Avoid implementing a broad SQL change as a speculative cure for98M.
- Require authenticated/secret-scoped entrypoints, bounded batches/deadlines and maximum concurrency for all privileged jobs; retired legacy handlers should be verified against actual deployed versions.
- Audit operator-script credential hygiene separately without executing scripts or exposing values. Do not rotate keys merely because an unexplained counter is large.

### Monitoring and automatic safeguards proposed for review

Persist minute-level role/category statement deltas and commit/rollback deltas with reset identity, alongside gateway/Edge statuses, queue age and UTC CPU charts. Record bounded low-cardinality RPC stage/outcome/SQLSTATE and deployment version; no identifiers or tokens. Alert on persistent abnormal deltas rather than cumulative totals. An initial investigation trigger could be rollback >10/s for5min or >10× a measured baseline; tune after observing real workload, not as a claimed safe limit.

Add maximum invocation batch/attempt budgets, durable leases with expiry and idempotency, jittered retries and per-job concurrency caps. A circuit breaker should pause **new background reconciliation work**, preserve pending work and alert an operator; it cannot be assumed to stop an already looping PostgREST transaction runner. Likewise, a per-statement timeout is not a whole-request retry budget when every fast attempt starts another statement. Containment of an existing loop needs separately authorized, accurately attributed operator action. Safeguards must not disable access checks, remove RLS, change funding ownership or blindly replay a timed-out purchase. Alert on inbox age independently of delivery-attempt counter because maintenance does not increment that counter. Never reset statistics as a mitigation.

## Recurrence and readiness

The custom40001 guard remains in source; if production uses an affected retrying build, one future stale request can restart bulk churn. Even on a non-retrying build, overlap and unbounded retries **across maintenance invocations** remain availability risks. Duplicate client work remains deployed. Quiet snapshots do not demonstrate removal of the SQLSTATE/version hazard. No evidence here establishes incorrect funding writes; the revision fence protects against stale overwrite. Static inspection is not proof every production payment state is correct or convergence never stalled.

Recommendation: **NO-GO for expanded public rollout until the40001 retry hazard/version is addressed and verified; leave the existing submission untouched.** Obtain interval/backend/CPU evidence, resolve error-contract and concurrency/retry gaps through approved changes, and satisfy existing real-device/rollout gates. No arbitrary readiness score is assigned and build56 submission was not changed.

## Sanitized support enquiry draft — not sent

This requests confirmation of a documented dependency interaction, **not an assertion that the hosted build is known**. Attach only sanitized aggregate outputs after owner review. Not sent.

> Subject: Suspected custom40001 PostgREST retry loop:98M service_role setups/rollbacks, PostgreSQL17.6
>
> Our service-only revenuecat_apply raises custom40001 on a deterministic stale revision. Your custom-error retry advisory appears directly relevant. Please confirm the project's PostgREST build/transaction retry behavior during Dec2–20 and now, relevant restarts, and how to verify the patched hosted version. Local CLI cache saysv14.5 but is dated Aug31; we do not treat it as current. Current KB names17 as fixed; upstream16.0 already uses transactionNoRetry, so please clarify the supported hosted fix.
>
> Database122MB, roughly965 sleeps/118 feeds,5 RevenueCat accounts. Dec20 totals:98,371,283 service_role-attributed request-setting SELECT executions,1,754,507.98ms; rollbacks98,353,237; commits2,270,184. Statement reset Dec2; database reset null, period alignment unconfirmed. Accounts have1,019 revisions and successful apply132/begin528, compatible with a few apply requests internally replaying without begin. Please help attribute the setup query to component/backend and recover the high-churn interval.
>
> Recent21:43:16→21:55:26UTC (730s): +2760 commits,+5 rollbacks,+205 all-role setup,+1441 Realtime statements. Extreme historical churn was not visible then. Logged7-day PostgreSQL errors52,082; only a sample is known to be40001 “Stale reconciliation” around Dec18–19. We have not equated all errors or cumulative periods. Confirmed cron: hourly maintenance168/week and minute reminder10,079/week, no recorded cron overlaps/failures; asynchronous Edge outcomes differ. Realtime recorded SQL elapsed share≈65.6%, not CPU attribution.
>
> We have not changed SQLSTATE, terminated backends, restarted or deployed. Please advise retained backend/session evidence and stop/restart history to confirm/rule out internal replay, plus CPU correlation. We can supply sanitized role/category/queryid deltas, SQLSTATE/session aggregate timelines and CPU charts. Local PostgreSQL17.12 reproduces setup/rollback counters; a capped source-boundary model makes10 attempts from one logical stale apply without begin repeats, but is not a PostgREST binary test. No secret, raw JWT/query or customer data is attached.

## Deliverables and verification

- `SLEEPY_SERVICE_ROLE_DIAGNOSTICS.sql`: explicit read-only protection, safe metadata/settings, complete role totals plus top150 categorized statement identities, reset/eviction information, transaction/session churn, function activity, current waits/PostgREST hints and optional cron history. No production execution.
- `SLEEPY_LOGS_EXPLORER_QUERIES.md`: current documented ClickHouse syntax and verified field names; timezone, retention, missing-field, source and row-limit qualifications. Validated against official docs, **not live project execution**.
- This report: repository findings, quantified limits, new local reproduction and unresolved attribution. Application code, proposals and current submission remain untouched.

Final preservation check: all291 files in the pre-write manifest retained their original SHA-256 content. Only the three requested root-level documents were added in the repository; test scripts/dependencies/results stayed in the isolated temporary directory. Branch and HEAD were not changed.
