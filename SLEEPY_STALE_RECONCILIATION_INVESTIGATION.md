# Sleepy – Investigation: `40001 Stale reconciliation` in production

Date: 2026-12-20. Investigation only, from the repository, its Git history and the release documents in `docs/`.

**What was not done:**
- No production query was run and no production log was read.
- Nothing was modified, deployed, committed or pushed.
- No code change was made for this investigation.

**Status labels:**
- **CONFIRMED**: shown by the code, the Git history or the repo's own tests.
- **INFERENCE**: follows from the confirmed facts plus the figures you reported.
- **HYPOTHESIS**: plausible but unproven; §9 lists the read-only checks that confirm or reject it.

---

## 1. Summary

| Question | Answer |
|---|---|
| Where is the error raised? | `public.revenuecat_apply`, `supabase/migrations/20261113090000_revenuecat_verified_funding.sql:143`. It is the only occurrence of the string in the repository and in Git history (`git log -S`: introduced in `5e61782`, 2026-11-11, never changed). **CONFIRMED** |
| What does it mean? | A subscription reconciliation for one user tried to commit after a **newer** reconciliation for the same user had already started. This is a deliberate optimistic-concurrency fence that prevents an older provider snapshot from overwriting newer state. It works as designed and is covered by `tests/subscription-db.test.cjs:72-74`. **CONFIRMED** |
| Is the fence itself the bug? | **No.** The problem is that nothing prevents overlapping reconciliations for the same user. If they overlap continuously, each one is superseded by the next and fails. That is a livelock, and each attempt logs one 40001. **CONFIRMED** (mechanism) |
| What produced **one error per second**? | **Not determinable from the repository.** No code in the repo has a 1-second cadence. The only scheduler is the cron job `sleepy-subscription-maintenance`, whose schedule lives in the database, not in the repo. The release documents describe it as **hourly** on 19 Dec (16:00, 17:00, 18:00 UTC). At hourly cadence it cannot produce this pattern. **HYPOTHESIS** §4.3 lists the candidates; §9 has the queries that decide it. |
| Are the 52,082 errors related to the 98 million rollbacks? | **No. Their rates are incompatible** (§6). All 52,082 errors together explain at most **0.053 %** of the rollbacks. The near 1:1 match between rollbacks and `set_config` executions points to a different, high-volume source. **INFERENCE** |
| Is it still happening? | **Probably not right now.** Each 40001 is a rolled-back transaction. At 1 per second you would see about 180 new rollbacks in 3 minutes; you measured **0**. **INFERENCE** |
| Is the underlying weakness fixed? | **No.** The SQL is unchanged since 2026-11-13. The Edge handler changes on 19 Dec (`839dcf9`) changed only how ownership conflicts are classified. The missing single-flight, backoff, retry limit and overlap protection are still present, in this repo and (per `docs/release-handover.md`) in production. **CONFIRMED** |

---

## 2. Where the error is raised (CONFIRMED)

`supabase/migrations/20261113090000_revenuecat_verified_funding.sql`:

| Line | Code | Role |
|---|---|---|
| 97–113 | `revenuecat_begin` | Locks the account row, then checks the rate limit (104). **Unconditionally increments `revision`** (105–108). Returns the revision and the known subscription ids. Commits on its own (one PostgREST RPC = one transaction). |
| 104 | `raise exception 'Reconciliation rate limited' using errcode='53000'` | At most 30 begins per user per rolling minute window |
| 136–143 | `revenuecat_apply` | Locks the account row; **raises 40001 if `a.revision <> p_revision`** (143) |
| 144–226 | rest of `revenuecat_apply` | Validates and writes the verified snapshot. Never reached on 40001. The exception rolls back the whole RPC transaction, so **no partial write happens**. |
| 229–245 | `revenuecat_transfer` | Also increments `revision` (239), so a transfer also supersedes any reconciliation in flight |

