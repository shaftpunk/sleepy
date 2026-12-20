# Sleepy – Performance Optimization Phase 2: Database Validation and Production Readiness

Date: 2026-12-20 · Branch: `main`, uncommitted working tree · Follows `SLEEPY_PERFORMANCE_OPTIMIZATION_REPORT.md` (Phase 1)

**Scope and authorization.**
- **Not done:** no production change, deployment, commit, push or App Store action. Nothing ran against Supabase.
- **Where the work ran:** every database result below comes from throw-away local databases with synthetic data:
  - PGlite in memory;
  - a local PostgreSQL 17.12 started and deleted by the tests.
- **Untouched:** all unrelated uncommitted changes in the working tree.

**Companion deliverables:**
- `SLEEPY_PRODUCTION_DIAGNOSTICS.sql`: read-only, for the Supabase SQL Editor.
- `SLEEPY_PERFORMANCE_ROLLOUT_PLAN.md`: staged rollout, rollback criteria.
- `SLEEPY_REAL_DEVICE_TEST_CHECKLIST.md`: **not yet performed**.
- `supabase/proposed/`: migrations, rollbacks, scheduler, README.

**Labels:**
- **MEASURED (local)**: measured on this machine against synthetic data.
- **ESTIMATE**: derived from a model with stated assumptions.

**No production measurement exists yet.** Producing one is the purpose of the diagnostics script.

---

## 1. Summary

| Topic | Outcome |
|---|---|
| Phase 1 improvements | Preserved. Prediction algorithms, visual behaviour, offline behaviour and the freemium allocation are unchanged. Prediction equivalence tests still pass. |
| Database proposals | All four verified on **real PostgreSQL 17**, plus one addition (`prune_invalid_breaks`). Checked: equivalence, RLS, concurrent devices, rollback, historical edits, lost/duplicate rows. Benchmarked to 1.35 M sleeps. |
| Bug found and fixed in a proposal | The index migration **deadlocked** with concurrent sleep writes (lock order). Fixed, and the fix is proven by a mutation test. Production should use the CONCURRENTLY variant, which blocked no sleep write. |
| Reminder duplicates | New claim table and functions: eight overlapping scheduler runs claim each due reminder **exactly once**. Failed sends retry once. |
| Largest scaling risk in production today | The current break trigger scans **every** break in the database on **every** sleep write: 3.8 s per write at 270 k breaks locally. The proposal makes it ~1 ms, independent of size. Diagnostics section 11 reports the production break count. |
| Diagnostics | One read-only SELECT, 12 labelled sections, aggregate only. Tested inside a read-only transaction: no row data and no identifiers in the output. |
| Entitlement checks | Plus keeps the 5-minute bound (security). A confirmed, enforced **Free** result is now kept 15 min: **12 → 4 checks per hour** for Free users. |
| Revocation | New: the app detects lost access within **≤ 6 min** while visible (was ≤ 15 min plus no purge). After confirming against RLS it purges on-screen rows and per-baby device data. Session changes clear memory caches. |
| Tests | Suite **612 pass, 0 fail**, 10 skipped (real-PG tests; run separately: **10/10 pass**). No assertion removed. The 5 mobile-layout failures are **harness defects**. Two new mock gaps (from the Phase 1 changes) are fixed. |
| Request counts | Home visible 60 min: **456 → 39** (Phase 1 was 31; +8 for the access probe). Per active user per day: **≈ 1,200 → ≈ 280–380 (ESTIMATE, −70–77 %)**, not −93 %. |
| Readiness | Production as it runs today: **38/100** (unchanged; nothing deployed). This working tree, verified locally: **≈ 72/100**. After diagnostics and 4a–4d with 24 h clean monitoring: **≈ 80/100**. After web + build 57 pass the device checklist: **≈ 85/100**. All ESTIMATES (§11). |

**GO / NO-GO:** see §12. In short:
- **GO:** run the diagnostics now.
- **Conditional GO:** database steps 4a–4d, one at a time, each gated by a diagnostics section.
- **NO-GO:** web deploy, until the real-device checklist passes on a preview.
- **NO-GO:** iOS build 57, until build 56 clears review and the checklist passes on TestFlight.

---

## 2. Preserved Phase 1 improvements

- **Prediction equivalence:** `tests/sleep-history-equivalence.test.cjs` passes unchanged. That means 5 seeds × 150 random writes, remote events, deletes and reconnects, with byte-identical `calculateNextSleep` / `calculateDailySleepForecast` output.
- **No algorithm change:** no algorithm, threshold, model input, visual element or Free/Plus allocation changed in Phase 2. The Free entitlement change (§5) only alters **how long a Free answer is trusted**, never what Free unlocks.
- **No new persistent storage** of sleep or feed history (§7). The cold-start 35-day download stays.
- **Resume:** still 13 requests after 60 min background, accepted as instructed.

---

## 3. Database changes

### 3.1 The changes

