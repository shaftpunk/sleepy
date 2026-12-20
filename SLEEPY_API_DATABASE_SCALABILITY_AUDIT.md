# Sleepy: API, Database Performance and Scalability Audit

Date: 2026-12-20 · Baseline: `main` @ `a4c73ae` plus the existing uncommitted working tree (left untouched) · Scope: investigation only. No code, data, configuration, migration, deployment, commit or push was changed.

## How to read this report

Every claim carries one of these labels:

| Label | Meaning |
|---|---|
| **CONFIRMED (code)** | Read directly in the source at the cited file and line. |
| **MEASURED (synthetic)** | Measured in a local, disposable PGlite database with synthetic data that reproduces Sleepy's captured RLS helpers, policies, view and trigger. Absolute milliseconds are **not** production numbers (single-threaded WASM Postgres). Scaling *ratios* are meaningful. |
| **ESTIMATE** | Static calculation from code paths and stated assumptions. |
| **HYPOTHESIS** | Plausible but unproven. It needs the production evidence listed in section 4. |

**Production access: none was used.** The Supabase CLI in this repository is linked to the production project. No access token or database password is available in this session, and §3 of the organization's data protection rules forbids querying production with real records. No `pg_stat_*` view, dashboard metric or log was read. **No production measurement appears in this report.** Section 4 lists exactly what to collect.

**Controlled runtime test environment:** the isolated Supabase test project needs `SLEEPY_TEST_REF` and `SLEEPY_TEST_PUBLISHABLE_KEY`, plus synthetic account passwords. None of these are set in this session, so no live runtime measurement was possible. Database-level measurements instead used a disposable PGlite replica in the session scratchpad (scripts `bench.mjs` and `bench2.mjs`, outside the repository).

---

## 1. Executive summary

### Overall infrastructure health score: **38 / 100**

| Dimension | Score | Why |
|---|---|---|
| Correctness and security of data access | 8/10 | Strong RLS and household isolation, consistent session fencing. Nothing below asks to weaken it. |
| Client request efficiency | 2/10 | About 8–9 REST calls per minute per open Home screen, 30–40 calls per foreground transition, and two unconditional 60-second loops that keep running in hidden browser tabs. |
| Query and index design | 4/10 | A full-history window view is polled every minute. A per-write trigger does a sequential scan across all users. Core-table indexes are not in version control and are unverified. |
| Realtime design | 3/10 | 8–10 channels and about 12 `postgres_changes` bindings per device, 4–5 of them on `sleep`. Every event fans out into several refetches. |
| Background jobs | 4/10 | The feeding-reminder scheduler scans every enabled setting with sequential N+1 queries on every tick, whether or not the user is active. |
| Observability | 2/10 | No request or query telemetry. Cron cadence and core indexes are not in the repository. |

### Production scalability readiness: **Not ready for public launch at scale.** It is adequate for a small closed test.

### Are the CPU warnings a launch blocker?
**Conditionally yes.** The warnings appear at a tiny user base, and the code shows request volume growing linearly with active devices. Several database costs grow with *total* data or *total* users. The root cause of today's warnings is **not confirmed**, because no production metrics were available. Treat public launch as blocked until:
1. the production evidence in section 4 identifies the top CPU consumers, and
2. the P0 items in section 7 ship.

Most P0 items are small, low-risk client changes.

### Confirmed root causes (code-level inefficiencies that drive load)
1. **60-second heartbeat refetches 35 days of sleep *and* feed history.** It runs even when the page is hidden (`src/hooks/useAnalyticsData.ts:197-201`). On Home, the 35-day feed list feeds only `computeNextFeedSide`, which needs one feed (`src/pages/Home.tsx:153`).
2. **60-second poll of the `short_wakes` view, which window-scans a baby's entire sleep history**, also when hidden (`src/useQuestion.tsx:19-27, 63`; view in `supabase/migrations/20261213090000_sleep_breaks.sql:16-23`).
3. **Polling cascade from household to entitlement.** The household context polls 3 queries every 60 s (`src/households/HouseholdContextProvider.tsx:42`; `src/services/householdContextService.ts:9-13`). Each poll produces a new `candidates` array, which re-runs the entitlement effect and calls `resolve_household_entitlements` every minute (`src/entitlements/EntitlementProvider.tsx:79`).
4. **Foreground storms.** `visibilitychange`, `resume`, `focus` and `online` are each wired separately to the same refreshes in about 10 components, with no deduplication. One return to the app issues roughly 30–40 requests where about 6 are needed (section 7, journey J11).
5. **Realtime fan-out.** Each device opens 8–10 channels. A single sleep start or stop makes every open device run 6–8 refetch queries, and the writing device runs extra refetches on top of that.
6. **Per-write trigger `private.invalidate_breaks` sequentially scans the whole `sleep_breaks` table across all households.** The `OR` across three columns has no supporting indexes. **MEASURED (synthetic):** write cost rose linearly from 22 ms to 721 ms as `sleep_breaks` grew from 2k to 86k rows. The same write took 0.2–0.5 ms without the trigger.
7. **Feeding-reminder scheduler cost grows with *registered* users.** Every tick loads all enabled `notification_settings` with no bound. For each one it runs a membership RPC and a latest-feed query in sequence (`supabase/functions/check-feeding-reminders/index.ts:59-120`).

### Suspected root causes of the *current* CPU warnings (HYPOTHESES, ranked)
At today's small user base, the confirmed client traffic (about 1 request/s in aggregate) should not by itself saturate even a Micro instance. The current warnings are therefore more likely from:
- **H1. Realtime `postgres_changes` machinery.** WAL decoding and polling (`realtime.list_changes`) run continuously. Per-subscription RLS evaluation runs on every change, and channels churn: `InterruptedHistory` tears down and re-creates its channel every minute (F-12). This query is often the top total-time statement on small Supabase projects.
- **H2. Burstable compute.** Nano, Micro and Small instances have a low baseline CPU and disk I/O budget. A depleted disk I/O budget shows up as `iowait` inside the CPU chart.
- **H3. Unindexed core tables.** The `sleep` and `feed` indexes are not in the repository. Without `sleep(baby_id, starttime)` every Home poll is a sequential scan. **MEASURED (synthetic):** the active-sleep lookup took 8–11 ms without that index and 0.2–1 ms with it, on a 130k-row table.
- **H4. Hidden browser tabs left open** (PWA or desktop) polling every minute around the clock (F-1, F-2).
- **H5. The feeding-reminder cron cadence** (unknown; possibly every minute) multiplied by N+1 queries.

### Missing evidence
Production `pg_stat_statements`, `pg_stat_user_tables`, `pg_indexes`, `cron.job` schedules, Realtime subscription counts, compute size, CPU breakdown (user/system/iowait), the API request mix and Edge Function invocation counts. Section 4 gives exact retrieval steps.

### Top five recommended actions
1. **Stop hidden-page polling and collapse duplicate foreground triggers** into one throttled "app became active" signal (F-1, F-2, F-4). Estimated 50–70% fewer client requests.
2. **Make the 60-second heartbeats incremental or remove them.** Rely on Realtime plus a foreground refresh. Fetch only the last feed on Home. Stop the entitlement re-run on every household poll (F-1, F-3, F-5).
3. **Replace polling of the `short_wakes` view** with a bounded-window query. Add `sleep_breaks(baby_id)` and `sleep_breaks(previous_id)` indexes and restrict the trigger to the affected baby (F-6, F-7).
4. **Verify and add core indexes:** `sleep(baby_id, starttime)`, a partial index for active sleeps, `feed(baby_id, starttime)`, `household_members(user_id)` and `notification_settings(feeding_reminder_enabled)` (F-8, F-9).
5. **Consolidate Realtime to one channel per baby per device,** using broadcast-style "changed" signals instead of 4–5 `postgres_changes` bindings on `sleep`. Make the feeding-reminder job set-based and limited to due work (F-10, F-14).

---

## 2. API inventory

Frequencies are **per open client** unless stated otherwise. "Hidden" means the browser tab or app is not visible. On iOS, WKWebView normally suspends JS shortly after backgrounding. Browser tabs keep running throttled timers (about once per minute).

Columns: **Cache** = client caching or dedup. **Need** = whether the request is necessary as written. **CPU / Scale** = Low, Med or High impact.

### 2.1 App shell and global providers (mounted on every screen)