The redefinitions in `supabase/migrations/20261221100000_sandbox_test_households.sql` (lines 154–202) do **not** touch `revenuecat_begin` or `revenuecat_apply`. They change:
- the inbox `conflict` status (154–156);
- `revenuecat_accept_event` (158–169);
- `revenuecat_finish_event` (171–176);
- the new `revenuecat_conflict_event` (178–188);
- `revenuecat_maintenance_work` (190–202).

---

## 3. Complete execution path (CONFIRMED)

Every path goes through `reconcile()` in `supabase/functions/_shared/subscriptionHandlers.ts:27-42`:

```
reconcile(user)                                   subscriptionHandlers.ts:27
  ├─ rpc revenuecat_begin      → revision N       :31   (own transaction, committed)
  ├─ provider snapshot: RevenueCat API + Apple     :38   (network; up to 25 s,
  │    verification per source                          subscriptionRuntime.ts:21-30)
  └─ rpc revenuecat_apply(p_revision = N)          :39
        → 40001 if another begin ran meanwhile (revision now > N)
```

The window between begin and apply is the duration of the provider snapshot: one RevenueCat call plus one Apple verification per source, bounded by a 25-second deadline. **Any other begin for the same user inside that window makes this reconciliation fail with 40001.**

**How 40001 surfaces:**
- **Edge Function:** `subscriptionRuntime.ts:17` maps it to `SubscriptionError(409, "subscription_operation_unavailable")`.
- **Client:** `src/services/subscriptionReconciliationService.ts:17-18` maps HTTP 409 to `PurchaseFailure("context")`. That issue is **not** final (`src/purchases/revenueCatModel.ts:29`), so it is retried within the bounded client schedule.

**Callers that can start a reconciliation for the same user concurrently:**

| Caller | Code | When | Bounded? |
|---|---|---|---|
| Client: purchase / restore / "already subscribed" | `src/purchases/revenueCatClient.ts:217-224, 246, 266, 277` → `subscription-reconcile` | User action | One call per action; serialized per device (`serial`, `moneyBusy`) |
| Client: refresh / activation retries after a purchase | `src/purchases/purchaseTestController.ts:26, 59-77, 88` | After a purchase until verified | **Yes:** 5 retries at 2, 5, 15, 30, 60 s (added in `839dcf9`, 19 Dec 15:55). No jitter. |
| Client: `prepare` | `subscriptionHandlers.ts:79` | Before every purchase | One |
| Webhook | `subscriptionHandlers.ts:115` | Each RevenueCat event, for each affected user (a TRANSFER has two) | Delivery retries controlled by RevenueCat (finite) |
| Maintenance, event path | `subscriptionHandlers.ts:136-142` + `revenuecat_maintenance_work` (20261221…:193-195) | Every cron run: **1** event not `processed`/`conflict`, oldest `last_attempt_at` first | **No limit on retries across runs**, no backoff (§5) |
| Maintenance, user path | `subscriptionHandlers.ts:143-144` + maintenance_work (20261221…:196-201) | Every cron run: up to 5 users whose account was not touched for 2 minutes | Fenced by the 2-minute filter |
| Transfer | `subscriptionHandlers.ts:94` → `revenuecat_transfer` | User action | One |

**Nothing serializes reconciliations for one user across these callers.** The account-row lock in `begin` lasts only for that short transaction.

---

## 4. Root cause

### 4.1 Mechanism (CONFIRMED)

**Overlap.** Two reconciliations for the same user overlap: A begins with revision N, B begins with N+1, then A applies with N and gets 40001.

**Livelock.** If a driver starts reconciliations for one user **more often than one reconciliation takes**, every run except possibly the last is superseded. No run commits; each logs one 40001.

**Rate limiter interaction.** The per-user limiter (30 begins per minute) changes the pattern. After 30 begins in a window:
- further begins fail with **53000 "Reconciliation rate limited"** and do not bump the revision;
- the last successful begin can then apply;
- a single user driven at 1 Hz would show roughly **30 s of 40001 followed by 30 s of 53000 per minute**.

A steady 40001 every second for long periods therefore needs **at least two users**, for example the two users of a TRANSFER event, or several drivers. Check whether 53000 entries are interleaved in the logs (§9, Q8).

