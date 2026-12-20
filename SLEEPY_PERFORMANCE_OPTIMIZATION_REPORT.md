# Sleepy – Performance Optimization Report

> **Superseded in part by `SLEEPY_PERFORMANCE_PHASE2_REPORT.md` (2026-12-20):**
> - the proposed migrations were renumbered to `20261223…`, because a later migration (`20261222100000`) already exists in the repo;
> - `diagnostics/index_inventory.sql` was replaced by `SLEEPY_PRODUCTION_DIAGNOSTICS.sql`;
> - the reminder proposal now also prevents duplicate sends;
> - the index proposal had a lock-order deadlock, which is fixed.
>
> The measurements below are the Phase 1 values.

Date: 2026-12-20 · Branch: `main` (uncommitted working tree) · Follows `SLEEPY_API_DATABASE_SCALABILITY_AUDIT.md`

**Status:** the application changes are implemented and verified locally. The database changes are only proposed (in `supabase/proposed/`) and are waiting for approval.

**Not done:**
- No commits or pushes.
- No deploys to Vercel or Supabase.
- No production migrations.
- No production data, logs or telemetry were read.
- No new iOS build.

All measurements below come from synthetic data on this machine. Anything marked **estimate** was not measured.

---

## 1. Summary

| Target (from the request) | Before | After | Status |
|---|---|---|---|
| ≥ 85 % fewer unnecessary Home requests (Home visible, 60 min) | 456 | 31 | **Met: −93 %** (measured) |
| Zero polling while hidden (Home hidden, 60 min) | 180 | 0 | **Met** (measured) |
| No repeated 35-day downloads (sleep window reads, visible, per hour) | 60 sleep + 60 feed | 3 sleep (15-min safety re-read) + 0 feed | **Met** (measured) |
| No entitlement re-verification caused by household polling (visible, per hour) | 60 | 12 (the entitlement's own 5-min deadline only) | **Met** (measured) |
| No unnecessary Realtime reconnections | Insights re-joined a channel every minute; 8 channels per device | 6 shared channels, 0 re-joins | **Met** (measured channels; re-join defect fixed in code) |
| ≈ 6 or fewer requests on resume | 32 | 6 after a short trip (1 min); 13 after 60 min in background | **Partly met.** See §7.1 |
| Database cost must not grow with unrelated households | Sleep write: 3.4 ms with 10 other babies, 78 ms with 400 | 0.5–0.6 ms at every size | **Met once the proposed migration is approved** (measured locally) |
| No regression in predictions, sync, security or privacy | – | Equivalence, sync, isolation and RLS tests pass | **Met within local testing** (see §6) |

**Recommendation:** ship the application changes in the next web deploy, and in build 57 once build 56 has cleared App Store review. Apply the database proposals one at a time after the read-only diagnostics (§5) have been run. Details are in §10.

---

## 2. What changed (application)

### 2.1 One lifecycle signal instead of four listeners

New file: `src/lib/appLifecycle.ts`.

- **Before:** every data hook listened separately to `visibilitychange`, `resume`, `focus` and `online`. One return to the app produced 3–4 identical refreshes per screen.
- **Now:** `onAppActive()` sends one activation per burst. It reports `hiddenMs` (how long the page was hidden) and `reconnected` (whether there was a real offline→online transition).
- A genuine return from the background, or a reconnect, always gets through. Repeated focus/visibility events within 2 s do not.
- `visibleInterval()` runs a callback only while the page is visible. No network work happens inside this module.

### 2.2 Shared Realtime channels

New file: `src/services/realtimeHub.ts`.

- One channel per (session, table, filter), reference-counted.
- **Before:** Home, the analytics hook, the interrupted-sleep question, Live Activity and the reminder each opened their own `sleep` channel for the same baby.
- Listeners now receive the change payload, so they can patch data instead of refetching.
- When a channel re-subscribes after a loss, or joins late (> 3 s), listeners get a `resync` call, because Supabase does not replay events missed while disconnected.
- Server-side filters and RLS are unchanged.
- The key includes the session generation, so a new session never reuses an old channel.
- Rewritten on top of the hub: `sleepRealtime.ts`, `feedRealtime.ts`, `subscribeHomeDiapers.ts`, settling (`useSettling.ts`), `useQuestion.tsx` and `InterruptedHistory.tsx`.

### 2.3 Shared 35-day sleep history cache

New file: `src/services/sleepHistoryCache.ts`.

The window is loaded once per (session, baby) and shared by every screen. It is then kept current in five ways:
- from rows returned by confirmed local writes, via the extended `SleepPresentationChange` with `rows`/`removedIds`;
- from Realtime payloads (INSERT/UPDATE merged so unchanged TOAST columns are kept; DELETE and soft delete remove the row);
- rows that age out of the window are trimmed locally every visible minute, with no request;
- a re-read happens only when an event could have been missed: channel recovery, a hide of 5 minutes or more, a reconnect, a write whose result is not a complete row, or a 15-minute visible safety interval;
- reads are deduplicated. A change that arrives during a read queues exactly one follow-up read, so no change is lost and responses can't race.

Lifecycle:
- The cache is cleared before sign-out, and on a session generation change.
- It lingers for 2 minutes after the last screen leaves, so navigation doesn't refetch.

`useAnalyticsData` is rewritten on top of the cache with the same return contract and the same freshness and reminder semantics. Feeds are now opt-in (`{ feeds: true }`), used only by `Analysis.tsx`.

### 2.4 Home

- Home uses `onAppActive` instead of four listeners.
- Bursts of Realtime events are coalesced: one re-read per data kind, 200 ms window.
- The breast-side suggestion used 35 days of feeds. It now uses `getLastFeed` (already loaded). Only when that feed isn't a breast feed with a side does Home run one new one-row query, `getLastSidedBreastFeed`. The result of `computeNextFeedSide` is identical.
- Concurrent identical `getActiveSleep` reads are shared (Home + Live Activity + undo). The key includes the session, the local write revision and a per-baby remote-change revision, so a read is never served by a request started before a change it is reacting to.
- `getCurrentUserId` reads the local session instead of calling `auth.getUser()` (a network round trip) before every write. RLS still verifies the JWT on the write itself.

### 2.5 Household context and entitlements

**Household context:**
- The 60-second poll is gone.
- Changes now arrive through:
  - Realtime;
  - activation, throttled to once per 5 minutes (always on reconnect);
  - a 15-minute visible safety check;
  - an immediate `refresh()` when the entitlement server reports access denied (42501), which covers removals that RLS hides from Realtime.
- An unchanged membership list keeps the same snapshot object.

**Entitlements:**
- The provider depends on a stable `candidatesKey` instead of the array, so an equal list no longer re-verifies.
- A real return from the background or a reconnect always re-verifies. Focus/online bursts without a hide are throttled to 30 s.
- Purchase, restore and reconciliation events and the deadline timer are unchanged.

### 2.6 Interrupted sleep (`useQuestion`, Insights)

- **`useQuestion`:**
  - The 60-second poll of the unbounded `short_wakes` view (which also ran while hidden) is removed.
  - The view is re-read on sleep/break changes (debounced), on channel resync, on reconnect, and when an answer is saved.
  - Undelivered answers are retried every 60 s only while the outbox is non-empty, and only while visible.
  - Reads are bounded to the last 3 days. The consumers (clock summary, today's planner) only use today.
- **Insights (`InterruptedHistory`):** the effect depended on the `sessions` array, so every analytics refetch tore down and re-created the Realtime channel and re-queried the view. It now depends on a content key and uses the shared `sleep_breaks` channel.
- **Both** read through `src/services/shortWakesService.ts`. It calls the proposed `recent_short_wakes` RPC when it exists. Otherwise it falls back to the view with an onset filter and remembers for a day that the RPC is missing (at most one probe per device per day).

### 2.7 Other timers

| Component | Before | After |
|---|---|---|
| `CompatibilityGate` | Every 5 min, plus online, visibility and resume (3× per resume) | 15-min visible safety check; on activation at most every 5 min; always on reconnect |
| Probability band (`evidence.ts`) | 2–3 queries every 5 min and on every visibility change | Results cached per session: 30 min per (baby, wake, time zone); pilot enrolment 1 h. The query only reads outcomes created and updated before the wake, so the result for one wake doesn't grow. |
| Live Activity lifecycle | Refresh on resume, visibility, focus and native foreground | Native foreground + `onAppActive`, coalesced (150 ms); the active-sleep read is shared with Home |
| Settling | Own channel; refresh on every visibility change | Shared channel; re-read after a reconnect or a hide of 60 s or more |
| Guardian consent prompt | Asked the server even when postponed for the session | Skipped when postponed |

---

## 3. Files modified

**New (application):**
- `src/lib/appLifecycle.ts`
- `src/services/realtimeHub.ts`
- `src/services/sleepHistoryCache.ts`
- `src/services/shortWakesService.ts`

**Modified (application):**
- `src/hooks/useAnalyticsData.ts`, `src/hooks/subscribeHomeDiapers.ts`
- `src/pages/Home.tsx`, `src/pages/Analysis.tsx`, `src/pages/InterruptedHistory.tsx`
- `src/useQuestion.tsx`
- `src/households/HouseholdContextProvider.tsx`
- `src/entitlements/EntitlementProvider.tsx`
- `src/components/CompatibilityGate.tsx`, `src/components/GuardianConsentPrompt.tsx`, `src/components/SleepLiveActivityLifecycle.tsx`
- `src/components/home-clock/ProbabilityBand.tsx`, `src/components/home-clock/evidence.ts`
- `src/settling/useSettling.ts`
- `src/services/sleepService.ts`, `src/services/feedService.ts`, `src/services/sleepRealtime.ts`, `src/services/feedRealtime.ts`, `src/services/sleepPresentationEvents.ts`, `src/services/endSleepCommand.ts`

**New (tests):**
- `tests/api-request-count.cjs`: request-count regression harness.
- `tests/realtime-lifecycle.test.cjs`
- `tests/sleep-history-equivalence.test.cjs`
- `tests/proposed-db.test.cjs`

**Modified (tests).** Each change keeps the original assertion's intent:

| Test file | Change |
|---|---|
| `tests/next-sleep-data.test.cjs` | Rewritten to run the hook on the real cache and lifecycle modules with virtual time. It now also covers write patching, Realtime patching, aging, sharing and hidden behaviour. |
| `tests/entitlements.test.cjs` | Mock context gains `candidates` and `refresh`, which the real context always provides. |
| `tests/home.test.cjs`, `tests/live-activity.test.cjs` | Auth mock provides `getSession`. One Live Activity test now asserts that identical concurrent reads share a request, and still asserts that a read after a remote change can't be overtaken. |
| `tests/prediction-reminder.test.cjs`, `tests/settling.test.cjs` | Load or mock the shared hub and lifecycle. |
| `tests/mobile-layout.cjs` | Feed mock gains `getLastSidedBreastFeed`. Simulated returns send iOS's real `pause`→`resume` pair. The offline test sends `offline` before `online`, as browsers do. |
| `tests/helpers/prediction-layout.cjs` | RPC mock answers `recent_short_wakes` like production today (not installed); the view mock is chainable. |

**Proposed database changes (not applied):** `supabase/proposed/`. See §5.

**Untouched:** all files that had pre-existing uncommitted changes, and every untracked file. The only pre-existing modification was `supabase/.temp/cli-latest`.

---

## 4. Request counts: before vs after (measured)

**How it was measured:**
- **Harness:** `tests/api-request-count.cjs`.
- **What it serves:** a production build (`vite build` + `vite preview`), the same for both trees. The dev server was not used because of React StrictMode's double effects.
- **"Before":** a snapshot of the unmodified working tree.
- **Network:** the Supabase URL points to a fake host that Playwright intercepts. A minimal Phoenix server answers Realtime. All other external traffic is blocked.
- **Data and time:** one synthetic family and baby with 40 days of history, under virtual time (`page.clock`).
- **What counts as a request:** every REST/RPC/Auth/Functions request. Realtime joins are counted separately.
- **Plan:** Plus unless stated otherwise.

| Scenario | Before | After | Change |
|---|---|---|---|
| Open app → Home ready | 23 | 22 (21 with RPC installed) | −4 % |
| Home visible, 10 min | 76 | **2** | −97 % |
| Home visible, 60 min | 456 | **31** | −93 % |
| …of which 35-day sleep window reads | 60 | 3 | −95 % |
| …of which 35-day feed reads | 60 | 0 | −100 % |
| …of which entitlement verifications | 60 | 12 | −80 % |
| …of which household context (3 queries per check) | 180 | 12 | −93 % |
| …of which probability-band pilot checks (2 queries per check) | 24 | 0 | −100 % |
| Home **hidden**, 60 min | 180 | **0** | −100 % |
| Resume after 60 min (web: visibility + focus) | 22 | 13 | −41 % |
| Resume after 60 min (iOS: resume + visibility + focus) | 32 | 13 | −59 % |
| Resume after 1 min (iOS) | 32 | **6** | −81 % |
| Another device starts a sleep (Realtime event) | 4 | 3 | −25 % |
| Insights open, 10 min (after the screen loaded) | 42 | **2** | −95 % |
| Offline for 2 min: attempts while offline | 51 | **0** | −100 % |
| Reconnect after 2 min offline | 9 | 12 | +3 (household revalidation on reconnect; was polled every minute before) |
| Free plan, premium locked, 10 min | 72 | 2 | −97 % |
| …requests for premium-only prediction data (Free) | 0 | 0 | locked features generate no load |
| Realtime channels open on Home | 8 (`sleep` ×3, `feed` ×2) | **6** (one per table) | −25 %, no duplicates |
| Channel re-joins while idle | 0 in this run (see note) | 0 | – |

Note: Insights re-created its channel whenever `sessions` changed identity, which happened after every 60-second analytics refetch in production. Under the harness's static data the old code produced equal arrays without a re-render, so the re-join did not show in this run. The cause is fixed in code (§2.6), and the old 60-second refetch is gone.

**Earlier counts.** An earlier run of the harness had a defect: its fake entitlement response carried an empty feature list, so the app rejected it and retried every 60 s in both trees. That inflated both sides equally. The table above uses the corrected harness only.

---

## 5. Database: proposed changes and benchmarks (local, synthetic)

Everything is in `supabase/proposed/` (see its `README.md`). None of it has been applied anywhere except in-memory PGlite. Each file has a matching `.rollback.sql`.

| File | Change |
|---|---|
| `diagnostics/index_inventory.sql` | **Read-only, aggregate-only**: index definitions and usage counters, sequential vs index scans, `pg_stat_statements` totals for the break trigger and view (normalized text), break counts and reminder counts. No row data, names, emails or identifiers. Run first. |
| `20261223090000_performance_indexes.sql` | Indexes on `sleep_breaks(previous_id)`, `sleep_breaks(baby_id)`, `sleep(baby_id, starttime, id) where deleted_at is null`, `feed(baby_id, starttime) where deleted_at is null`, `household_members(user_id)`, `push_subscriptions(user_id)` and `notification_settings(baby_id, user_id) where feeding_reminder_enabled`. **Nothing is assumed missing:** each is created only if no valid index already starts with the same columns, and missing tables are skipped. A `CONCURRENTLY` variant is listed for large tables. The repo's captured schema baseline shows `household_members` keyed only by `(household_id, user_id)`, which cannot serve the `user_id` lookups the RLS helpers make. |
| `20261223091000_incremental_break_invalidation.sql` | Replaces the body of `private.invalidate_breaks()`; see the table below. Same name, owner, `SECURITY DEFINER` and `search_path`; trigger, RLS and grants unchanged. |
| `20261223092000_recent_short_wakes.sql` | `recent_short_wakes(p_baby, p_since)`: exactly the view's rows with `onset >= p_since`, using a lateral indexed predecessor lookup instead of `lag()` over the whole history. **SECURITY INVOKER**, so the caller's RLS applies as through the view. Executable by `authenticated` only. |
| `20261223093000_due_feeding_reminders.sql` + `functions/check-feeding-reminders/index.ts` | One set-based, `service_role`-only query returns only the reminders that are due. The proposed function reads subscriptions in one query and falls back to the old per-setting loop if the SQL isn't installed. Reminders are never skipped for users who haven't opened the app recently. |

The break-invalidation rewrite in detail:

| | Today | Proposed |
|---|---|---|
| Breaks examined | Any break matching an `OR` across three columns, a sequential scan of every family's breaks | Only the changed row's own breaks and the break of its new successor |
| How each is validated | Re-evaluates the `short_wakes` window over the baby's entire history | Indexed lookups of the two rows and of "no row in between" |
| Why that is enough | – | A break depends only on its own baby's rows, never on the time of day |

### 5.1 Sleep write cost (`invalidate_breaks`)

Measured with the real migration files plus the proposed files. Each baby has 30 days of history and every short gap is confirmed. Times are the median of 25 runs.

| Other babies | Breaks in table | Insert today | Insert proposed | Update today | Update proposed |
|---|---|---|---|---|---|
| 10 | 660 | 3.4 ms | 0.64 ms | 2.7 ms | 0.58 ms |
| 50 | 3,060 | 12.0 ms | 0.59 ms | 11.7 ms | 0.54 ms |
| 200 | 12,060 | 37.9 ms | 0.51 ms | 38.7 ms | 0.55 ms |
| 400 | 24,060 | 78.5 ms | 0.62 ms | 78.1 ms | 0.52 ms |

Today's cost grows linearly with **other families'** data; the proposed cost is flat. The audit's earlier benchmark (22 → 721 ms) used a hand-replicated schema with denser break data. The two benchmarks differ in absolute numbers but show the same linear growth.

### 5.2 Interrupted-sleep read (last 3 days)

| Baby's history | Unbounded view (the old app read) | View + onset filter | `recent_short_wakes` | Identical rows |
|---|---|---|---|---|
| 30 days | 1.4 ms | 0.75 ms | 0.49 ms | yes |
| 365 days | 12.7 ms | 2.0 ms | 0.61 ms | yes |
| 730 days | 22.3 ms | 3.0 ms | 0.73 ms | yes |

The application change (the onset filter) helps without any migration. The RPC makes the read independent of the baby's age.

### 5.3 Correctness of the proposals (`tests/proposed-db.test.cjs`, PGlite)

- **Break invalidation:** 4 seeds × 220 random operations. Operations: inserts, start/end edits, soft delete and undelete, moving a sleep to another baby, hard delete, multi-row updates, and confirming gaps. The break table was identical to today's trigger after **every** step, and every remaining break is a valid gap.
- **`recent_short_wakes`:** identical rows to the view for 4 cut-off times × 2 babies × 3 users. For the outsider, both return nothing for another family. `anon` cannot call it.
- **`due_feeding_reminders`:** selects exactly what today's per-setting rule would send. Covered cases: due, not yet due, already notified, non-member, disabled, null minutes, deleted latest feed. App users cannot call it.
- **Rollbacks** restore today's definitions and drop only the indexes the migration created.

---

## 6. Verification results

| Check | Result |
|---|---|
| Unit/integration suite (`node --test tests/*.test.cjs`, PGlite enabled) | **603 / 603 pass**, 0 skipped (baseline: 583 / 583) |
| TypeScript (`tsc -b`) | pass |
| ESLint | pass |
| Production web build (`vite build`) | pass |
| Native web build (`vite build --mode native`) | pass |
| Mobile layout `--quick` | 94 checks pass (same as baseline) |
| Mobile layout `--analysis-only` / `--sleep-insights` / `--settling` / `--live-activity-diagnostics` / `--navigation-only` / `--compatibility-only` / `--entitlements-only` | pass (202 / 82 / pass / 18 / 18 / pass / pass) |
| Mobile layout `--home-only`, `--restoration`, `--prediction-review`, `--bands`, `--care` | fail **identically on the unmodified baseline**, at the same line with the same error. Pre-existing harness issues, unchanged by this work. |
| Prediction equivalence (`sleep-history-equivalence.test.cjs`) | 5 seeds × 150 random local writes, remote events, deletes, reconnects and up to ~50 h of elapsed time. After every step the cached window equals a fresh 35-day query row for row, and `calculateNextSleep` plus `calculateDailySleepForecast` give byte-identical output. **No algorithm, threshold or model input was changed.** |
| Multi-device sync | Remote INSERT/UPDATE/DELETE/soft-delete payloads update the cache and Home (unit + harness `remote_sleep_start`); recovered channels re-read. Two real devices were not used. |
| Offline / reconnect | No requests while offline; one re-read on reconnect; failed reads keep the last known data marked unavailable (unit + harness). |
| Auth / subscription | Entitlement provider browser lifecycle passes (purchase, restore, expiry, enforcement, cached policy, failed refresh). Free and Plus both measured. Locked premium features generated no prediction-data load. |
| Household isolation | Channels keyed by session generation; caches cleared before sign-out; RLS, grants and Realtime filters unchanged; outsider gets no rows from the proposed RPC. |
| iOS lifecycle | Simulated with Capacitor's `pause`/`resume` events and the native `foreground` event (Live Activity tests). **Not run on a device.** |
| Android | There is no Android platform in the repository; not applicable. |

---

## 7. Remaining bottlenecks and targets not fully met

### 7.1 Resume after a long background stay: 13 requests (target ≈ 6)

After 60 minutes in the background, iOS has dropped the Realtime socket, so every subscribed data kind must re-read once. Those reads are what keep sync correct:
- active sleep, last completed sleep and the 35-day window (3);
- feed, diaper and settling (3);
- household (3);
- entitlement, compatibility and the probability-band pilot check (3 + 1).

After a short trip (socket alive) a resume costs 6. Reaching ≈ 6 after long trips needs server help, not more client throttling. **Proposal for approval**, two SECURITY INVOKER RPCs:
- `home_snapshot(p_baby)`: returns the active sleep, the last completed sleep, the last feed, the last diaper and the latest settling attempt in one call (5 → 1);
- `household_context(p_baby)`: replaces the 3 household queries (3 → 1).

**Estimate:** about 7 requests after a long resume.

### 7.2 Other bottlenecks

| Area | Current state | Possible next step |
|---|---|---|
| RLS evaluation cost | The `sleep`/`feed` select policies call SECURITY DEFINER helpers once per row. | Rewrite the policies as `(select private.can_access_baby(baby_id))` or with a membership join. Semantically identical, but it needs its own review because it touches policies. Not done here (the request says never weaken RLS). |
| Cold-open 35-day download | One full window per cold open per baby (≈ 35 days of rows). | Persisting the cache to IndexedDB would remove it. Not done: it would store health-like data on the device longer, which needs a privacy decision. |
| Entitlement verification | Every 5 min while visible: the server sets `recheck_at` and the client caps it at 5 min. | Can be raised server-side without an app change. |
| Visible safety re-reads | Sleep window every 15 min, household every 15 min, compatibility every 15 min, while visible. | Kept deliberately because mobile sockets fail silently. Could be made conditional on channel health (estimate: −60 %). |
| Realtime `postgres_changes` | Supabase checks each change against every subscriber's RLS. Channels per device went from 8 to 6. | At large scale, consider Broadcast from database triggers. |
| `recent_short_wakes` not installed | Until the migration is applied, each device sends one probe that returns 404 per day. | Disappears once applied. |
| Live Activity | One `getActiveSleep` per baby per foreground (now shared with Home). | — |

---

## 8. Behavioural changes to be aware of

1. **History while backgrounded.** A return within 5 minutes does not re-download history; it relies on Realtime plus the channel-recovery resync. Missed events are re-read after 5 minutes hidden, on reconnect, or within 15 minutes while visible.
2. **Compatibility kill-switch latency.** A newly published minimum version reaches an open app within 15 minutes while visible, or on its next activation after 5 minutes. Before, the bound was 5 minutes.
3. **Household membership changes without a Realtime event.** These now show within 15 minutes while visible, or at the next activation after 5 minutes. Before, the bound was 60 s. Loss of access also shows immediately at the next entitlement check, which triggers a household refresh.
4. **Probability-band evidence** is cached for 30 minutes per wake, and pilot enrolment for 1 hour.
5. **Interrupted-sleep question** looks at gaps from the last 3 days only. Insights keeps its own completed-days range.
6. **Writer identity.** `updated_by_user_id` on writes comes from the local session instead of a network `getUser()` call. Authorization is unchanged: RLS validates the JWT on every write.

---

## 9. Rollback

- **Application:** revert the files listed in §3. The changes are confined to the client and need no data migration. Clients built from this tree keep working against the current database, with or without the proposed SQL.
- **Database:** each proposal has its own `.rollback.sql`:
  - indexes: drops only the index names it created;
  - trigger: restores today's function verbatim;
  - RPCs: dropped (the app falls back to the view);
  - reminders: redeploy the current function, then drop the SQL function.

---

## 10. Scalability assessment, readiness and launch recommendation

### 10.1 Scalability

**Request volume.** A device with Home open in the foreground drops from ≈ 456 to ≈ 31 requests per hour (measured). A backgrounded device drops from 180 to 0. **Estimate**, assuming the audit's mix of ~30 % foreground time:

| | Requests per active device per hour |
|---|---|
| Before | ≈ 260 |
| After | ≈ 10–15 |

That is a reduction of roughly 95 %. The largest remaining API cost is the cold-open window download.

**Database.** Once the trigger proposal is applied, the remaining per-request costs are bounded by the requesting family's own data. Sleep writes no longer depend on the total number of families. Interrupted-sleep reads no longer depend on the child's age (measured locally).

### 10.2 Readiness

| | Score |
|---|---|
| Audit | 38 / 100 |
| Application changes only | **≈ 70 / 100** (estimate) |
| With the four proposals applied | **≈ 82 / 100** (estimate) |
| With the §7.1 RPCs and the RLS policy rewrite | **≈ 90 / 100** (estimate) |

### 10.3 Launch recommendation

1. **Build 56 is unaffected.** It is under App Store review and does not contain these changes; nothing here requires pulling it.
2. **Web/PWA.** Deploy these application changes after your review. They are compatible with the current database.
3. **iOS.** Include them in build 57, after build 56 has cleared review. The native app bundles the web code, so iOS devices only benefit from a new build.
4. **Database.**
   1. Run `supabase/proposed/diagnostics/index_inventory.sql` (read-only) and share the aggregate output.
   2. Approve and apply the indexes.
   3. Apply the trigger rewrite (largest server-side win, independent of app versions).
   4. Apply `recent_short_wakes`.
   5. Apply the reminder function, then deploy the scheduler.

   Apply in that order, each separately, watching Supabase CPU between steps.

---

## 11. Production verification still required

- Run the read-only diagnostics and confirm which indexes already exist. Re-check `pg_stat_statements` for `invalidate_breaks` / `short_wakes` before and after each migration.
- After the web deploy:
  - API requests per active user per hour;
  - Supabase CPU;
  - Realtime concurrent channels per connection (aggregate `realtime.subscription` counts only);
  - Edge Function invocations for the reminder scheduler.
- On a physical iPhone with build 57:
  - background/foreground cycles of 1 min, 10 min and 60+ min;
  - airplane mode on/off;
  - Live Activity start/stop from another device;
  - Free and Plus accounts;
  - an account switch.
- Two real devices on one family: start, end, edit and delete sleeps, and confirm the other device updates without a manual refresh.
- Confirm the reminder scheduler's run time and that no reminder is missed during the switch-over, using the function's own counts only.

All numbers in this report come from local, synthetic measurements, unless marked as estimates.