| # | File:line | Function | Endpoint / table | Trigger | Frequency | Response | Cache | Need | CPU | Scale |
|---|---|---|---|---|---|---|---|---|---|---|
| A1 | `src/components/CompatibilityGate.tsx:40,53-56` | `refresh` | RPC `sleepy_compatibility` | mount, 5-min timer, `online`, `visibilitychange`, `resume` | 12/h + 1–2 per foreground | ~100 B | localStorage fallback, in-flight guard | Yes, but 5-min polling is excessive | Low | Med |
| A2 | `src/auth/AuthProvider.tsx:59,81` | `loadSession`, `onAuthStateChange` | Auth `getSession` (local) and token refresh | mount; auto-refresh | ~1/h refresh | ~1 KB | supabase-js | Yes | Low | Low |
| A3 | `src/components/AuthGate.tsx:62,98` | `checkAccount` | `households` SELECT * | mount and **every new `session` object** (includes hourly `TOKEN_REFRESHED`) | ~1/h | ~300 B | none | Partly (re-check on refresh not needed) | Low | Low |
| A4 | `src/components/BabyLoader.tsx:25-61` | `loadBabies` | `babies` SELECT | mount **and every `currentBabyId` change** | per baby switch | ~200 B/baby | none | Re-load on switch not needed | Low | Low |
| A5 | `src/households/HouseholdContextProvider.tsx:37-43`; `src/services/householdContextService.ts:9-13` | `load` → `getHouseholdCandidates` | `households` SELECT *, `household_members` (filter `user_id`), `baby_households` | mount, **60-s timer** (visible only), `visibilitychange`, `resume`, Realtime | 3 queries/min visible; 6 per foreground | ~1 KB | none | Polling not needed with Realtime + foreground | Med | Med (`user_id` filter has no leading index; F-9) |
| A6 | `src/services/householdContextService.ts:24-27` | `subscribeHouseholdContext` | Realtime: `household_members` (user_id), `baby_households` (baby_id) | per user+baby | 1 channel, 2 bindings | — | — | Yes | Med (H1) | Med |
| A7 | `src/entitlements/EntitlementProvider.tsx:39-79`; `src/services/entitlementService.ts:5` | `load` | RPC `resolve_household_entitlements` | mount, `visibilitychange`, `resume`, timer ≤5 min, **every household poll (new `candidates` ref)** | ~60/h visible + 2–4 per foreground | ~1 KB | localStorage policy cache | ~12/h needed | Low–Med | Med |
| A8 | `src/purchases/RevenueCatSession.tsx:16-18` | `refreshRevenueCatState` | RevenueCat SDK (not Supabase) | `visibilitychange`, `resume` | per foreground | — | SDK cache | Yes | 0 (Supabase) | — |
| A9 | `src/settling/useSettling.ts:67-90` | `useSettlingDelivery` | RPC `settle` / `end_sleep` (only when queue non-empty) | 30-s timer, `online`, `visibilitychange`, `resume` | 0 unless outbox | small | durable outbox | Yes | Low | Low |
| A10 | `src/components/PredictionReminderLifecycle.tsx:53` | `EnabledReminder` → `useAnalyticsData(baby, cancelReminder)` | `sleep` 35-day range plus a `sleep` Realtime channel | iOS + reminder enabled + `smart_insights`; **60-s heartbeat (not visibility-gated)**, focus, resume, online, Realtime | 60/h | ~30–125 KB | none | Duplicates Home's fetch of the same rows | Med | High |
| A11 | `src/components/SleepLiveActivityLifecycle.tsx:16-29`; `src/services/liveActivityService.ts:273-300` | `refreshSleepLiveActivities` | `sleep` active lookup **per baby**; RPC `register_live_activity_token` (dedup by revision) | iOS: native foreground, `resume`, `visibilitychange`, `focus`, sleep Realtime, presentation events | up to 4 per foreground × babies | ~1 KB | queue serialization only | One per foreground is enough | Low | Med |
| A12 | `src/components/NativeSoundLifecycle.tsx:57-74`; `src/services/nativeSoundMonitoring.ts:97,122` | `validateNativeSoundSleep`, `startNativeSound` | `sleep` by id; Edge `sound-monitor-status`; Realtime `sleep` id filter | iOS + Plus sound monitoring active | per foreground / per session | small | — | Yes | Low | Low |
| A13 | `src/services/nativePushService.ts:131,260-285` | `persist` / `setNativePushUser` | RPC `set_native_push_registration` | login; foreground only if no registration | rare | small | yes | Yes | Low | Low |
| A14 | `src/shadow/observe.ts:29-33,130-134` | `flush` | `prediction_observations` INSERT (outbox) | auth change, `online`, `visibilitychange` | only when outbox items | small | localStorage outbox | Yes (pilot) | Low | Low |
| A15 | `src/services/soundEventQueue.ts:11-32` | queue | `auth.getUser` (network) | auth change | rare | — | — | Check whether still needed | Low | Low |

### 2.2 Home screen (`/`)

| # | File:line | Function | Endpoint / table | Trigger | Frequency | Response | Cache | Need | CPU | Scale |
|---|---|---|---|---|---|---|---|---|---|---|
| H1 | `src/pages/Home.tsx:158-165,181-207` | `loadSleepData` | `sleep` active (`endtime is null`, limit 1) + `sleep` last completed (limit 1), SELECT * | mount, **`visibilitychange` + `resume` + `focus` + `online` (each)**, sleep Realtime, `sleepy:settled` | 2 per trigger; up to 3× per foreground | ~1 KB | none | Yes, once | Low (if indexed) | High if unindexed (H3) |
| H2 | `src/pages/Home.tsx:167-172`; `src/services/feedService.ts:199` | `loadFeedData` → `getLastFeed` | `feed` latest | same triggers + feed Realtime | 1 per trigger | ~0.5 KB | none | Yes, once | Low | Med |
| H3 | `src/pages/Home.tsx:174-179`; `src/services/diaperService.ts:23` | `loadDiaperData` | `diaper_changes` latest | same triggers + diaper Realtime | 1 per trigger | ~0.3 KB | none | Yes, once | Low | Low (indexed) |
| H4 | `src/pages/Home.tsx:201-203`; `src/services/sleepRealtime.ts:11-27`, `feedRealtime.ts`, `hooks/subscribeHomeDiapers.ts` | Realtime | `sleep`, `feed`, `diaper_changes` (baby_id) | mount per baby | 3 channels | — | — | Duplicates A10/H5/H6/A11 bindings | Med (H1) | High |
| H5 | `src/hooks/useAnalyticsData.ts:68-120,122-146,197-201,239-276`; `src/services/sleepService.ts:636-677`, `feedService.ts:247` | `loadSessions`, `loadFeeds` | `sleep` **35-day** overlap SELECT *; `feed` **35-day** SELECT * | mount, **60-s heartbeat (no visibility check)**, `visibilitychange`, `focus`, `online`, `resume`, sleep Realtime, feed Realtime, local presentation events | 2/min = **120/h**, also when hidden | sleep ~175–280 rows ≈ 80–125 KB raw; feed ~280–350 rows ≈ 100–150 KB raw | none (`publishSleepEstimateHistory` shares in memory) | Heartbeat unnecessary; Home needs only the last feed | **High** | **High** |
| H6 | `src/useQuestion.tsx:19-27,61-73` | `useBreaks.refresh` / `sync` | **view `short_wakes`** SELECT * (window over full history); RPC `confirm_break` (outbox) | mount, **60-s timer (no visibility check)**, `focus`, `online`, `sleepy:settled`, Realtime `sleep` + `sleep_breaks` | **60/h** + 1 per sleep event | small rows; DB cost grows with history | none | Polling unnecessary; needs only recent gaps | **High** | **High** (F-6) |
| H7 | `src/settling/useSettling.ts:106-160` | `refresh` | `settling_attempts` latest | mount, Realtime SUBSCRIBED, Realtime change, `visibilitychange`, `online`, local events | per event | ~0.3 KB | localStorage | Yes | Low (indexed `settling_latest`) | Low |
| H8 | `src/components/home-clock/ProbabilityBand.tsx:45-80`; `evidence.ts:12-50` | `evidence` | `baby_households`, `prediction_pilot`, `prediction_outcomes` view (pilot only) | `VITE_SLEEP_PROBABILITY_BANDS=true` (documented as true in production), awake window; mount, **5-min timer**, `online`, `offline`, `visibilitychange` | 2 queries / 5 min for **everyone** (incl. non-pilot, incl. Free); +1 view query for pilot | small; view uses lateral subqueries | none (`prior` cache only in shadow) | Pilot enrolment should be cached | Low–Med | Med |
| H9 | `src/pages/Home.tsx:124-140`; `src/shadow/observe.ts:42-54,55-76` | `observe` | `baby_households`, `prediction_pilot` (cached 1 h), `prediction_outcomes`, `prediction_observations` | `VITE_PREDICTION_SHADOW=true` (documented as true in production) + Plus; effect evaluated each minute after wake | non-pilot: 2 queries/h; pilot: + checkpoint inserts | small | 1-h pilot cache | Yes (pilot) | Low | Low |
| H10 | `src/components/GuardianConsentPrompt.tsx:98-109` | RPC `children_needing_consent` | RPC | mount per userId | once per Home mount | tiny | none | Could be once per session | Low | Low |
| H11 | `src/services/sleepService.ts:80-164`, `endSleepCommand.ts:9`, `settling/useSettling.ts:40-43` | `startSleep`, `stopSleep`, `settle`, `end_sleep` | `sleep` INSERT/UPDATE, RPC `settle`, RPC `end_sleep`; **triggers**: `notify_sleep_event` (pg_net → Edge `sleep-notify`), `settling_sleep_change`, `validate_breaks` | user action | ~10–16/day per baby | ~1 KB | outbox for settle | Yes | Med (trigger F-7) | **High** (F-7) |
| H12 | `src/services/sleepService.ts:63-78` | `getCurrentUserId` | **Auth `getUser` (network call to GoTrue)** before every write | each write | +1 auth request per write | ~1 KB | none | No (session/JWT claims suffice) | Low | Low |