### 4.2 Why one failure leads to another (CONFIRMED)

The **maintenance event path** has no retry limit and no backoff:
- `revenuecat_maintenance_work` picks any event that is not `processed`/`conflict`, ordered by `coalesce(last_attempt_at, received_at)`, `limit 1` (20261221…:193-195). A failed event is simply picked again on the next run.
- A 40001 during that run makes `success=false` (`subscriptionHandlers.ts:139`). The event is marked `failed` (`:141`) and stays eligible.
- `attempts` is incremented **only** by `revenuecat_accept_event` (webhook deliveries, 20261221…:167), **not** by maintenance. Maintenance retries are therefore invisible in `attempts`, and no attempt limit exists.
- There is no lease or claim, so **overlapping maintenance runs pick the same event** and reconcile the same users concurrently. That is exactly the overlap that produces 40001.
- At hourly cadence this costs one wasted reconciliation per hour. At sub-minute cadence, or if runs pile up, it becomes a self-sustaining loop: overlapping runs supersede each other, so the event never succeeds and is picked again.

### 4.3 The 1-second driver (HYPOTHESIS: not in the repository)

**Ruled out from the repository:**
- **Client retries:** bounded; the shortest delay is 2 s.
- **Prior client code:** before `839dcf9` it had no automatic retry at all.
- **RevenueCat SDK listener:** `revenueCatClient.ts:128-135` only refreshes customer info and never reconciles.
- **Native iOS code:** no reconcile call.
- **Phase 1 and Phase 2 performance changes:** they did not touch any subscription file. `git status` shows `src/purchases/*`, `supabase/functions/_shared/subscription*`, and `revenueCatService.ts` unmodified.

**Candidates, in order of likelihood:**
1. **The `sleepy-subscription-maintenance` cron schedule was sub-minute during part of 18–19 Dec.** pg_cron accepts a `'1 seconds'` style interval. Runs that take longer than the interval overlap, and the unbounded event retry (§4.2) keeps the loop alive.
   - **Timing fits:** the 13:12 UTC examples on 19 Dec fall between the sandbox TRANSFER received at 12:49 UTC and its processing at 15:00 UTC (`docs/release-handover.md:111`). A TRANSFER has two affected users, which also fits the rate-limiter arithmetic in §4.1.
   - **Against it:** the same document records hourly runs at 16:00–18:00 UTC.
2. **A manual or scripted test loop** (rehearsal, acceptance testing, load test) that called `subscription-reconcile` or the maintenance endpoint about once per second, outside this repo.
3. **A different project.** The release documents mention a hosted test project used for rehearsals. Confirm the logs came from the production project.

Section 9 lists read-only, aggregate-only checks that decide between these without reading personal data.

---

## 5. Retry behaviour

### 5.1 Can a failed reconciliation immediately retry with the same stale state?

**No.** **CONFIRMED.**
- `reconcile()` itself never retries.
- Every attempt by any caller starts with a new `revenuecat_begin`, which gives a new revision and a new list of known ids, and then fetches a **new** provider snapshot.
- A revision is used for exactly one apply.
- What the client's activation retries reuse is the purchase proof (`intentId`, `transactionId`, `revenueCatClient.ts:202-205, 259-260`). That is intentional: it lets the server bind the correct transaction. It is not stale state.

The risk is therefore **livelock under overlap**, not reuse of stale data.

### 5.2 Retry limits, backoff, concurrency

| Path | Retry limit | Backoff | Jitter | Overlap protection |
|---|---|---|---|---|
| Client activation | 5 | Fixed schedule 2–60 s (≈ 2 min) | **None** | Per device only |
| Client purchase/restore | 1 per user action | n/a | n/a | Per device (`moneyBusy`) |
| Webhook | RevenueCat's own (finite) | RevenueCat's own | n/a | Inbox row lock in `accept_event` only; not across reconcile |
| Maintenance, events | **None (unbounded)** | **None** (rotation by `last_attempt_at`) | **None** | **None** (no lease; overlapping runs take the same event) |
| Maintenance, users | Implicit (2-minute filter, 5 per run) | Effectively 2 min | None | **None** across runs |
| Per-user server limit | 30 begins/min (53000) | n/a | n/a | Caps the damage; not a scheduler |