| ID | File (`supabase/proposed/`) | What it does |
|---|---|---|
| 4a | `20261223090000_performance_indexes.sql` | 7 supporting indexes, each created only if no equivalent exists. A CONCURRENTLY variant is at the bottom. |
| 4b | `20261223091000_incremental_break_invalidation.sql` | `private.invalidate_breaks()` re-checks only the breaks next to the written row, instead of all breaks. Adds `public.prune_invalid_breaks(p_limit)` (`service_role`). |
| 4c | `20261223092000_recent_short_wakes.sql` | Bounded interrupted-sleep read (SECURITY INVOKER, caller's RLS). |
| 4d | `20261223093000_due_feeding_reminders.sql` + `functions/check-feeding-reminders` | Set-based due query, plus exactly-once claims (`private.feeding_reminder_claims`, `claim_feeding_reminders`, `complete_feeding_reminder`). |

**Renumbering:** the proposals were renumbered from `20261221…` to `20261223…` because `20261222100000_guardian_consent.sql` already exists. Every reference was updated.

### 3.2 Verification matrix

PG = `tests/proposed-postgres.test.cjs` (real PostgreSQL 17.12). PGL = `tests/proposed-db.test.cjs` (PGlite). All pass.

| Requirement | 4a indexes | 4b break trigger | 4c `recent_short_wakes` | 4d reminders |
|---|---|---|---|---|
| Functional equivalence | Schema-only. Identical query results (bench "identical_rows") | PGL: 4 seeds × 220 random steps; after **every** step, breaks identical to today's trigger | PGL: identical rows to the `short_wakes` view since a time. Bench: identical at 30/365/1,095 days | PGL: due set identical to what today's per-setting loop sends |
| Household isolation and RLS | No policy or grant change | Trigger is SECURITY DEFINER as today; RLS on `sleep_breaks` unchanged | PGL + PG: outsider and other household get 0 rows; SECURITY INVOKER | All functions `service_role` only; app roles rejected (PGL); claims table has RLS, no grants |
| Concurrent multi-device writes | PG: create/drop (both variants) under 4 writers: no deadlock or failed write | PG: 6 concurrent devices, no lost or duplicate sleep or break; known 2-device race documented (§3.5) | Read-only | PG: 8 overlapping scheduler runs → each reminder claimed exactly once |
| INSERT / UPDATE / DELETE | n/a | PGL random steps: insert, start/end edits, soft delete/undelete, **baby transfer**, hard delete, multi-row day shift | n/a | New feed after a claim → claimed again (PGL) |
| Transaction rollback | n/a | PG: rolled-back transaction restores sleeps and breaks exactly (today and proposed) | n/a | Released claim retried exactly once (PG, PGL) |
| Historical edits and corrections | n/a | PG: 10-step edit/correction script, identical breaks and expected deltas today vs proposed | Same view semantics | n/a |
| No lost or duplicated records | PG under load | PG + PGL | n/a | PG: no duplicate claim across 8 runs; stale token cannot complete; lease expiry retries once |
| Migration and rollback under load | PG | PG | PG | PG |
| Rollback restores today | PGL: definitions restored | PGL: function restored verbatim; `prune_invalid_breaks` dropped | PGL | PGL: functions and claims table gone |

### 3.3 Benchmarks (MEASURED, local PostgreSQL 17.12, 16 logical CPUs, synthetic, no network)

The machine also ran browser tests during parts of these runs. Absolute numbers vary up to about 2× between runs; the scaling shape does not.

**Sleep write (insert median), as the database grows.** "Other babies" are families unrelated to the writer.

| Other babies | Sleeps | Breaks | Today | Today + indexes | Proposed (p95) |
|---|---|---|---|---|---|
| 10 | 6,325 | 1,265 | 13.5 ms | 11.6 ms | **1.05 ms** (1.36) |
| 100 | 46,825 | 9,365 | 93.9 ms | 85.3 ms | **1.18 ms** (1.72) |
| 1,000 | 451,825 | 90,365 | 1,016 ms | 918 ms | **0.95 ms** (1.57) |
| 3,000 | 1,351,825 | 270,365 | 3,789 ms | 2,139 ms | **1.11 ms** (2.16) |

- **Today:** cost grows linearly with the total number of breaks in the database, roughly 14 µs per break here. That is for every sleep insert or update, by any family.
- **Proposed:** constant.

**Interrupted-sleep read (one baby, under RLS).**

| History | View, unbounded | View + filter | `recent_short_wakes` | Same rows |
|---|---|---|---|---|
| 30 days | 3.6 ms | 3.4 ms | **2.2 ms** | yes |
| 365 days | 29.5 ms | 20.8 ms | **2.2 ms** | yes |
| 1,095 days | 84.0 ms | 50.2 ms | **1.7 ms** | yes |

**Reminder scheduler (one tick).**

| Enabled settings | Due | Proposed due query | Today's loop: DB time (estimated from a sample) | Today's round trips |
|---|---|---|---|---|
| 1,000 | 20 | **1.9 ms** | 599 ms | 2,001 |
| 10,000 | 200 | **32 ms** | 5,395 ms | 20,001 |
| 20,000 | 400 | **88 ms** | 10,209 ms | 40,001 |

`claim_feeding_reminders` for up to 5,000 due rows at 20,000 settings took 85 ms.

**Migration execution time and locking** (1.35 M sleeps, 270 k breaks, 198 k feeds):
- **Lock probe:** a sleep write started during the statement, with `lock_timeout = 200 ms`. "Blocked" means it hit the timeout.
- **Unblocked baseline:** the proposed trigger was installed during this section, so an unblocked write takes about 1 ms.

| Step | Duration | Concurrent sleep write |
|---|---|---|
| 4a, in one transaction (`…performance_indexes.sql`) | 2.9 s | **waited 2.9 s** (SHARE lock on `sleep` while building) |
| 4a, CONCURRENTLY, 7 statements | 2.6 / 0.56 / 1.2 / 0.71 / 0.04 / 0.02 / 0.01 s | not blocked (each) |
| 4b trigger function | 4 ms | not blocked |
| 4b rollback (today's function) | 1 ms | not blocked |
| 4c | 6 ms | not blocked |
| 4d | 42 ms | not blocked |
| `prune_invalid_breaks` full scan | 3.7–8.5 s (two runs) | row locks only on deleted breaks |
| Rollbacks 4d / 4c / 4b | 7 / 1 / 3 ms | not blocked |
| Rollback 4a, in one transaction | 2.0 s | **blocked** (DROP INDEX takes ACCESS EXCLUSIVE) |

**Conclusion:**
- In production, run 4a and its rollback **only as the individual CONCURRENTLY statements**. Each must run outside a transaction; in the Supabase SQL Editor, run one line at a time.
- Everything else is a function replacement, which takes milliseconds and does not block writes.

### 3.4 The deadlock found and fixed

- **The failure:** the first version of the in-transaction index migration created the `sleep_breaks` indexes before the `sleep` index. App writes lock `sleep` first, then the trigger touches `sleep_breaks`. The full benchmark hit `deadlock detected (40P01)`.
- **Fix:** index order now matches app lock order (`sleep`, `feed`, `sleep_breaks`, …), and `set local lock_timeout = '5s'` was added. The rollback uses the same order. The CONCURRENTLY lines are reordered too.
- **Proof:** a copy with the old order (via `SLEEPY_PROPOSED_DIR`) failed the migrations-under-load test 4/4 with 40P01. The fixed file passes 4/4. That test now stops the writers in `finally`.
- **Second bug fixed:** `pg_temp.ensure_index` failed when the file was run twice in the same session (as can happen in the SQL Editor). It is now `create or replace` and dropped at the end.

### 3.5 Known race (pre-existing, both versions) and `prune_invalid_breaks`

- **The race:** two devices edit two sleeps at the same moment, and together (not separately) they make one break invalid. Under READ COMMITTED, neither trigger sees the other's uncommitted row. The real-PG test reproduces this for **today's trigger and the proposal alike**: `stale: 1`.
- **Never shown:** the app reads breaks only through the `short_wakes` view, which joins on a valid gap. Both versions give `shown: 0`.
- **Difference:** today's trigger deletes the stale row on the next write by **anyone**. The proposal deletes it only when a nearby row of the same baby changes (`afterNextWrite: 1`).
- **Mitigation:** `prune_invalid_breaks()` removes it (`afterPrune: 0`). Optional, daily, off-peak (rollout step 4e). `p_limit` caps deletions, not the scan.

### 3.6 Reminder scheduler: duplicates on overlap or retry

**Claim mechanism:**
- **Claim:** `claim_feeding_reminders(now, limit, lease = 15 min)` inserts `(setting_id, feed_id)` into `private.feeding_reminder_claims` with a fresh token. An existing claim is only taken over if it is **not completed** and its lease has expired. Concurrent runs serialize on the primary key, so a given reminder is returned to at most one run.
- **Complete:** after sending, `complete_feeding_reminder(setting, feed, token, delivered)` does one of two things:
  - marks the claim complete and sets `notification_settings.last_feeding_notification_for`, as today;
  - or deletes the claim so the next run retries.

  A stale token (a run whose lease was taken over) cannot complete.
- **Cleanup:** claims older than 7 days are deleted on each claim call.

**Tests (all pass):**
- 8 overlapping runs;
- retry after failure (exactly one retry);
- release;
- stale token;
- lease expiry;
- new feed after completion;
- app roles rejected;
- claims unreadable to app roles.

**Remaining duplicate window:** a run that **delivers and then dies before `complete`** gets one more delivery after the 15-minute lease. Delivery and the database cannot commit atomically, so the choice is at-least-once or at-most-once. This design picks at-least-once with a single retry. Today's loop has the same exposure, and none against overlap.

**Fallback:** if the SQL is missing (`PGRST202`), the new function runs today's loop unchanged. **Order:** SQL first, then the function (rollout plan 4d).

### 3.7 Rollback procedures

Every change has a `.rollback.sql` next to it, tested to restore today's definitions (PGL) and to run under load (PG). The step-by-step commands are in `SLEEPY_PERFORMANCE_ROLLOUT_PLAN.md` §5.

**Data impact of rolling back:**
- **4b:** restores today's function verbatim; already-correct breaks are unaffected.
- **4d:** drops the claims table. The worst case is one repeat of a reminder claimed in the last 15 minutes.

---

## 4. Production diagnostics (`SLEEPY_PRODUCTION_DIAGNOSTICS.sql`)

**Format:** one SELECT, built from `UNION ALL`, because the SQL Editor shows only the last statement's result. Output columns are `section | item | metric | value`. Run instructions and CPU-chart collection steps are in the file header and in rollout plan Stage 1.

| § | Content |
|---|---|
| 00 | Server version and settings, statistics period, installed extensions |
| 01 | Indexes, including invalid ones and duplicates of the proposed ones |
| 02 | Index usage (scans, size) |
| 03 | Table sizes and estimated rows |
| 04 | Top 25 normalized statements by total time. Statements that look secret are dropped (`password`, `token`, `jwt_secret`, …). Only DML/SELECT, 160 characters, parameters stay `$n`. |
| 05 | Statement frequency |
| 06 | Totals for the break trigger, entitlement resolution and reminder queries |
| 07 | Connections: counts by state and application only |
| 08 | Lock waits, wait events, deadlocks, cache hit ratio |
| 09 | Sequential scans versus index scans |
| 10 | pg_cron: jobs, schedule, 7-day runs, failures, average/max seconds, overlapping runs. Command text is not shown, only flags for the reminder and prune calls. |
| 11 | Triggers on `sleep`; whether `private.invalidate_breaks` matches the repo or the proposal; `sleep_breaks` volume |
| 12 | Realtime publication membership and replica identity; reminder setting counts |

**Guarantees, each tested** (real-PG test "SLEEPY_PRODUCTION_DIAGNOSTICS.sql is read-only…"):
- runs inside `begin read only`;
- works with or without `pg_stat_statements` and `pg_cron`;
- the output contains none of the seeded synthetic names or emails, no UUIDs, and no secret-looking statement;
- does not reset statistics (`pg_stat_statements_reset` / `pg_stat_reset` are never called);
- file is ASCII only.

---

## 5. Entitlement checks

**Before:** about 12 verifications per visible hour for every user. `accessDeadline` capped every result at 5 minutes.

**Analysis:**
- **What the server enforces itself, on every request:**
  - sharing invitations (`check_new_share`);
  - sound events (restrictive RLS via `plus_child_scopes`);
  - child-scoped server operations.

  The client check cannot weaken any of this.
- **What the client gates:** the other Plus features (`OFFLINE_PLUS_FEATURES`) are computed on the device. For those, the 5-minute deadline is the bound on how long a **revoked** Plus keeps working on an open device. Revocation means a refund, cancellation through the store, or a household change.
- **Natural expiry** is exact: the deadline never passes `valid_until`.
- **Event-driven re-checks already exist:**
  - activation after being hidden;
  - reconnect;
  - purchase and restore reconciliation;
  - household candidate change;
  - a 42501 (RLS) deny, which triggers a household refresh.

**Change (implemented):** a **confirmed, enforced Free** result is trusted for **15 minutes**.
- **Why this is safe:** a stale Free answer can only be *more* restrictive. A user who just bought Plus is re-checked immediately by purchase/restore reconciliation, not by the timer.
- **Server boundaries still apply:** a server `recheck_at` earlier than its routine 5-minute schedule (for example a scheduled override boundary) is honoured.
- **Unchanged:** Plus, and Free with an unenforced policy (which unlocks everything), keep the 5-minute bound.

| Visible hour | Before | Now |
|---|---|---|
| Plus | 12 | 12 (unchanged, by design) |
| Free (enforced) | 12 | **4** (MEASURED, harness `free_locked_home_60min`) |

**Not done (needs your decision):**
- **Longer Plus interval.** A longer server `recheck_at` for Plus would reduce Plus checks, but extends how long a refunded or revoked Plus keeps client-side features on an open device.
- **Push-driven invalidation.** Server-pushed invalidation (a Realtime or Broadcast event on entitlement change) would allow long Plus intervals safely. This needs a server change.

**Tests:**
- `entitlements.test.cjs`: new test for the 15-minute Free rule, server boundary, unenforced Free and no feature unlock. The 5-minute Plus invariant gets a new assertion for unenforced Plus with a late server recheck.
- `entitlement-db.test.cjs`: unchanged, passes.

---

## 6. Household access and privacy

### 6.1 Ordinary updates versus security-sensitive changes

| Signal | Before | Now |
|---|---|---|
| Server enforcement (RLS, Realtime RLS) | Immediate | Immediate (unchanged, not weakened) |
| Full household context refresh (3 queries) | every 15 min visible | every 15 min visible (unchanged) |
| **Access probe** (1 query: `baby_households` for the current baby, under RLS) | none | every 5 min visible. A full refresh happens **only if** the set of linked households changed. |
| Realtime `household_members` / `baby_households` events | refresh | refresh (unchanged). Whether production publishes these tables is unknown; diagnostics §12 reports it. |
| Entitlement 42501 deny | household refresh | same |
| Reconnect, return from background (> 5 min) | full refresh | full refresh |

**Purge rule:** when the context resolves to no membership for the current baby, the app reports a *suspicion*. `BabyLoader` confirms it against the RLS-filtered baby list. **Only a successful read that no longer contains the baby purges:**
- the baby's in-memory history is replaced with nothing, and late responses can no longer restore it;
- the evidence cache is cleared;
- device keys for that baby are removed: `break:`, `sleepy:settle:1:`, `sleepy:prediction:v1:`, `sleepy.onset.`;
- the current baby switches to the next accessible one, or to none.

A failed read changes nothing.

**Pre-existing gap fixed:** `BabyLoader` never reloaded the baby list after a revocation.

### 6.2 Scenarios and maximum delay before already-loaded data disappears

| Scenario | New data exposed? | Already-loaded data removed |
|---|---|---|
| Removed while the app is open | **No** (RLS) | ≤ 6 min (5-min probe + 60 s tick). Immediate if the Realtime membership event arrives. |
| Removed while backgrounded | No | On return: immediately if hidden > 5 min (full refresh), otherwise ≤ 6 min |
| Removed while offline | No (nothing can load) | **Stays visible until reconnect** (unavoidable: the device cannot learn it). On reconnect, the full refresh runs within seconds. |
| Realtime interrupted | No | Probe still runs every 5 min. A failed probe changes nothing; reconnect re-reads. |
| Baby deleted or transferred to another household | No | Same as removal: the link disappears, the probe detects it, then confirm and purge |
| Logout | No | Immediately (`registerBeforeSignOut` cleanup) |
| Account deletion, session expiry, account switch | No | Immediately: `onSessionInvalidated` clears the history and evidence caches on every session change. `clearAccountState` / `clearOtherAccounts` handle storage, as before. |

**Documented limitations:**
- **Offline:** data already on a device that stays offline remains visible until it reconnects. No client design can avoid this.
- **Unsynced entries are deleted:** for a confirmed revoked baby, entries and settling data waiting on the device are deleted, because the server would reject them. This is intentional.
- **Live Activity:** follows the store's baby list and ends with it.

**Tests:**
- `tests/access-revocation.test.cjs`, 6/6:
  - purge scope (only the revoked baby);
  - confirm-only-after-RLS;
  - failed read is harmless;
  - session change clears caches;
  - probe cadence, and a full refresh only on change;
  - offline probe failure and reconnect;
  - gain detection.
- `next-sleep-data.test.cjs`, new: "revoked access drops rows already on screen; a response started before the revocation never brings them back".
- Real-device scenarios are in the checklist §5, **not yet performed**.

---

## 7. Local storage

- **No new persistent storage.** The 35-day sleep window is held in memory only, cleared on session change and on revocation.
- **Same keys as before:** device keys written by the app are the same as before Phase 1 (preferences, entitlement policy cache, settling, prediction reminder flags). The only exception is one timestamp, the `recent_short_wakes` "not installed" marker.
- The cold-start download is unchanged.

---

## 8. Test integrity

### 8.1 Modified existing tests

None of these removes an assertion. The three tests in `next-sleep-data` that were rewritten **gained** assertions: 4→7, 5→12, 6→7.

| File | Original intent | Reason for change | New / changed assertions | Regression coverage kept |
|---|---|---|---|---|
| `entitlements.test.cjs` | Entitlement model and provider | Provider now uses `candidates`/`refresh` from the household context (mock shape). Free 15-min rule. | Unenforced Plus capped at 5 min. New Free test: 15 min, server boundary, unenforced Free 5 min, no feature unlocked. | All existing 5-minute Plus assertions unchanged |
| `home.test.cjs` | Home behaviour | App reads the user from the local session (`getSession`) instead of a network `getUser` call | Mock only | Unchanged |
| `live-activity.test.cjs` | Live Activity reads and lifecycle | Same `getSession` change. Concurrent identical reads now share one request. Activation is coalesced. | Identical concurrent reads share a request. **A read after a remote change is never served by an older request.** One reconcile per native+web burst. | Delivery-order assertions kept |
| `next-sleep-data.test.cjs` | Next-sleep data hook | Hook now reads the shared cache instead of its own fetches | 7 tests (was 3): Realtime patches, deletes/soft deletes, recovery re-read, one download for all screens, no hidden polling, 35-day ageing equals a fresh read, revocation | Baby switch, newest-wins and failed-refresh tests kept (same names) |
| `prediction-reminder.test.cjs` | Reminder on Realtime sleep change | `sleepRealtime` goes through the shared hub. The test loads the **real** hub instead of mocking it. | Same | Same |
| `settling.test.cjs` | Settling sync | Shared channel and lifecycle signal | Asserts the channel is `settling_attempts` filtered by `baby_id` | Same |
| `helpers/prediction-layout.cjs` | Browser fixture | RPC answers `PGRST202` as production does without 4c. Chainable view query. | n/a | Same |
| `helpers/household-database.cjs` | PGlite schema fixture | Accepts a real PostgreSQL client; idempotent roles | n/a | PGlite path unchanged |
| `helpers/bands-layout.cjs` | Bands browser fixture | Mock lacked the new `clearEvidenceCache` export (page failed to load) | n/a | Same |
| `mobile-layout.cjs` | Browser layout checks | `probeBabyAccess`, `getLastSidedBreastFeed` mocks. `rpc` mock for `--restoration`. Resume now sends `pause` then `resume`, which is the real iOS order. | Same checks | Same |

**Behaviour change behind the `pause`/`resume` edit:**
- **The change:** a bare `resume` event with no preceding `pause` no longer triggers a re-check, because zero hidden time is ignored.
- **Why it is not a weakening:** iOS always sends `pause` first, and cold starts do a full load.

**New test files:**
- `realtime-lifecycle`, `sleep-history-equivalence` (Phase 1);
- `access-revocation`, `proposed-db`, `proposed-postgres` (real PG);
- helper `proposed-database`;
- harnesses `api-request-count` and `proposed-postgres-bench`, which are not in the suite.

### 8.2 The five mobile-layout failures

The failures were checked against the unmodified tree, then each flag was fixed in a scratch copy and passed. All five are **harness defects**; none is an app regression.

| Flag | Error | Cause | Classification |
|---|---|---|---|
| `--home-only` | focus not preserved after state transition | The fixture's last sleep ended 18 min ago. Since 2026-12-12, starting a sleep then opens the "back to sleep?" sheet. The test's second Enter closes it. | Harness (stale fixture). Passes with a fixture > 20 min old (130 checks). |
| `--restoration` | timeout on `.longer-history > summary` | The base supabase mock had no `rpc`. **Fixed in this phase.** Next failure (pre-existing since 2026-12-19): Free shows a bare stop button, not the panel. | Harness. Passes with both fixes. |
| `--prediction-review` | timeout on `.log-timeline summary` | Fixture references sleeps that exist only with `--clock` | Harness. Passes with `--clock`. |
| `--bands` | page failed to load / `undefined.replace` | Mock lacked `clearEvidenceCache` (**fixed**). Pre-existing: needs the clock mock. | Harness. Passes with the clock mock. |
| `--care` | input did not match the old fixture name | The fixture name was changed on 2026-12-19; the assertion was not updated | Harness (stale assertion). 34 checks pass with the fixture constant. |

**One minor real accessibility issue (pre-existing, unrelated to performance):**
- **What happens:** after the short-gap sheet closes, keyboard focus goes to the page body instead of the sleep button. A held Enter on "Start sleep" also dismisses the sheet.
- **Who it affects:** keyboard users only; touch users are unaffected. Low severity.

**Not changed:** the pre-existing harness defects were left as they are, to avoid rewriting tests outside this scope. The fixes are listed above for a separate change.

### 8.3 Results

| Check | Result |
|---|---|
| `node --test tests/*.test.cjs` (PGlite) | **622 tests: 612 pass, 0 fail, 10 skipped** (the real-PG file without its variable) |
| `tests/proposed-postgres.test.cjs` (PostgreSQL 17.12) | **10 / 10 pass** |
| `tsc -b`, `eslint .` | pass, pass |
| Web build, native build | pass, pass |
| Mobile layout | 8 flags pass; the 5 harness-defect flags fail at their pre-existing points (§8.2) |

---

## 9. Request counts (MEASURED, harness `tests/api-request-count.cjs`, production build)

| Scenario | Before Phase 1 | Phase 1 | **Phase 2** | Note |
|---|---|---|---|---|
| Open app → Home ready | 23 | 22 | **22** | |
| Home visible, 10 min | 76 | 2 | **4** | +2 access probes |
| Home visible, 60 min (Plus) | 456 | 31 | **39** | entitlements 12, probe/context 20, compatibility 4, sleep window 3 |
| Home visible, 60 min (Free) | — | — | **31** | entitlements **4** |
| Home hidden, 60 min | 180 | 0 | **0** | |
| Resume after 60 min (web / iOS) | 22 / 32 | 13 / 13 | **13 / 13** | accepted |
| Resume after 1 min (iOS) | 32 | 6 | **6** | |
| Another device starts a sleep | 4 | 3 | **3** | |
| Insights open, 10 min | 42 | 2 | **4** | +2 probes |
| Offline 2 min: attempts / reconnect | 51 / 9 | 0 / 12 | **0 / 12** | |
| Free, premium locked, 10 min | 72 | 2 | **2** | no premium-only data requested |
| Realtime channels on Home | 8 | 6 | **6** | |

**The probe trade-off:**
- **Cost:** 8 small indexed reads per visible hour, for Plus and Free alike.
- **Benefit:** the revocation delay drops from ≤ 15 min (and no purge at all) to ≤ 6 min with a purge.
- **For Free users** the probe cost is offset by the entitlement change, and their total is unchanged. A Phase 1 Free run over 60 min was not measured; 31 is the modelled equivalent.

---

## 10. Scalability and cost model

### 10.1 Measured versus estimated

| Quantity | Status |
|---|---|
| Requests per scenario (§9) | **MEASURED (local)**, synthetic family, virtual time |
| DB statement cost and scaling (§3.3) | **MEASURED (local)**, synthetic data, no network, no PgBouncer/PostgREST |
| Production request mix, CPU, statement costs, break count, cron cadence | **Unknown.** Run the diagnostics. |
| Users per tier, DAU, concurrency, conversion, prices | **ESTIMATE**, from the audit §6, **prices must be re-verified** |

### 10.2 Requests per active user per day (ESTIMATE from measured scenario counts)

**Assumptions (audit §6.2):**
- 25 opens a day: 1–3 cold, 6–15 after more than 5 minutes, the rest short resumes;
- 30 min Home visible;
- 29 events written;
- 1.3 devices per baby;
- 5 % of web users leave a tab open all day.

| | Before | After Phase 2 |
|---|---|---|
| Cold opens | 23–69 | 22–66 |
| Resumes | 380–740 | 120–200 |
| 30 min visible Home | 228 | 20 |
| Writes + propagation to other devices | ≈ 64 | ≈ 55 |
| Open background tabs (5 % × 24 h) | ≈ 215 | 0 |
| **Total per DAU per day** | **≈ 1,000–1,300** | **≈ 280–380** |

- **Reduction: ≈ 70–77 %, not 93 %.** The 93 % figure is for a visible Home screen. Over a whole day, opens and resumes dominate: they re-validate context, entitlement and the sleep window, and they stay.
- **Free users** are about 8 requests per visible hour lower than Plus.

### 10.3 Why database CPU does not fall in proportion (ESTIMATE, reasoning)

- **Heavy reads were cut most.** The removed requests are mostly the per-minute 35-day window reads (each runs RLS sub-queries per row) and household context polls. These were the expensive requests, so CPU falls by **more** than the count for a visible Home, and by **less** than it overall. That is because cold opens and long resumes still read the window.
- **Writes are a separate term the client changes do not touch.** Today each sleep write costs about 14 µs × (all breaks in the database) of CPU (§3.3). This term **grows with the total user base, not with activity**:
  - at 270 k breaks it was 2–4 s per write locally;
  - only migration 4b removes it.

  If production has accumulated tens of thousands of breaks, this trigger may already be the largest CPU consumer. Diagnostics §06 and §11 answer this.
- **Fixed per-connection and Realtime costs** (WAL decoding for `postgres_changes`, per-subscriber RLS checks) scale with the number of connected devices, not with requests.
- **Overall CPU estimate:** a **50–75 % reduction** for the request-driven part, after 4b. This is **low confidence** until production statistics exist.

### 10.4 Scale table (ESTIMATE)

**Basis:**
- **Users:** registered → MAU 35 % → DAU 50 % → peak concurrent 8 % of DAU.
- **Traffic:** peak RPS = 3× average. Requests per DAU per day: 330 after, 1,150 before. CPU heuristic 1–2 ms per request.
- **Prices:** mid-2025 Supabase list, **re-verify**. USD/NOK 10.8.

| Registered | DAU | Peak concurrent | Req/day before → after | Peak RPS before → after | Supabase USD/mo before | **after (DB only)** |
|---|---|---|---|---|---|---|
| 1,000 | 175 | 14 | 200 k → 58 k | 7 → 2 | ~$35–45 | ~$25–30 |
| 10,000 | 1,750 | 140 | 2.0 M → 0.58 M | 70 → 20 | ~$90–120 | ~$30–60 |
| 100,000 | 17,500 | 1,400 | 20 M → 5.8 M | 700 → 200 | ~$650–850 | ~$200–400 |
| 1,000,000 | 175,000 | 14,000 | 200 M → 58 M | 7,000 → 2,000 | ~$10 k–14 k, unsafe | ~$2.0 k–3.5 k |

**"After" assumes migrations 4a–4d are applied.** Without 4b, write cost grows with the total break count and the compute tier must rise with registered users, not with activity.

**What the "after" column includes:**
- **Included:** Pro base, compute, MAU above 100 k ($0.00325), egress at about 1 MB/DAU/day, Realtime peak connections above 500.
- **Not included:** read replicas.

**Realtime `postgres_changes` above about 100 k registered** remains a separate risk (14 k concurrent sockets at 1 M). Broadcast or partitioned channels are the long-term answer (audit §7).

### 10.5 Total infrastructure versus subscription revenue (ESTIMATE, NOK/month)

**Total infrastructure** = Supabase (above) + Vercel (static hosting, approx. NOK 220/month per seat on Pro) + Apple developer (approx. NOK 90/month) + RevenueCat (1 % of revenue above $2.5 k/month) + Edge invocations above 2 M/month (approx. NOK 80 at 100 k, 1,200 at 1 M registered).

**Net subscription revenue:** NOK 16.35 per payer per month (Apple 15 %), or 13.47 at 30 %. Payers = conversion × MAU. Plus is per household, so real payers are fewer.

| Registered | Total infra after | Net revenue at 1 % | 3 % | 5 % |
|---|---|---|---|---|
| 1,000 | ~580–640 | 57 | 172 | 286 |
| 10,000 | ~640–960 | 572 | 1,717 | 2,861 |
| 100,000 | ~2,500–4,700 | 5,723 | 17,168 | 28,613 |
| 1,000,000 | ~23 k–40 k | 57,225 (47 k at 30 %) | 171,675 | 286,125 |

**Reading the table:**
- Below about 10 k registered, fixed costs dominate and no conversion rate covers them.
- At 10 k, 1 % is roughly break-even and 3 % covers infrastructure.
- From 100 k up, 1 % covers infrastructure with a thin margin, and 3 % comfortably.
- **Excluded:** labour, support, tax, marketing.
- Before the optimizations, 1 % was loss-making from about 100 k registered (audit §6.4).

---

## 11. Readiness score

| State | Score |
|---|---|
| Production as it runs today (nothing deployed) | **38 / 100** (audit, unchanged) |
| This working tree + proposals, verified locally only | **≈ 72 / 100** |
| After Stage 1 diagnostics reviewed and 4a–4d applied with 24 h clean monitoring | **≈ 80 / 100** |
| After web + build 57 with the real-device checklist passed | **≈ 85 / 100** |
| Remaining gap to 90+ | RLS policy cost on the 35-day read; Realtime fan-out at 100 k+ (Broadcast); a Plus entitlement push channel; resume cost (13) |

**What moved since Phase 1** (Phase 1 estimate: ≈ 70 app-only, ≈ 82 with proposals):
- **Raised the score:**
  - real-PG verification;
  - lock and timing data;
  - the duplicate-reminder fix;
  - the diagnostics script;
  - revocation hardening.
- **Lowered it** (estimates honestly revised):
  - the deadlock showed that unreviewed migrations carry real risk;
  - the per-day request reduction is about 75 %, not about 95 %;
  - nothing has run on a device or against production data volumes.

---

## 12. GO / NO-GO

| Stage | Decision | Condition |
|---|---|---|
| 1. Run `SLEEPY_PRODUCTION_DIAGNOSTICS.sql` | **GO** | Read-only; you run it in the SQL Editor and share the output |
| 2. Migration review | **GO** (review) | |
| 3. Compatibility (build 56 and older) | **GO** | Every change is additive and server-side or has a client fallback (rollout plan §3) |
| 4a Indexes, **CONCURRENTLY**, one statement at a time | **Conditional GO** | Diagnostics §01 shows no invalid or equivalent indexes. Never the in-transaction file at peak. |
| 4b Break trigger | **Conditional GO, highest value** | Diagnostics §11 shows production's function matches the repo version |
| 4c `recent_short_wakes` | **GO** after 4a | |
| 4d Reminder SQL, then function | **Conditional GO** | Diagnostics §10 shows the scheduler cadence and that runs do not already overlap abnormally |
| 4e Daily prune | Optional, **GO** after 4b has run 24 h clean | Off-peak |
| 6. Web deploy | **NO-GO now** | GO after the real-device checklist §1–5 passes on a preview deployment |
| 7. iOS build 57 | **NO-GO now** | GO after build 56 has cleared review and the checklist passes on TestFlight. Phased release. |
| 8. Android | **N/A** | No Android project exists |
| Public launch at scale | **NO-GO** | Until 4a–4d have run 24 h within the rollout plan's limits and production diagnostics have been reviewed |

---

## 13. Verification of this phase

Results are filled in from runs on this tree. Nothing is claimed that did not run.

| Check | Result |
|---|---|
| Unit/integration suite | 612 / 622 pass, 0 fail, 10 skipped (real-PG, run separately) |
| Real PostgreSQL suite | 10 / 10 pass |
| `tsc -b` / `eslint .` | pass / pass |
| Web build / native build (`vite build`, `--mode native`, to a scratch folder) | pass / pass |
| Mobile layout | `--quick` 94, `--analysis-only` 202, `--sleep-insights` 82, `--live-activity-diagnostics` 18, `--navigation-only` 18 checks pass. `--settling`, `--compatibility-only`, `--entitlements-only` pass. `--home-only`, `--restoration`, `--prediction-review`, `--bands`, `--care` fail at their **pre-existing** points (§8.2), after the two new mock gaps were fixed. |
| Request counts | §9 |
| Benchmarks | §3.3 |
| Real devices | **Not performed.** `SLEEPY_REAL_DEVICE_TEST_CHECKLIST.md` |
| Production diagnostics | **Not run** (requires you) |

---

## 14. Files changed in Phase 2

**Application:**
- `src/auth/sessionLifecycle.ts`: `onSessionInvalidated`.
- `src/services/sleepHistoryCache.ts`: `revokeSleepHistory`, clear on session change.
- `src/hooks/useAnalyticsData.ts`: revoked state.
- `src/components/home-clock/evidence.ts`: clear on session change.
- `src/households/accessRevocation.ts` (new).
- `src/services/householdContextService.ts`: `probeBabyAccess`.
- `src/households/HouseholdContextProvider.tsx`: 5-min probe.
- `src/components/BabyLoader.tsx`: confirm and purge.
- `src/entitlements/model.ts`, `EntitlementProvider.tsx`: Free 15 min.

**Database proposals:**
- `supabase/proposed/*`: renumbered, lock order, `lock_timeout`, `prune_invalid_breaks`, reminder claims, scheduler update, README.
- `diagnostics/index_inventory.sql` removed; replaced by `SLEEPY_PRODUCTION_DIAGNOSTICS.sql`.

**Tests:**
- new: `access-revocation.test.cjs`, `proposed-postgres.test.cjs`, `proposed-postgres-bench.cjs`, `helpers/proposed-database.cjs`;
- updated: see §8.1.

**Documents:**
- this report;
- the diagnostics script, rollout plan and checklist;
- a short banner in the Phase 1 report pointing here.

**Untouched:** `supabase/.temp/cli-latest` and every pre-existing untracked file. The untracked `supabase/migrations/20261127120000_admin_traffic.sql` is flagged in the rollout plan as a separate decision.