### 2.3 Log, Insights, Settings and admin

| # | File:line | Function | Endpoint / table | Trigger | Frequency | Need / note | CPU | Scale |
|---|---|---|---|---|---|---|---|---|
| L1 | `src/pages/History.tsx:136-186` | `refresh` | `sleep` day overlap, `feed` day (paged 200), `diaper_changes` day (paged 200) | mount, `visibilitychange`, `focus`, sleep/feed Realtime | per event | Day-bounded. Good. | Low | Low |
| L2 | `src/pages/History.tsx:171-173` | diaper poll | `diaper_changes` day | **15-s timer while visible** | 240/h visible | Comment says diapers are not in the Realtime publication, yet Home subscribes to them (H4). Resolve which is true. | Low | Med |
| L3 | `src/pages/History.tsx:193-201`, `276` | `open` / `resumeSleep` | `sleep` last completed + active | opening an entry | per tap | OK | Low | Low |
| L4 | `src/components/SleepModal.tsx`, `SleepSplitModal.tsx`; `sleepService.ts:302-442` | update / split / delete | `sleep` UPDATE; RPC `split_sleep_session` | user edit | rare | Each fires all three sleep triggers | Med | Med |
| I1 | `src/pages/SleepInsightsData.tsx:23` | `useAnalyticsData` | 35-day sleep + feed, **another 60-s heartbeat + 2 channels** | Insights open | 120/h | Duplicates Home's data (Home unmounted, so no double while on Insights) | High | High |
| I2 | `src/pages/InterruptedHistory.tsx:26-70` | `load` | **`short_wakes`** (limit 500) + Realtime `sleep_breaks` | mount, `focus`, `online`, `sleepy:break`, **every change of `sessions` (≈ every 60 s via I1 heartbeat)** → channel torn down and re-created each minute | ~60/h + 60 channel re-joins/h | Dependency bug (F-12) | Med–High | High |
| I3 | `src/settling/Insights.tsx:23-41` | `load` | `settling_attempts` 60 days + `sleep` 60-day overlap | mount | once | OK | Low | Low |
| S1 | `src/components/NotificationSettings.tsx:91`; `src/services/notificationSettingsService.ts:9-57` | settings | `notification_settings` SELECT/UPSERT | open Settings | rare | OK | Low | Low |
| S2 | `src/services/pushService.ts:132-323` | web push | `push_subscriptions`, Edge `send-native-push` (test) | user action | rare | OK | Low | Low |
| S3 | `src/components/FamilySettings.tsx:94`; `householdService.ts:149`; `invitationService.ts:33,68` | family | `household_members`, RPCs | open Settings | rare | OK | Low | Low |
| S4 | `src/components/SleepExport.tsx:29,62`; `sleepService.ts:571-596` | export / erasure | `sleep` all history (paged 1000), RPC `request_account_erasure` | user action | rare | Unbounded by design, paged. OK. | Med per call | Low |
| S5 | `src/components/PrivacyRightsRequest.tsx:18`; `services/familyMessageService.ts:11`; `services/appleAuthService.ts:29-74`; `services/subscriptionReconciliationService.ts:13` | various | RPC `submit_privacy_request`, Edge `family-message`, Edge `apple-account-erasure`, Edge `subscription-reconcile` | user action | rare | OK | Low | Low |
| P1 | `src/pages/Predictions.tsx:246` | admin | RPC `prediction_report` (recursive CTE over **global** `short_wakes`, i.e. a window over the whole `sleep` table) | admin opens page | rare | Expensive per call; grows with total data | **High per call** | High |
| P2 | `src/adminTraffic.ts:28,52` (untracked) | admin | RPC `admin_traffic_48h` (`sleep` / `feed` / `diaper_changes` by `created_at`, `auth.users`) | page load, auth events, button | rare | Likely sequential scans (no `created_at` index in repo) | Med per call | Med |
| — | `src/pages/Analysis.tsx` | — | `useAnalyticsData` | **Not imported by any route** (`/analysis` redirects to `/`) | 0 | Dead code. No runtime cost. | — | — |

### 2.4 Server side: triggers, scheduled jobs and Edge Functions

| # | Location | What | Trigger / cadence | DB operations per run | Scales with |
|---|---|---|---|---|---|
| D1 | `supabase/migrations/20260921120000_sleep_event_notifications.sql:118-183` | `notify_sleep_event` trigger: reads `vault.decrypted_secrets`, `net.http_post` → Edge `sleep-notify` | every sleep start (INSERT with null endtime) and end | 1 vault decrypt + 1 pg_net row, then the Edge Function's recipient queries | sleep writes |
| D2 | `20261213090000_sleep_breaks.sql:46-55` | `validate_breaks` → `invalidate_breaks()` | **every** INSERT or UPDATE of `baby_id`, `starttime`, `endtime` or `deleted_at` on `sleep` (including `end_sleep`, `settle`, edits) | **sequential scan of all `sleep_breaks`**, then a correlated `short_wakes` window per candidate row | **total users** (F-7) |
| D3 | `20261212100000_settling_attempts.sql:55-64` | `settling_sleep_change` | sleep writes | indexed UPDATE on `settling_attempts` (`settling_one_active`) | writes (fine) |
| D4 | cron `check-feeding-reminders` → `supabase/functions/check-feeding-reminders/index.ts:59-300` | load **all** enabled `notification_settings` (no bound), then per row in sequence: RPC `feeding_reminder_member`, latest `feed`, and `push_subscriptions` / native when due | **cadence not in repo** (docs reference "scheduler ticks"; verify `cron.job`) | 1 + 2N (+ sends) per tick | **registered users with reminders enabled**, including inactive (F-14) |
| D5 | cron `sleepy-subscription-maintenance` → `supabase/functions/_shared/subscriptionRuntime.ts` | subscription reconciliation / maintenance | cadence not in repo (docs mention hourly retries) | unknown; verify | paid users (probably) |
| D6 | cron `sleepy-privacy-retention` (`docs/privacy-gdpr-workstream.md:176`) | `run_privacy_retention(true,false)` | weekly (Mon 03:15 UTC) | category deletes | deleted rows (fine) |
| D7 | Edge `revenuecat-webhook`, `subscription-reconcile`, `family-message`, `sound-monitor-status`, `send-native-push`, `apple-account-erasure` | event driven | per purchase, message or sound session | small | events |
| D8 | Edge `send-push` | retired (410) | none | 0 | — |
| D9 | Realtime publication | `sleep`, `feed`, `settling_attempts`, `sleep_breaks`, probably `household_members`, `baby_households`, and maybe `diaper_changes` (only two are added in repo migrations) | continuous WAL decoding | per change × matching subscriptions | **devices × changes** (F-10) |

**Storage:** no Supabase Storage usage was found. **Data sent outside Supabase:** RevenueCat SDK, APNs and Web Push, all from Edge Functions or native code.

---

## 3. Performance findings

Severity applies to **public-launch scale**. Request-reduction estimates are per active device.

### F-1 · Critical · 60-second heartbeat re-downloads 35 days of sleep and feed history, even when hidden
- **Evidence (CONFIRMED, code):** `src/hooks/useAnalyticsData.ts:197-201` runs `loadSessions()` and `loadFeeds()` every 60 s with no `document.hidden` check. The window is `ANALYTICS_WINDOW_DAYS = 35` (line 36). The queries are `select *` (`src/services/sleepService.ts:642-665`, `feedService.ts:251-258`). The same hook is mounted by Home (`Home.tsx:121`), Insights (`SleepInsightsData.tsx:23`) and the iOS prediction reminder (`PredictionReminderLifecycle.tsx:53`).
- **Root cause:** the heartbeat was a safety net for missed Realtime events (comment at lines 234-238), but foreground and Realtime refreshes already exist.
- **Current behavior:** 120 requests and about 0.2–0.3 MB raw JSON per hour per open Home, around the clock in an open browser tab. On Home, the 35-day feed list is used only by `computeNextFeedSide(feeds)` (`Home.tsx:153`), which needs the most recent breast feed.
- **Recommendation:**
  1. Gate the heartbeat on visibility.
  2. Replace it with an incremental sync: `updated_at > lastSeen` (needs an `updated_at` index or `(baby_id, updated_at)`), or drop it and rely on Realtime plus foreground refresh.
  3. On Home, fetch only the last breast feed.
  4. Fetch the 35-day window only when a Plus feature that needs it is enabled. Free Home needs about 24–48 h for the clock.
- **Estimated reduction:** 90–98% of heartbeat traffic, which is about 40–50% of steady-state Home requests and most of the egress.
- **Complexity:** Low (gate, last-feed) to Medium (incremental). **Regression risk:** Low–Medium. Prediction freshness depends on Realtime; keep the foreground refetch. **Confidence:** High.