### 5.3 Correctness under the failure

**Subscription correctness was not compromised by these errors.** **CONFIRMED** from the code.
- A 40001 rolls back the entire apply transaction, so no partial funding write is possible.
- The newer reconciliation, when it commits, writes current provider state.
- Purchase intents are consumed exactly once (lines 145–157, 171–182).
- Funding upserts are idempotent on `(provider, environment, external_transaction_id)` (199–204).

**The cost is availability and resources:**
- provider API calls and Apple verifications per attempt;
- Edge Function invocations;
- CPU;
- delayed convergence: a webhook event that never succeeds leaves that user's state as of the last successful reconciliation.

---

## 6. Are the 52,082 errors related to the 98 million rollbacks?

The quantities, using only your figures:

| Quantity | Value |
|---|---|
| Logged PostgreSQL errors, 7 days | 52,082 |
| …if all were 1 Hz | 52,082 s ≈ **14.5 hours** of continuous errors. This fits "concentrated around 18–19 Dec". |
| Maximum possible 40001 in 7 days at 1 Hz | 604,800 |
| Cumulative rollbacks (`xact_rollback`) | 98,353,232 |
| Cumulative `set_config` executions | 98,371,209 (rollbacks + 17,977, a 0.018 % difference) |
| Errors as a share of rollbacks | 52,082 / 98,353,232 = **0.053 %** |
| Even 7 full days at 1 Hz | 604,800 / 98.35 M = **0.61 %** |
| Duration a 1 Hz source needs for 98 M | 98.35 M s ≈ **3.1 years** |

**Conclusion (INFERENCE):** the stale-reconciliation errors **cannot** account for the rollbacks.

**Why the rollbacks and errors are different things:**
- **Most rollbacks are not errors.** A rollback is counted for every transaction that ends in ROLLBACK, including ones a client ends deliberately. Those are never logged as errors, so no logging limit is needed to explain the gap.
- **One error does add one of each.** Each 40001 contributes exactly one rollback and, through PostgREST's per-request setup, one `set_config` execution. That share is negligible.
- **The 1:1 ratio points to one source.** Rollbacks and `set_config` executions match almost exactly, so something runs **one `set_config` statement per transaction and then rolls back**, at high volume. That is consistent with a Supabase platform component that switches role and JWT claims per check and always rolls back. Realtime authorization and RLS checks behave like this. This is a **HYPOTHESIS** to verify with Q2 and Q3 in §9 (which role executes the statement). Phase 1 found the client churned Realtime channels heavily, which would fit.
- **The rate is unknown until `stats_reset` is read.** For example, over 40 days, 98 M is about 28 per second on average. That is far above anything subscription code does. Your measurement of 0 rollbacks in 3 minutes means that source is also idle at the moment, so it is bursty or tied to connected clients.
- **CPU warnings** are more plausibly linked to the high-volume rollback source and the break trigger (Phase 2 report §3.3) than to about 14 hours of one call per second.

**Do not assume one root cause.** The checks in §9 attribute each counter separately.

---

## 7. Can Supabase logging explain the differences?

1. **Different measures.**
   - `xact_rollback` counts every rolled-back transaction since `stats_reset`.
   - The logs contain only statements that raised an error (`log_min_messages`), within the retention period of your plan.
   - Rollbacks without an error never appear in the logs. **This alone explains the 98 M versus 52 k gap.**
2. **Retention and query limits.** The Logs Explorer keeps a plan-dependent number of days and returns a capped number of rows per query. A list of consecutive seconds may be a page of a larger set. Treat log counts as a **lower bound**; use aggregate `count(*)` queries in the Logs Explorer and the cumulative statistics views as authoritative. Check the exact retention and row limits for your plan in the Supabase documentation; they were not verified here.
3. **Second-resolution timestamps.** Two errors within one second display as the same second. "Exactly once per second" should be verified with a per-second `count(*)` (§9, Q8).
4. **Counters persist; logs expire.** "52,082 in 7 days" can be correct while the cumulative counters include much older activity.

---

## 8. Proposed solution (not implemented; for review)

The changes keep the revision fence in `revenuecat_apply` exactly as it is. Stale reconciliation protection is **not removed**. They add prevention, classification and bounded retry around it.

### 8.1 Per-user single-flight lease (concurrency protection)

**Columns** on `private.revenuecat_accounts`: `reconcile_lease_until timestamptz`, `reconcile_lease_owner uuid`.

**`revenuecat_begin(p_user, p_project, p_app, p_priority text)`**, where `p_priority` is `'interactive'` or `'background'`:
- `background` (webhook, maintenance): if a lease is active, return `{"busy": true, "retryAfterMs": …}` **without** bumping the revision. The caller does not reconcile now (§8.3).
- `interactive` (purchase, restore, transfer, user refresh): always proceeds, bumps the revision and takes the lease. A user action always gets fresh state. An overlapping background run is then superseded, which is correct, and is classified as "superseded", not as an error.
- The lease lasts 60 s, above the 25 s snapshot deadline plus margin. It is released by a successful `apply` (same token) and expires on its own if the run dies.

**Effect:** background work can no longer invalidate a user's purchase, and overlapping background runs can no longer supersede each other. Correctness still rests on the unchanged revision fence.

### 8.2 Distinct, honest error classification (no silent suppression)

- **`apply` stays as it is.** It still raises 40001.
- **Edge (`subscriptionRuntime.ts:17`):** map 40001 to `SubscriptionError(409, "reconciliation_superseded")`, distinct from ownership conflicts and other 409s.
- **Webhook and maintenance:** treat `reconciliation_superseded` as **"deferred, retry later"**. The event stays pending and gets a `next_attempt_at`. It is not counted as a failure and **is still counted and emitted** as a diagnostics metric (`reconcile_superseded`), so it stays visible. It is never treated as success: an event is only marked `processed` after a reconciliation that **began after the event was received** has committed.
- **Client (`subscriptionReconciliationService.ts:17-18`):** map `reconciliation_superseded` (and 429) to the retryable issue `busy` instead of `context`. Users then see "verifying" rather than a context problem. The bounded activation schedule continues.

### 8.3 Bounded retries with exponential backoff and jitter (inbox)

**Columns** on `private.revenuecat_webhook_inbox`:
- `maintenance_attempts int not null default 0`;
- `next_attempt_at timestamptz`;
- `claimed_until timestamptz`, `claim_token uuid`.

**Claiming** (replaces the selection in `revenuecat_maintenance_work`):

```sql
update private.revenuecat_webhook_inbox e set claimed_until = now() + interval '2 minutes',
       claim_token = gen_random_uuid(), maintenance_attempts = maintenance_attempts + 1
 where e.event_id = (select event_id from private.revenuecat_webhook_inbox
                      where project_id = p_project and app_id = p_app
                        and status in ('pending','failed')
                        and coalesce(next_attempt_at, received_at) <= now()
                        and coalesce(claimed_until, '-infinity') < now()
                      order by coalesce(next_attempt_at, received_at)
                      limit 1 for update skip locked)
 returning event_id, payload_hash, affected_users, claim_token;
```

**On failure or deferral:**

```sql
next_attempt_at = now() + least(interval '6 hours',
    interval '30 seconds' * power(2, least(maintenance_attempts, 10)))
  * (0.5 + random() * 0.5)
```

This is exponential backoff with jitter, capped at 6 hours.

**Retry limit:** after N attempts (for example 12, about 1–2 days), set `status = 'dead'`. This is a new terminal status for automation only.
- Write an audit row (`webhook_retry_exhausted`) and emit an alert metric.
- An operator replay resets it.
- No subscription state changes when an event dies: the next interactive reconciliation, or the users path, still converges the account.