### F-2 · Critical · `useQuestion` polls `short_wakes` every 60 s, including when hidden
- **Evidence (CONFIRMED, code):** `src/useQuestion.tsx:63` (`setInterval(run, 60000)` with no visibility check). `refresh()` runs `select * from short_wakes where baby_id = ?` with no date bound (lines 21-24). It also refreshes on every `sleep` or `sleep_breaks` change (lines 66-72) and on `focus`.
- **Root cause:** the outbox retry for `confirm_break` and the gap list share one loop.
- **Recommendation:** run the outbox retry only when the outbox is non-empty. Refresh gaps on Realtime and foreground only, and bound them to recent days (for example `onset >= now() - 48h`). See F-6 for the view itself.
- **Estimated reduction:** about 60 queries/h per open Home, about 95% of this path. Each removed query is a full-history window scan.
- **Complexity:** Low. **Risk:** Low. **Confidence:** High.

### F-3 · High · Household poll re-triggers the entitlement RPC every minute
- **Evidence (CONFIRMED, code):** `HouseholdContextProvider.tsx:42` runs a 60-s poll of 3 queries (`householdContextService.ts:9-13`). Each poll calls `setSnapshot` with a new `candidates` array (line 30). `EntitlementProvider.tsx:79` lists `candidates` as an effect dependency, so it cleans up, re-subscribes its listeners and calls `resolve_household_entitlements` (line 46) again.
- **Current behavior:** 4 requests/min visible: 3 household plus 1 entitlement. The resolver's own `recheck_at` is about 5 min.
- **Recommendation:**
  - Remove the household poll; Realtime and foreground refresh already exist.
  - Keep `setSnapshot` stable when candidate IDs and roles are unchanged.
  - Depend on a stable key (sorted IDs) instead of the array.
  - Use `household_members` by `user_id` with an index (F-9).
- **Estimated reduction:** about 230 requests/h per open device, about 98% of this path.
- **Complexity:** Low. **Risk:** Low. Membership removal still arrives through RLS errors, Realtime and foreground refresh. **Confidence:** High.

### F-4 · High · Foreground and resume storms: no shared "app became active" signal
- **Evidence (CONFIRMED, code):** separate listeners for `visibilitychange`, `resume`, `focus` and `online`, each calling a full refresh with no dedup or throttle:
  - Home: `Home.tsx:204-207`
  - useAnalyticsData: `useAnalyticsData.ts:250-253`
  - HouseholdContext: `HouseholdContextProvider.tsx:43`
  - Entitlements: `EntitlementProvider.tsx:76`
  - CompatibilityGate: `CompatibilityGate.tsx:54-56`
  - useSettling: `useSettling.ts:148-149`
  - useQuestion: `useQuestion.tsx:64`
  - ProbabilityBand: `ProbabilityBand.tsx:70-72`
  - LiveActivity: `SleepLiveActivityLifecycle.tsx:25-28`
  - AuthProvider: `AuthProvider.tsx:99-100,131`

  On iOS one foreground transition fires `resume`, `visibilitychange`, often `focus` and the native `foreground` event.
- **ESTIMATE:** about 30–40 Supabase requests per return to the app (journey J11) where about 6 are needed. At 20–40 opens per day, that is 600–1,600 requests/day per device from resume alone.
- **Recommendation:** add one `appActive` event source that coalesces all four signals, throttled to one per ≥5–10 s. All data hooks subscribe to it. Add a per-key in-flight dedup and short TTL (for example 5–15 s) in a tiny shared query cache.
- **Estimated reduction:** 75–85% of resume traffic. **Complexity:** Medium (touches about 10 hooks). **Risk:** Low–Medium (freshness after resume must be preserved; tests exist). **Confidence:** High.

### F-5 · High · Duplicate fetches and Realtime bindings for the same baby's data
- **Evidence (CONFIRMED, code):** on Home with one baby, the following all subscribe to `sleep` for the same baby and each refetch independently on every change:
  - Home H1 (`Home.tsx:201`)
  - useAnalyticsData H5 (`useAnalyticsData.ts:203`)
  - useQuestion H6 (`useQuestion.tsx:67`)
  - LiveActivity A11 (`SleepLiveActivityLifecycle.tsx:29`, iOS)
  - Reminder A10 (iOS)

  Home also fetches active and last sleep separately (H1), though the 35-day H5 result already contains both. Feed appears in H2 and H5.
- **Recommendation:** add one per-baby data store (the repository already uses zustand) holding the active sleep, the recent window, the last feed and the last diaper. Fill it with one fetch and update it from one Realtime channel. Derive the Home, Live Activity and reminder views from it.
- **Estimated reduction:** 60–75% of per-event refetches. 4 of 5 `sleep` bindings removed. **Complexity:** Medium–High. **Risk:** Medium (freshness fences and session-generation checks must be preserved). **Confidence:** High.