**Completion** requires a matching `claim_token`, so a late duplicate run cannot overwrite the result. This follows the same pattern as the reminder claims in `supabase/proposed/20261223093000_due_feeding_reminders.sql`.

### 8.4 Overlap protection for the whole maintenance run

- **Run lease:** add a singleton run lease (`private.maintenance_lease`, `until timestamptz`). Taking it is one RPC (`update … where until < now() returning`). A run that cannot take it returns 200 `{skipped: true}` immediately.
- **Cron cadence:** keep it at **≥ 1 minute**. Raise `timeout_milliseconds` on the `net.http_post` call (already recommended in `docs/release-handover.md:74`).
- **Alerts:** alert when an inbox row stays `failed` longer than 2 hours, and on any `dead` row.

### 8.5 Fresh state before every retry (keep)

- Every retry must call `begin` again and fetch a new snapshot. That is true today; add an assertion and a test so it stays true.
- Never cache `sources` across attempts.

### 8.6 Idempotency (keep, extend tests)

Keep as they are:
- idempotent funding upserts;
- single intent consumption;
- inbox `processed` and `conflict` as terminal states;
- `payload_hash` identity.

Add tests for: superseded, then deferred, then later processed exactly once; duplicate claim rejected; dead after N attempts; interactive preempts background; background never preempts interactive.

### 8.7 Client jitter

Add ±20 % jitter to `ACTIVATION_RETRY_DELAYS_MS` (`purchaseTestController.ts:26`). This keeps a user's devices from retrying in lockstep. The bound stays 5 attempts.

### 8.8 What does not change

- The revision fence and the 40001 raise.
- The 53000 rate limit: keep it; it capped the damage.
- Ownership-conflict handling.
- Server-side entitlement resolution.
- The purchase and restore flows.
- Free/Plus rules.

### 8.9 Rollout

These changes touch money paths. Use the same discipline as the performance work:
1. isolated database tests, including concurrent workers;
2. a sandbox purchase, restore and transfer matrix;
3. migration, then Edge Functions, then the client;
4. each step separately, with the existing rollback.

Not started; awaits your approval.

---

## 9. Read-only checks to confirm the cause (aggregate only, no personal data)

Run in the Supabase SQL Editor. They return counts and schedules only: no user ids, event ids, emails or payloads. Q4 lists schedules but **not** the job command, which may contain an authorization header.

```sql
-- Q1 Period behind the cumulative counters
select stats_reset, xact_commit, xact_rollback from pg_stat_database where datname = current_database();

-- Q2 Who executes set_config, and how often (normalized text, parameters stay $n)
select r.rolname, s.calls, round(s.total_exec_time) as total_ms, left(s.query, 100) as query
  from pg_stat_statements s join pg_roles r on r.oid = s.userid
 where s.query ilike '%set_config%' order by s.calls desc limit 10;

-- Q3 Subscription RPC volume
select left(query, 80) as query, calls from pg_stat_statements
 where query ilike '%revenuecat_begin%' or query ilike '%revenuecat_apply%' or query ilike '%revenuecat_maintenance_work%'
 order by calls desc;

-- Q4 Cron cadence (no command text)
select jobid, jobname, schedule, active from cron.job order by jobid;

-- Q5 Cron runs per hour, last 7 days, for the maintenance job
select date_trunc('hour', d.start_time) as hour, count(*) as runs,
       count(*) filter (where d.status <> 'succeeded') as failed,
       round(max(extract(epoch from d.end_time - d.start_time))) as max_s
  from cron.job_run_details d join cron.job j using (jobid)
 where j.jobname = 'sleepy-subscription-maintenance' and d.start_time > now() - interval '7 days'
 group by 1 order by 1;

-- Q6 Total successful begins ever, and their distribution (no ids)
select count(*) as accounts, sum(revision) as total_begins, max(revision) as max_per_account,
       percentile_disc(0.5) within group (order by revision) as median
  from private.revenuecat_accounts;

-- Q7 Inbox state (no ids)
select status, count(*), max(attempts) as max_webhook_attempts, min(received_at), max(last_attempt_at)
  from private.revenuecat_webhook_inbox group by status;
```

**Q8 (Logs Explorer):** count Postgres errors per minute for 18–20 Dec, grouped by SQLSTATE: `40001` versus `53000` "Reconciliation rate limited".
- About 30 s of 40001 alternating with about 30 s of 53000 points to one user at 1 Hz.
- A steady 60 per minute of 40001 points to two or more users or drivers.
- Also count Edge Function invocations per minute for `subscription-maintenance`, `subscription-reconcile` and `revenuecat-webhook`. The function whose rate matches about 1 Hz is the driver.

**How to read the results:**

| Observation | Conclusion |
|---|---|
| Q4 or Q5 shows sub-minute runs on 18–19 Dec | Candidate 1 (cron cadence) |
| Q5 hourly only, but Q8 shows `subscription-reconcile` at about 1 Hz | Candidate 2 (external loop) |
| Q6 `total_begins` ≫ 52 k with one large `max_per_account` | Confirms one account was driven in a loop |
| Q2: top `set_config` caller is a Realtime or other platform role with calls ≈ xact_rollback | Rollbacks come from that component, not the subscription code |

---

## 10. Files and lines referenced

| File | Lines | Relevance |
|---|---|---|
| `supabase/migrations/20261113090000_revenuecat_verified_funding.sql` | 97–113, 104, 105–108, 136–143, 199–204, 229–245 | begin, rate limit, revision bump, **raise 40001**, idempotent upsert, transfer bump |
| `supabase/migrations/20261221100000_sandbox_test_households.sql` | 154–156, 158–169, 171–176, 178–188, 190–202 | inbox statuses, attempts only on webhook delivery, finish, conflict, maintenance selection |
| `supabase/functions/_shared/subscriptionHandlers.ts` | 27–42, 31, 38, 39, 79, 94, 115, 136–145 | reconcile path, callers, maintenance loops |
| `supabase/functions/_shared/subscriptionRuntime.ts` | 17, 21–30, 37 | 40001→409 mapping, 25 s snapshot deadline, RPC wiring |
| `src/services/subscriptionReconciliationService.ts` | 13, 17–18 | client call, 409→`context` |
| `src/purchases/revenueCatModel.ts` | 29 | final issues: only `ownership`, `authentication` |
| `src/purchases/purchaseTestController.ts` | 26, 59–77, 88 | bounded client retries |
| `src/purchases/revenueCatClient.ts` | 128–135, 197–209, 217–224, 246, 259–260, 266, 277 | listener (no reconcile), reconcile calls, purchase proof |
| `tests/subscription-db.test.cjs` | 72–76 | the stale fence is tested and must stay |
| `docs/release-handover.md` | 49–53, 74, 111–116, 144 | hourly cron evidence, TRANSFER timeline, pg_net 1 s timeout |
| Git | `5e61782` (2026-11-11) introduced the raise; `839dcf9` (2026-12-19 15:55) bounded client activation and changed only conflict classification on the server | |

**Commits 18–20 Dec:**
- 18 Dec: no subscription change (`e7d02b9`, `55757f9` concern notifications and erasure).
- 19 Dec: `5ec64ee`, `2fb67c3`, `839dcf9` touched subscription code, but none changed `revenuecat_begin`/`apply` or the maintenance selection.
- 20 Dec: no subscription change.

---

## 11. Recommended next steps

1. **Run Q1–Q8** (read-only) and share the aggregate output. That identifies the 1 Hz driver and the rollback source.
2. **If the maintenance cron is sub-minute,** set it to ≥ 1 minute. This is a production change and needs your explicit approval.
3. **Approve or adjust §8.** I will then implement it with isolated database tests (concurrent workers, supersede, deferral, dead-letter, interactive-preempts-background) and present it before any deployment.
4. **Investigate the rollbacks separately,** starting from Q2. Phase 2's `SLEEPY_PRODUCTION_DIAGNOSTICS.sql` sections 04, 07 and 08 also apply.