### F-6 · High · `short_wakes` view window-scans a baby's full history; polled and used in a trigger
- **Evidence (CONFIRMED, code):** `20261213090000_sleep_breaks.sql:16-23`: `lag()` over `partition by baby_id order by starttime,id` across all non-deleted sleep rows, `security_invoker`, so `sleep` RLS (`private.can_access_baby(baby_id)`, not wrapped) is evaluated per row. The view is used by H6 (60-s poll), I2, `confirm_break`, the `invalidate_breaks` trigger and `prediction_report` (globally).
- **MEASURED (synthetic):** the `baby_id` predicate is pushed into the window (window rows equal that baby's rows), but cost is linear in that baby's whole history:

  | History | Baby's sleep rows | `short_wakes` (indexed) | 35-day read (indexed) |
  |---|---|---|---|
  | 30 days | 216 | 6.9 ms | 7.5 ms |
  | 180 days | 1,296 | 33.4 ms | 7.7 ms |
  | 365 days | 2,628 | 75.4 ms | 13.9 ms |
  | 730 days | 5,256 | 139.5 ms | 9.9 ms |

  The ratio is about 20× from 1 month to 2 years, while the bounded 35-day read stays flat.
- **Recommendation:** for clients, query only a recent window, using a bounded SQL function such as `short_wakes_since(baby, since)` that applies `starttime >= since - 1 day` **inside** the window input. For the trigger, check only the rows adjacent to `NEW`/`OLD`. Keep `security_invoker` and RLS.
- **Estimated reduction:** 90–99% of `short_wakes` DB time for babies older than a few months. **Complexity:** Medium. **Risk:** Medium; gap semantics need tests (the PGlite suites exist). **Confidence:** High.

### F-7 · High (Critical at scale) · `invalidate_breaks` trigger sequentially scans the global `sleep_breaks` on every sleep write
- **Evidence (CONFIRMED, code):** `20261213090000_sleep_breaks.sql:46-55`: `delete from sleep_breaks b where (b.baby_id=new.baby_id or b.sleep_id=new.id or b.previous_id=new.id) and not exists (select from short_wakes …)`. `sleep_breaks` has only a primary key on `sleep_id` (lines 2-9). There is no index on `baby_id` or `previous_id`, so the `OR` forces a sequential scan of the whole table. It fires on every insert and on updates of `starttime`, `endtime`, `deleted_at` and `baby_id`: every start, end, edit, split, delete and settle.
- **MEASURED (synthetic), same single write, varying other households:**

  | Other babies | `sleep_breaks` rows | Write with trigger | Write without trigger | Plan |
  |---|---|---|---|---|
  | 10 | 2,196 | 22.5 ms | 0.5 ms | Seq Scan on `sleep_breaks` |
  | 50 | 10,836 | 74.3 ms | 0.2 ms | Seq Scan |
  | 200 | 43,236 | 300.9 ms | 0.3 ms | Seq Scan |
  | 400 | 86,436 | 720.6 ms | 0.2 ms | Seq Scan |

  The synthetic break density is deliberately high (one per five sleeps). Real density is unknown. The **linear-in-total-users** shape is what matters. Today's production cost is probably small because the feature shipped on 13 Dec.
- **Recommendation:** add indexes on `sleep_breaks(baby_id)` and `sleep_breaks(previous_id)` (or rewrite as `where b.baby_id = new.baby_id` only, because `sleep_id` and `previous_id` imply the same baby). Validate only breaks whose `sleep_id` or `previous_id` is `NEW`, `OLD` or their neighbours. Use the bounded logic from F-6. Consider statement-level triggers with transition tables for batch writes.
- **Estimated reduction:** write cost back to O(rows of one baby), more than 99% at scale. **Complexity:** Low (index) to Medium (rewrite). **Risk:** Low (index) / Medium (logic). **Confidence:** High.

### F-8 · High (unverified) · Core-table indexes are not in version control
- **Evidence (CONFIRMED, code):** no migration creates `sleep`, `feed`, `babies`, `households`, `household_members` or `baby_households`. The baseline (`supabase/baselines/household-authorization.json`) captures columns, constraints, policies and functions but **no indexes**. The only `sleep`-related indexes in the repository are on side tables. Every hot path filters `sleep` and `feed` by `baby_id` and sorts by `starttime` or `endtime`.
- **MEASURED (synthetic, 130k-row `sleep`):** active-sleep lookup 8–11 ms without `(baby_id, starttime)` versus 0.2–1.1 ms with it. The 35-day read was about 2× slower without it. Without the index, every query's cost grows with *total* rows.
- **Recommendation:** read `pg_indexes` (section 4). Ensure at least:
  - `sleep(baby_id, starttime)`
  - partial `sleep(baby_id) where endtime is null and deleted_at is null`
  - `sleep(baby_id, endtime desc) where deleted_at is null and endtime is not null` (last completed)
  - `feed(baby_id, starttime)`
  - `notification_settings(feeding_reminder_enabled) where feeding_reminder_enabled`

  Capture the real schema as a migration baseline.
- **Estimated reduction:** if indexes are missing, 90%+ of per-query I/O. **Complexity:** Low. **Risk:** Low (create concurrently). **Confidence:** Medium until verified.

### F-9 · Medium · `household_members` queried by `user_id` with no leading index
- **Evidence (CONFIRMED, baseline):** primary key `(household_id, user_id)` only. The client filters `.eq("user_id", userId)` every 60 s (`householdContextService.ts:11`), and Realtime filters on `user_id` (line 25). `getMyHouseholds` relies on an RLS helper per row.
- **Recommendation:** add an index `household_members(user_id, household_id)`. This also helps every `can_access_baby` call that starts from the user. **Reduction:** O(table) to O(1) per call. **Complexity / risk:** Low. **Confidence:** High.

### F-10 · High · Realtime `postgres_changes` fan-out and channel count
- **Evidence (CONFIRMED, code):** channels per device on Home:
  - sleep (Home)
  - feed (Home)
  - diaper (Home)
  - sleep + feed (analytics)
  - sleep + sleep_breaks (`useQuestion`)
  - settling_attempts
  - household_members + baby_households
  - on iOS: sleep (Live Activity), sleep (reminder) and sleep-by-id (sound)

  That is 8–10 channels and about 11–13 bindings, 4–5 of them on `sleep`. One sleep start produces events on `sleep`, plus `settling_attempts` (trigger D3), plus possibly `sleep_breaks` (trigger D2). Each event drives the refetches in F-5.
- **HYPOTHESIS (H1):** Supabase evaluates every `postgres_changes` subscription for each change and checks RLS per subscriber. WAL is polled continuously. Cost grows roughly with changes × subscriptions on the table, so super-linearly with active users. Supabase's own guidance recommends Broadcast for scale.
- **Recommendation:**
  - In the short term, one channel per baby per device, with one binding per table, fanned out in-process.
  - In the medium term, database-triggered **Broadcast** (`realtime.send` / `broadcast_changes`) to a private per-baby topic authorised by RLS on `realtime.messages`, carrying only "changed + id". Clients then do one bounded incremental fetch.
  - Remove the `diaper_changes` binding if the table is not published (L2 comment).
- **Estimated reduction:** 70–85% of subscriptions and realtime DB work. **Complexity:** Medium–High. **Risk:** Medium. **Confidence:** High (fan-out) / Medium (DB cost share until measured).

### F-11 · Medium · Probability-band evidence queries run for every user every 5 minutes
- **Evidence (CONFIRMED, code):** `ProbabilityBand.tsx:69` and `evidence.ts:12-28`: two queries (`baby_households`, `prediction_pilot`) every 5 min and on visibility and online changes. This runs for all users while awake, Free included (the band is not gated by `advanced_analysis`, `SleepClock.tsx:105`). Production has `VITE_SLEEP_PROBABILITY_BANDS=true` (`docs/release-candidate-7d19f24.md:43`). Non-pilot users always get `[]`.
- **Recommendation:** cache pilot enrolment per session (as `shadow/observe.ts:43` already does for 1 h), or expose it through the entitlement resolution. Gate on Plus.
- **Reduction:** about 24–36 requests/h per awake Home, down to about 1/h. **Complexity / risk:** Low. **Confidence:** High.

### F-12 · Medium · `InterruptedHistory` re-subscribes and re-queries every minute
- **Evidence (CONFIRMED, code):** `src/pages/InterruptedHistory.tsx:70` has effect dependencies `[babyId, from, sessions]`. `sessions` gets a new array on every 60-s analytics heartbeat (I1), so the effect tears down and re-creates the `insights-breaks:<uuid>` channel and re-runs `short_wakes` every minute while Insights is open.
- **Recommendation:** depend on `babyId` and `from` only. Refresh on `sleep_breaks` Realtime and the app-active signal.
- **Reduction:** about 60 queries and 60 channel joins and leaves per hour on Insights. **Complexity / risk:** Low. **Confidence:** High.

### F-13 · Medium · RLS select policies on `sleep` and `feed` call a SECURITY DEFINER function per row
- **Evidence (CONFIRMED, baseline):** `sleep_select_household` and `feed_select_household` use `private.can_access_baby(baby_id)` without the `(select …)` wrapper used elsewhere (`babies`, `households`). The SQL function cannot be inlined (SECURITY DEFINER), so it runs once per scanned row. A 35-day read of about 250 rows therefore runs about 250 membership `EXISTS` sub-queries.
- **MEASURED (synthetic):** the difference was small (7.5 ms versus 7.8 ms on the 35-day read). The function is cheap with primary-key lookups, so this is **not** a primary CPU driver. The policy argument depends on the row's `baby_id`, so a plain wrap does not reduce calls. The real fix is to scan fewer rows (F-1, F-6).
- **Recommendation:** no policy change needed now. If profiling shows it hot, an `IN (select baby_id from accessible_babies())` pattern with a set-returning helper can run once per statement **without weakening isolation**. **Confidence:** Medium.

### F-14 · High at scale · Feeding-reminder scheduler: unbounded scan with sequential N+1 queries per tick
- **Evidence (CONFIRMED, code):** `supabase/functions/check-feeding-reminders/index.ts:59-74` selects all enabled settings with no limit. Lines 83-120 then run, per setting and in sequence, the `feeding_reminder_member` RPC and the latest feed (plus `push_subscriptions` when due). The cadence is not in the repository (`docs/release-handover.md:144` lists the job; `docs/go-live-status.md:13,36` mentions scheduler ticks).
- **ESTIMATE:** if the job runs every minute, each enabled user costs 2 queries per minute, about 2,880 per day, **even if they have not opened the app in 30 days**. At 10k enabled users that is about 20k queries per tick and 29M per day, and sequential awaits will exceed the Edge Function timeout long before that.
- **Recommendation:** replace with one set-based SQL function. Join enabled settings with membership and `max(feed.starttime)` per baby, filter to *due and not yet notified*, and return only due rows. Index `notification_settings` on enabled settings. Run every 5 min, or better, event-driven: schedule from feed insert with a `next_due_at` column and pick due rows with `where next_due_at <= now()` from a partial index. Skip users inactive for more than N days (policy decision).
- **Reduction:** O(enabled users) to O(due reminders), more than 99% at scale. **Complexity:** Medium. **Risk:** Medium (delivery semantics; tests exist in `tests/phase1-security.test.cjs`). **Confidence:** High (shape) / Low (current cost; cadence unknown).

### F-15 · Medium · Sleep start or end triggers a vault decrypt and an outbound HTTP call
- **Evidence (CONFIRMED, code):** `notify_sleep_event` reads `vault.decrypted_secrets` and calls `net.http_post` on each start and end (`20260921120000_sleep_event_notifications.sql:144-170`). That costs one Edge Function invocation plus recipient queries per event, including for babies whose household has no member with notifications enabled.
- **Recommendation:** skip dispatch when no other member has sleep notifications enabled (a cheap `EXISTS` on an indexed `notification_settings`). Consider a queue table drained in batches.
- **Reduction:** proportional to the share of households without notification recipients. **Complexity:** Low. **Risk:** Low. **Confidence:** Medium.

### F-16 · Low · Unnecessary round trips
- `supabase.auth.getUser()` makes a network call to GoTrue on every write (`sleepService.ts:63-78`; also `feedService.ts:52`, `pushService.ts:132,265`, `revenueCatService.ts:21`, `nativeSoundMonitoring.ts:83,140`). Use the session's user or `getClaims()`.
- AuthGate re-runs `getMyHouseholds` on every `session` object change, including hourly token refresh (`AuthGate.tsx:98`).
- BabyLoader refetches the baby list on every baby switch (`BabyLoader.tsx:57-61`).
- `GuardianConsentPrompt` calls its RPC on every Home mount (`GuardianConsentPrompt.tsx:98-109`). Cache it per session.
- CompatibilityGate polls every 5 min (`CompatibilityGate.tsx:53`). Once per foreground and every 30–60 min is enough.
- History polls diapers every 15 s while visible (`History.tsx:171`).
- **Reduction:** about 5–10% of requests. **Complexity / risk:** Low. **Confidence:** High.

### F-17 · Medium · `select *` and egress
- **Evidence (CONFIRMED, code):** the hot reads are `select *` (`sleepService.ts:453,498,537,644`; `feedService.ts:253`). Sleep rows include four UUID audit columns and timestamps. These are about 450 B of raw JSON per row.
- **ESTIMATE:** with the current heartbeat, about 12 MB/h raw per open Home, or about 2–3 MB/h if gzip applies (compression ratio unverified). The heartbeat dominates egress (section 6).
- **Recommendation:** select only the needed columns. Apply F-1 first.
- **Reduction:** 30–50% of bytes per row, on top of F-1. **Complexity / risk:** Low. **Confidence:** Medium.

### F-18 · Low (admin) · Admin RPCs scan globally
- `prediction_report` (`20261213100000_prediction_admin.sql:6+`) runs a recursive CTE over the **global** `short_wakes`, which is a window over the entire `sleep` table, with correlated sub-queries.
- `admin_traffic_48h` (untracked migration) filters `sleep`, `feed` and `diaper_changes` by `created_at`, which has no index in the repository.

These run rarely but are heavy per call, and they should never be scheduled or auto-refreshed. **Recommendation:** add date bounds, use a pre-aggregated table, or run them on a read replica later.

### F-19 · Informational · What is already good
- Session-generation fencing.
- Durable outboxes for `settle` and `confirm_break` with bounded retries (`shadow/observe.ts:102-107` caps at 3).
- `end_sleep` is idempotent.
- Bounded day queries in the Log.
- Paged exports.
- The `settling_attempts` indexes.
- The entitlement resolver (cheap, indexed).
- Live Activity token registration is deduplicated by revision.
- `SleepClock` animation and the 1-s `now` tick are **purely local**: the 1-s `setNow` in `Home.tsx:222-232` and `History.tsx:40` triggers **no** network request. The prediction memo recalculates once per minute (`useNextSleepPrediction.ts:8`) and is local.
- The shadow observer re-evaluates each minute but caches pilot enrolment for 1 h.

No retry storms were found. Failed reads do not loop. The worst case is that the outboxes retry on 30-s or 60-s timers **only while items are queued**.

---

## 4. Production evidence: what to collect

No production metrics were read. Please collect the following **aggregate** data. Run SQL in the Supabase SQL editor as `postgres`; every query below is read-only and lightweight. **Do not** select the `claims` column of `realtime.subscription`, `query` from `pg_stat_activity`, or anything from data tables. Before sharing output, check `query` text for literal values and redact them.

**Dashboard (Supabase project):**
1. **Settings → Compute and Disk:** compute size (Nano, Micro, Small and so on), disk size and type, and IOPS and throughput.
2. **Reports → Database** (or Observability), last 7 days: CPU broken into user, system, **iowait** and irq; memory; **disk I/O budget %**; connections by role. A high iowait or a depleted I/O budget points to disk, not CPU.
3. **Reports → API:** total requests per hour and the top paths (counts only).
4. **Reports → Realtime:** peak concurrent connections, channel joins and messages per day.
5. **Edge Functions →** each function: invocations per day, error rate, median duration.
6. **Billing → Usage:** egress, MAU, Realtime messages, function invocations, database size.

**SQL (read-only):**
```sql
-- 0. When were stats last reset (interpret totals relative to this)
select stats_reset from pg_stat_statements_info;

-- 1-5. Top 20 by total time / calls / mean / rows / block reads + temp (change ORDER BY)
select left(regexp_replace(query,'\s+',' ','g'),200) as q, calls,
       round(total_exec_time)::bigint as total_ms, round(mean_exec_time::numeric,2) as mean_ms,
       rows, shared_blks_hit, shared_blks_read, temp_blks_written,
       round((100*total_exec_time/sum(total_exec_time) over ())::numeric,1) as pct_time
from pg_stat_statements
order by total_exec_time desc   -- then: calls desc | mean_exec_time desc | rows desc | shared_blks_read+temp_blks_written desc
limit 20;

-- 6. Sequential scans, rows read vs live rows, vacuum state
select relname, seq_scan, seq_tup_read, idx_scan, n_live_tup, n_dead_tup,
       last_autovacuum, last_autoanalyze, autovacuum_count
from pg_stat_user_tables order by seq_tup_read desc limit 25;

-- 7. Indexes that actually exist on the hot tables (critical: F-8)
select tablename, indexname, indexdef from pg_indexes
where schemaname='public' and tablename in ('sleep','feed','diaper_changes','household_members',
 'baby_households','notification_settings','sleep_breaks','settling_attempts','push_subscriptions',
 'native_push_tokens','prediction_observations','babies','households')
order by tablename, indexname;

-- 8. Index usage
select relname, indexrelname, idx_scan, pg_size_pretty(pg_relation_size(indexrelid)) size
from pg_stat_user_indexes order by idx_scan asc limit 30;

-- 9. Table sizes (row counts only)
select relname, n_live_tup, pg_size_pretty(pg_total_relation_size(relid)) total
from pg_stat_user_tables order by pg_total_relation_size(relid) desc limit 20;

-- 10. Scheduled jobs and last-24h run statistics (no command text needed)
select jobid, jobname, schedule, active from cron.job;
select jobid, status, count(*), avg(end_time-start_time) avg_duration
from cron.job_run_details where start_time > now()-interval '24 hours' group by 1,2 order by 1;

-- 11. Realtime: what is published and how many subscriptions exist (counts only)
select schemaname, tablename from pg_publication_tables where pubname='supabase_realtime';
select entity::regclass as tbl, count(*) from realtime.subscription group by 1 order by 2 desc;

-- 12. Connections and long transactions (no query text)
select usename, application_name, state, count(*) from pg_stat_activity group by 1,2,3 order by 4 desc;
select pid, usename, state, wait_event_type, now()-xact_start as xact_age
from pg_stat_activity where xact_start < now()-interval '1 minute' order by xact_age desc;

-- 13. Locks and database-level counters
select mode, granted, count(*) from pg_locks group by 1,2 order by 3 desc;
select datname, xact_commit, xact_rollback, blks_read, blks_hit, temp_files, temp_bytes, deadlocks
from pg_stat_database where datname = current_database();

-- 14. pg_net backlog (sleep-notify dispatch)
select count(*) from net.http_request_queue;
```
Alternatively, `npx supabase inspect db outliers|calls|seq-scans|index-usage|table-stats|vacuum-stats --linked` gives the same aggregates. Avoid `locks` and `long-running-queries` there because they print live query text. Do **not** reset statistics or run `EXPLAIN ANALYZE` on production without approval.

**What to look for:**
- `realtime.list_changes` / `apply_rls` near the top supports H1.
- `short_wakes` and the `invalidate_breaks` delete support F-6 and F-7.
- Sequential scans on `sleep` or `feed` support H3 and F-8.
- `notification_settings` plus `feeding_reminder_member` calls far above active users support F-14.
- PostgREST 35-day range reads dominating by calls support F-1.
- High iowait or a depleted I/O budget supports H2.

---

## 5. Feature workload comparison (ranked by estimated backend load)

| Rank | Feature | Requests (open Home, per device-hour) | Server work | Local or server compute | History re-downloaded? | Date-bounded? | Runs when inactive or disabled? | Free users pay Plus cost? |
|---|---|---|---|---|---|---|---|---|
| 1 | **Data sync behind Sleep Clock, Sleep Wave, Daily Plan, Predictions and Night Forecast** (`useAnalyticsData`) | 120 (+60 iOS reminder) | 35-day range scans, RLS per row | **Local** (all prediction maths runs in the client: `analytics/*`) | **Yes, every minute** | 35 days | **Yes: hidden tabs** | Yes: the 35-day window serves Plus planning; Free needs about 1–2 days |
| 2 | **Interrupted-sleep questions** (`useQuestion`, `InterruptedHistory`) | 60 (+60 on Insights) | full-history window | server view | Yes (whole history) | **No** | **Yes: hidden tabs** | Yes (not tier-gated) |
| 3 | **Household sync and entitlement checks** | 180 + 60 | small indexed lookups, RPC | server | n/a | n/a | No (visibility-gated) but polled | Yes, entitlement for everyone (required) |
| 4 | **Sleep registration and editing** | ~1–2 writes × 7–8 refetches per event per device | 3 triggers per write, including a **global sequential scan** (F-7), pg_net, Edge `sleep-notify` | server | refetches 35 days on each change | partly | n/a | n/a |
| 5 | **Realtime household sync** | 8–10 channels | WAL decoding plus per-subscription RLS | server | triggers refetches | — | while app open | Yes |
| 6 | **Notifications and reminders** (cron) | — | **N+1 over all enabled settings per tick** | server | latest feed per user per tick | — | **Yes: inactive users included** | Free feature |
| 7 | **Historical sleep probability (bands)** | 24–36 | pilot lookups; view with lateral sub-queries (pilot) | server + local | 35-day outcomes (pilot) | yes | while awake on Home | **Yes, not Plus-gated** (F-11) |
| 8 | **Shadow mode** | ~2/h (+ pilot inserts) | inserts; RLS with 3 `EXISTS` | local + insert | outcomes (pilot) | yes | Plus + flag | no |
| 9 | **Smart Insights / Advanced Analysis** (Insights page) | 120 + 60 (while open) | as rank 1 and 2, plus `settling` 60-day once | local | yes | 35 / 60 days | Insights only | Yes, while enforcement is off |
| 10 | **Live Activity** (iOS) | up to 4 × babies per foreground | active-sleep lookups; token RPC (dedup) | server | no | yes | foreground only | `smart` estimate is local |
| 11 | **Sound monitoring** | per session: Edge lease + validation | small | local audio; no events stored (privacy policy 1.1) | no | — | only while active | Plus-gated (`NativeSoundLifecycle.tsx:54`) |
| 12 | **Subscription verification** | entitlement RPC (rank 3) + RevenueCat SDK + webhook/reconcile Edge | small | server | — | — | cron maintenance | — |
| 13 | **Admin and analytics** | rare | **heavy per call** (global window, unindexed `created_at`) | server | yes | partly | on demand | n/a |

**Disabled-feature check:** Plus gating (`useFeatureAccess`) mostly gates *computation* (`Home.tsx:122-123`), not *fetching*. Global enforcement is currently **off** (`docs/app-store-submission-v1.md:9`), so every household effectively has Plus today. Hiding a feature in the UI does **not** stop:
- the 35-day sync
- `useQuestion`
- the band evidence queries
- the household and entitlement polling.

---

## 6. Realistic user journeys, scalability and cost model

### 6.1 User journeys (ESTIMATE, static, one baby, web unless noted)

No live runtime measurement was possible (section 0). These counts come from the code paths above. "Req" means Supabase REST, RPC or Edge requests. Realtime joins are listed separately.

| ID | Journey | Current req | Necessary req | Realtime joins | Notes |
|---|---|---|---|---|---|
| J1 | Open Sleepy (cold) | ~20–25 (+1–2 per baby on iOS) | ~8 | 8–10 | A1, A3, A4, A5 (3), A7, H1–H3 (4), H5 (2), H6, H7 (+1 on SUBSCRIBED), H8 (2), H10, plus token refresh |
| J2 | Home open 10 min | ~85–95 (+10 iOS reminder) | ~0–2 | 0 | per min: H5 2 + H6 1 + A5 3 + A7 1; per 5 min: A1 + H8 2 |
| J3 | Home open 60 min | **~500–530** (+60 iOS) | ~2–6 | 0 | the same loops |
| J4 | Register a nap (start) | writer: 1 write + ~1 auth + ~8–10 refetches; each other open device: ~6–8 | ~2 per device | — | triggers D1 (Edge invocation), D2 (global sequential scan), D3 |
| J5 | End a nap | as J4 | ~2 per device | — | plus `settling_attempts` event |
| J6 | Edit a historical session | 1 write + 1 auth + ~7 refetches per device | ~2 | — | D2 fires; D1 does not |
| J7 | Navigate Home → Log → Insights → Settings → Home | ~30–40 | ~10 | ~12 joins/leaves | each page remounts its own fetch set; Insights adds a 2nd heartbeat |
| J8 | Open Insights | ~6 + 3/min while open (+ re-subscription every minute, F-12) | ~4 | 3 (+60/h churn) | |
| J9 | Switch baby | ~13–15 | ~4 | ~8 leave + ~8 join | Home remount (`key=currentBabyId`), BabyLoader refetch, household + entitlement |
| J10 | Update from another household member | per open device ~6–8 refetches | 1 | — | fan-out F-5 |
| J11 | Return from background | **~30–40** (iOS: +4 × babies Live Activity) | ~6 | rejoin on reconnect (+settling refresh) | F-4 |
| J12 | Two devices at once | 2 × J3 + cross fan-out on every write | — | 2 × 8–10 | linear duplication; no shared cache |
| J13 | Inactive account for 30 days (iOS, app closed) | 0 client | 0 | 0 | **but** with feeding reminders on, about 2 queries per scheduler tick (≈86k/month at 1-min cadence, F-14). A **browser tab left open** sends ≈ 4,300 requests/day (H5 + H6). |

### 6.2 Per active user per day (ESTIMATE)

Assumptions:
- 25 app opens per day
- 30 min of foreground Home
- one baby, 14 sleep events and 15 feed or diaper events per day, shared by 1.3 devices
- 5% of web users leave a tab open (H4)

| Metric | Current | After P0–P1 | Confidence |
|---|---|---|---|
| API requests / DAU / day | **~1,300–1,700** (range 900–2,500) | **~150–250** | Medium |
| DB statements / DAU / day | ≈ requests + trigger/RLS sub-work (each 35-day read ≈ 250 policy sub-queries) | ≈ requests | Low–Medium |
| Realtime channels per online device | 8–10 (11–13 bindings) | 1–2 | High |
| Edge invocations / DAU / day | ~11 (`sleep-notify`) + scheduler share | ~5–11 | Medium |
| Egress / DAU / day | ~4–20 MB (gzip unknown) | ~0.5–1.5 MB | Low |
| Storage growth / active baby | ~23 rows/day ≈ 12 KB/day ≈ **4–5 MB/year** incl. indexes | same | Medium |

### 6.3 Scalability model

**Assumptions (all ESTIMATE):**
- MAU = 35% of registered; DAU = 50% of MAU; peak concurrent = 8% of DAU.
- Peak RPS = 3 × daily average (traffic concentrates in Nordic mornings and evenings).
- Babies ≈ DAU / 1.3.
- Supabase list prices as of mid-2025, which **must be re-verified**: Pro $25 + compute (Micro $10 covered by credit, Small $15, Medium $60, Large $110, XL $210, 2XL $410, 4XL $960, 8XL $1,870, 12XL $2,800, 16XL $3,730); 100k MAU included then $0.00325; egress 250 GB included then $0.09/GB; Realtime 500 peak connections included then $10 per 1,000, 5M messages included then $2.50 per million; Edge 2M invocations included then $2 per million.
- CPU needed ≈ peak RPS × 1–2 ms (Postgres + PostgREST share the instance). This is an order-of-magnitude heuristic, **not a measurement**.
- Egress uses 8 MB/DAU/day now and 1 MB optimized.
- USD/NOK 10.8.

| Registered | MAU | DAU | Peak concurrent | Req/day now | Peak RPS now | Req/day opt. | Peak RPS opt. | Realtime sockets / bindings now | Storage growth/yr |
|---|---|---|---|---|---|---|---|---|---|
| 100 | 35 | 18 | 1–2 | 26k | 1 | 3.5k | 0.1 | 2 / 25 | ~0.06 GB |
| 1,000 | 350 | 175 | 14 | 263k | 9 | 35k | 1.2 | 14 / 170 | ~0.6 GB |
| 10,000 | 3,500 | 1,750 | 140 | 2.6M | 91 | 350k | 12 | 140 / 1.7k | ~6 GB |
| 100,000 | 35,000 | 17,500 | 1,400 | 26M | 910 | 3.5M | 120 | 1.4k / 17k | ~60 GB |
| 1,000,000 | 350,000 | 175,000 | 14,000 | 263M | 9,100 | 35M | 1,200 | 14k / 170k | ~0.6 TB |
| 7,000,000 | 2.45M | 1.23M | 98,000 | 1.84B | 64,000 | 245M | 8,500 | 98k / 1.2M | ~4 TB |

| Registered | Likely bottleneck (current) | Compute (current → optimized) | Est. Supabase USD/month, current | Est. optimized |
|---|---|---|---|---|
| 100 | burst credits on Nano/Micro (H2), Realtime polling (H1) | Micro → Micro | ~$25 | ~$25 |
| 1,000 | Realtime fan-out, polling | Small → Micro | ~$35–45 | ~$25–30 |
| 10,000 | 35-day heartbeats, `short_wakes`, F-7 trigger, reminder N+1 | Medium → Small | ~$90–120 | ~$35–45 |
| 100,000 | Realtime `postgres_changes` (17k bindings), egress (~4 TB) | XL → Medium/Large | ~$650–850 | ~$200–260 |
| 1,000,000 | Single-instance CPU (~9k RPS), Realtime infeasible, egress ~42 TB, MAU fees | 16XL + replicas (unsafe) → 2XL/4XL | **~$10k–14k** and architecturally unsafe | ~$2.0k–2.7k |
| 7,000,000 | not feasible on one instance | needs re-architecture (replicas, Broadcast, edge caching) → 12XL/16XL + read replica | **>$50k** | ~$18k–24k |

### 6.4 Free versus Plus economics

**Revenue assumptions:**
- 60% annual / 40% monthly plan mix, so blended gross is **NOK 24.05 per payer per month** (VAT included).
- Net after 25% Norwegian VAT and Apple's 15% (Small Business Program): **NOK 16.35/month**. Above about $1M annual proceeds Apple takes 30%: **NOK 13.47**.
- Excluded: corporate income tax, RevenueCat fees (free under $2.5k MTR, then 1%), Apple developer fee, Vercel, APNs.
- "Payers" = the given share of MAU. Plus is **per household**, so real paying households are fewer when two parents share.

| Registered | Net NOK/mo at 1% | 3% | 5% | 10% | Infra NOK/mo current | Infra NOK/mo optimized |
|---|---|---|---|---|---|---|
| 100 | 6 | 17 | 29 | 57 | ~270 | ~270 |
| 1,000 | 57 | 172 | 286 | 572 | ~380–490 | ~270–320 |
| 10,000 | 572 | 1,717 | 2,861 | 5,723 | ~970–1,300 | ~380–490 |
| 100,000 | 5,723 | 17,168 | 28,613 | 57,225 | ~7,000–9,200 | ~2,200–2,800 |
| 1,000,000 | 57,225 | 171,675 | 286,125 | 572,250 | ~108k–151k | ~22k–29k |
| 7,000,000 | 400,575 | 990,045* | 1,650,075* | 3,300,150* | >540k | ~194k–259k |

\* At the 30% Apple rate.

**Cost per active (MAU) user per month:** about $0.025–0.04 now versus about $0.006–0.008 optimized, at 100k–1M registered.

**Interpretation:**
- With the current client, a 1% conversion is **loss-making from about 100k registered users upwards**, and 3% is thin at 1M.
- After the P0–P1 fixes, **1% conversion covers Supabase costs at every scale above about 10k registered**.
- The free tier is not the problem. **Polling inefficiency is.**
- **Free users' cost:** today a free user generates essentially the same load as a Plus user. There is no fetch-level gating, and enforcement is off. After F-1 (fetch the 35-day window only for Plus features) and F-11, a free user's steady-state load falls to roughly Realtime plus foreground refreshes.

**Uncertainties:**
- Prices, compression, opens per day and conversion are assumptions.
- The CPU-per-request heuristic and Realtime cost are unmeasured.
- None of this is a production measurement.

---

## 7. Prioritized implementation roadmap

**P0: Immediate production stability (small, low-risk client and index changes; days)**
1. Visibility-gate the `useAnalyticsData` heartbeat and the `useQuestion` 60-s loop (F-1, F-2).
2. Stop the entitlement re-run on household polls by keying on stable candidate IDs, and remove the 60-s household poll (F-3).
3. Fix the `InterruptedHistory` dependencies (F-12). Cache pilot enrolment and Plus-gate the band evidence (F-11).
4. **Collect the section 4 evidence.** Verify `sleep`, `feed` and `household_members` indexes and add the missing ones with `CREATE INDEX CONCURRENTLY` after approval (F-8, F-9). Add `sleep_breaks(baby_id)` and `(previous_id)` indexes (F-7).
5. Confirm the cron cadences. If the feeding scheduler runs every minute, reduce it to every 5 min until F-14 lands.

**P1: Required before public launch**
1. Add one throttled `appActive` signal plus per-key in-flight dedup with a short TTL (F-4).
2. On Home, fetch the last feed only. Fetch the 35-day window only for Plus. Replace the heartbeat with Realtime plus foreground refresh or an incremental `updated_at` sync (F-1, F-17).
3. Replace `short_wakes` polling with a bounded function. Rewrite `invalidate_breaks` to check only neighbours (F-6, F-7).
4. Make the feeding-reminder job set-based and limited to due work (F-14). Skip `sleep-notify` dispatch when nobody listens (F-15).
5. Small fixes: no `getUser()` before writes, AuthGate re-check, BabyLoader refetch, consent RPC once per session (F-16).
6. Add lightweight client request counters in debug builds, and a pg_stat_statements snapshot routine for release checks.

**P2: Required before significant growth (≥10k MAU)**
1. Add a shared per-baby store and **one Realtime channel per baby per device** (F-5, F-10).
2. Move to Broadcast-from-database (private topics, RLS on `realtime.messages`) instead of `postgres_changes`.
3. Add column-selective reads and incremental sync cursors.
4. Put the real schema (tables and indexes) into migrations so CI can check index coverage.
5. Add rate limiting on write RPCs and Edge Functions (per user and per minute) for abusive or accidental traffic.

**P3: Long-term architecture**
1. Local-first sync: IndexedDB / SQLite cache with delta sync. Predictions already run locally.
2. Precomputed daily aggregates for Insights and admin reports.
3. A read replica for admin and analytics.
4. Event-driven reminder scheduling (`next_due_at`).

## 8. Before and after estimates

| Area | Before (per open device) | After | Reduction | Confidence |
|---|---|---|---|---|
| Steady-state Home | ~500 req/h | ~5–10 req/h | **~98%** | High |
| Foreground return | ~30–40 req | ~6–8 req | ~80% | High |
| Per sleep event (per device) | ~6–8 refetches | 1 incremental | ~85% | Medium–High |
| Realtime bindings | 11–13 | 1–3 | ~80% | High |
| `short_wakes` DB time (1–2-year-old baby) | full history per call, 60×/h | bounded window, on change only | >99% | High (synthetic) |
| Sleep write trigger at scale | O(all `sleep_breaks`) | O(one baby) | >99% at 100k+ users | High (synthetic) |
| Feeding scheduler | O(enabled users) × 2 per tick | O(due reminders) | >99% at scale | High (shape) |
| Requests / DAU / day overall | ~1,300–1,700 | ~150–250 | **~85–90%** | Medium |
| Egress / DAU / day | ~4–20 MB | ~0.5–1.5 MB | ~90% | Low–Medium |

## 9. Final recommendation

1. **Why is Supabase reaching maximum CPU utilization?**
   **Not yet proven**, because no production metrics were available. At today's scale, the most probable contributors are the Realtime `postgres_changes` machinery (continuous WAL polling, 8–10 channels per device and per-minute channel churn) and a small burstable instance whose CPU or disk budget runs out, amplified by polling that never stops in hidden tabs. Unindexed `sleep` and `feed` (unverified) would make every poll a full scan. The section 4 queries will settle this within minutes.
2. **Is the application generating an unreasonable number of API calls?**
   **Yes, confirmed in code.** About 500 requests per hour for a single open Home screen, about 30–40 per return to the app, and 6–8 refetches per device per sleep event. Roughly 85–90% of these are avoidable without changing the UX.
3. **Which operations consume the most resources?**
   - The 35-day sleep and feed heartbeat (by volume and egress).
   - `short_wakes` (full-history window, polled every minute and inside a trigger).
   - The per-write `invalidate_breaks` sequential scan (grows with all users).
   - Realtime fan-out.
   - The feeding-reminder N+1 scan.
4. **Are inactive or free users generating unnecessary workload?**
   **Yes.**
   - Inactive users with feeding reminders enabled are scanned on every scheduler tick.
   - Hidden browser tabs keep polling around the clock.
   - Free users fetch Plus-only data (the 35-day window, band evidence). Enforcement is off, so all users currently carry Plus load.
5. **Can Sleepy safely scale without upgrading Supabase immediately?**
   **Yes, if P0 and P1 ship.** They cut load by an order of magnitude, enough for about 10k registered users on Micro/Small and about 100k on Medium/Large. Without them, a compute upgrade only buys time, and cost grows faster than users because of Realtime and the global trigger scan.
6. **Which optimizations should be implemented first?**
   In order:
   1. Visibility-gate the two 60-s loops.
   2. Fix the household → entitlement re-run.
   3. Collect production evidence and verify or add indexes (including `sleep_breaks`).
   4. Add the coalesced `appActive` signal.
   5. Fetch the last feed only on Home and the 35-day window only for Plus.
   6. Bound `short_wakes` and the trigger.
   7. Make the reminder scheduler set-based.
7. **Is Sleepy financially sustainable with a large free user base?**
   **With the current client, not at low conversion.** At 1% conversion it runs at a loss from about 100k registered upwards. **After optimization, yes.** Supabase cost drops to about $0.006–0.008 per MAU per month, and even 1% conversion covers infrastructure at every modeled scale. Removing free features is not needed.
8. **Is the current infrastructure ready for public launch?**
   **Not yet.** Ship P0, confirm with production statistics, then ship P1. The security and isolation model is solid and should stay as it is. None of these recommendations weaken RLS, household isolation or authentication.

---

### Appendix A: Synthetic measurement method
- PGlite (Postgres 17, WASM, single-threaded), run in the session scratchpad, not in the repository.
- Tables follow the captured baseline columns. RLS uses the exact captured `can_access_baby` / `has_baby_role` definitions, plus `sleep_select_household`, the `short_wakes` view and the `invalidate_breaks` trigger copied from the migrations.
- Synthetic data: one sleep every 4 h plus a short-wake continuation after every fifth sleep. 100–400 background babies with 180 days each, and one measured baby with 30–730 days.
- Timings are medians of 5 runs, executed as the `authenticated` role with a synthetic JWT subject.
- Plans come from local `EXPLAIN (ANALYZE)` on synthetic data only.
- **Not production numbers.** Use them for scaling shape only.

### Appendix B: Not covered or unverifiable
- Deployed Edge Function source parity, and the cadence of `check-feeding-reminders` and `subscription-maintenance`.
- The real Realtime publication membership.
- Production index set and data volumes.
- Whether `diaper_changes` is published.
- Native iOS background behaviour on physical devices.
- RevenueCat-side traffic.
- `subscriptionRuntime` maintenance internals were reviewed only at entry-point level.
