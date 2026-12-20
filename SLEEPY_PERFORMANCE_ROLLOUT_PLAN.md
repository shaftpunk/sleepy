# Sleepy – Performance rollout plan

Date: 2026-12-20. Status: **plan only; nothing has been applied, deployed or submitted.** Each stage needs your explicit go.

This plan covers:
- the application changes, which ship with the web deploy and iOS build 57;
- the database proposals in `supabase/proposed/`.

Build 56 (in App Store review) is unaffected by every stage. See §3.

## Stage overview

| Stage | What | Who acts | Reversible | Gate to the next stage |
|---|---|---|---|---|
| 1 | Production diagnostics (read-only) | You | n/a | Results shared and reviewed |
| 2 | Migration review | You + reviewer | n/a | Each file approved |
| 3 | Compatibility confirmation | Review | n/a | Matrix in §3 confirmed |
| 4 | Database rollout (4a–4e) | You, one step at a time | Yes, per step | 24 h within the limits in §5 after each step |
| 5 | Production monitoring | You | n/a | Ongoing |
| 6 | Web deploy | You | Yes (Vercel rollback) | 48 h within the limits |
| 7 | iOS build 57 | You | Yes (previous build stays installable) | Real-device checklist passed |
| 8 | Android | n/a | n/a | No Android app exists |

## 1. Production database diagnostics

1. **Supabase dashboard → SQL Editor → New query.** Paste the whole of `SLEEPY_PRODUCTION_DIAGNOSTICS.sql` and press **Run**.
   - It is one read-only statement. It returns `section | item | details`.
   - Use **Download CSV** (or select all results and copy). Expect about 100–300 rows.
2. **CPU and load charts.** Dashboard → **Reports → Database**. The name may differ slightly by dashboard version; it's the page with *CPU usage* and *Memory usage*.
   - Set the range to the **last 7 days**, then screenshot or export: CPU usage, memory usage, disk IO, database connections.
   - Repeat for the **last 24 hours**, so the daily peak is visible.
3. **API and Realtime.** Dashboard → **Reports → API** (requests per hour, errors) and **Reports → Realtime** (if shown): screenshot, 7 days.
4. **Query performance.** Dashboard → **Advisors → Query Performance**, sorted by *total time*: screenshot of the top 10. It shows the same statements as section 04 of the script, useful for a cross-check.
5. **Edge Functions.** Dashboard → **Edge Functions → check-feeding-reminders → Invocations / Logs**: note runs per hour, the typical duration, and errors over 7 days. Don't share log lines.
6. Note the plan and compute size: **Settings → Compute and Disk**.

What it tells us:
- which proposed indexes already exist (section 01);
- how much time the break trigger and the `short_wakes` view cost today (04 and 06);
- whether `pg_cron` runs the reminder function, and whether runs overlap (10);
- which tables publish Realtime (12);
- the baseline for every limit in §5.

Nothing in it is a personal record. Share the CSV and screenshots only through approved channels.

## 2. Migration review

**Apply order** (each file is independent and has its own `.rollback.sql`):

| Step | File | Locks taken on app tables | Measured locally (Phase 2 report §3.3; local PG 17, 1.35 M sleeps, 270 k breaks) |
|---|---|---|---|
| 4a | `20261223090000_performance_indexes.sql` — **use the CONCURRENTLY variant** at the bottom of the file, one line at a time | CONCURRENTLY: none that block writes | 7 indexes: 0.01–2.6 s each, about 5 s in total. A sleep write during the build was not blocked. The in-transaction variant made a sleep write wait 2.9 s: do not use it in production |
| 4b | `20261223091000_incremental_break_invalidation.sql` | None. Replaces a function body; trigger, RLS and grants unchanged | 4 ms; sleep write not blocked |
| 4c | `20261223092000_recent_short_wakes.sql` | None. New function | 6 ms; not blocked |
| 4d | `20261223093000_due_feeding_reminders.sql`, then deploy `supabase/proposed/functions/check-feeding-reminders` | None on app tables. New private table and functions | 42 ms; not blocked |
| 4e (optional) | Schedule `select public.prune_invalid_breaks();` daily (pg_cron, as `service_role` or postgres) | Row locks on stale breaks only | 3.7–8.5 s per full scan at 270 k breaks (one statement that scans every break; the limit caps deletions, not the scan). It takes no table lock and only row-locks breaks it deletes. Schedule it off-peak (e.g. 03:30 UTC) |

Things to check in review:
- **Indexes:** the inventory (diagnostics section 01) decides which `create index concurrently` lines to run. Skip any index whose columns are already covered.
  - The transactional file is only for small tables. It now takes locks in the same order as app writes and uses `lock_timeout = '5s'`. Its first version deadlocked with a concurrent sleep insert in a local test.
- **Trigger:** compare `private.invalidate_breaks` in production (diagnostics section 11) with `supabase/migrations/20261213090000_sleep_breaks.sql`. The rollback restores the repo version, so they must match first.
- **Reminders:** the proposed function falls back to today's loop when the SQL is missing. Deploy the function only **after** the SQL.
- **Copying into the repo:** put the approved files into `supabase/migrations/` with their timestamps (after `20261222100000`). The `.rollback.sql` files stay out of `migrations/`.
- **Pre-existing, not part of this work:** the untracked `supabase/migrations/20261127120000_admin_traffic.sql` is older than the latest applied migration. Decide separately whether it is already applied, before any `db push`.

## 3. Backward compatibility (build 56 and older clients)

| Change | Build 56 and older | New web / build 57 against today's DB | New client against the new DB |
|---|---|---|---|
| Indexes | No visible change, faster | n/a | Faster |
| Break trigger rewrite | Same rows in `sleep_breaks` (differential tests); faster writes | n/a | Same |
| `recent_short_wakes` | Not used (old clients keep using the view) | Falls back to the view; at most one 404 probe per device per day | Uses the RPC |
| Reminder SQL + function | Unaffected (server-side) | Unaffected | Unaffected |
| `prune_invalid_breaks` | Unaffected (`service_role` only) | n/a | n/a |
| Client: Free result kept 15 min | n/a | Server unchanged | Same |
| Client: access probe (`baby_households` under RLS) | n/a | Existing read permission | Same |

- **No change touches RLS policies or app-role grants on existing objects.** The only new app grant is `execute` on `recent_short_wakes` (SECURITY INVOKER) to `authenticated`.
- Every database step can be applied before or after the client releases, in any order.

## 4. Database rollout

Apply 4a → 4e on separate days. For each step:

1. Before:
   - note the current CPU (Reports → Database) and the section 04/06 numbers;
   - avoid the evening peak (bedtime, roughly 18:00–22:00 local).
2. Apply:
   - **Indexes (4a):** run each `create index concurrently` line on its own in the SQL editor.
   - **Other files:** paste the whole file and run it.
3. Verify within 10 minutes:
   - **4a:** diagnostics section 01 shows the new indexes as valid.
   - **4b:** section 11 says *proposed*. Create and edit a test sleep on a test account. Confirm the interrupted-sleep question behaves as before.
   - **4c:** none.
   - **4d:** after the next scheduler run, the function log shows `success: true`, and a test reminder arrives exactly once.
4. Watch the limits in §5 for 24 h. Any breach → run that step's rollback (§5), then investigate.

## 5. Monitoring and rollback criteria

Baseline = the 7-day values captured in stage 1, at the same hour of day.

| Signal | Where | Roll back the last step if… |
|---|---|---|
| CPU utilization | Reports → Database | Above 80 % for 15 min, or the daily p95 more than 1.5× baseline after a step |
| Database errors | Reports → API (5xx), Postgres logs (error codes only) | 5xx rate above 1 % for 10 min, or any new `40P01` deadlock, `55P03` lock timeout on app requests, `42883` missing function, or `42501` spike on sleep writes |
| Query latency | Advisors → Query Performance, diagnostics section 04 | Mean time of any top-10 statement more than 2× baseline for 1 h. A sleep insert/update mean above 100 ms |
| Synchronization | Real-device checklist §2–3; support reports | Any confirmed lost, duplicated or not-propagated sleep or feed. Realtime channel errors above baseline |
| Reminders | Function logs (`due`, `notificationsSent`); `select count(*) from public.due_feeding_reminders(now() - interval '30 minutes')` run as `service_role` | Any confirmed duplicate notification. Due reminders still unsent after 30 min on 2 consecutive checks. Function errors on 2 consecutive runs |
| Auth / entitlement | Reports → Auth and API; RevenueCat dashboard | `resolve_household_entitlements` error rate above 1 %. Any report of Plus access without a valid subscription, or of lost access with one. Purchase/restore failures above baseline |

**How to roll back:**

| Step | Rollback |
|---|---|
| 4a | Run the matching `drop index concurrently if exists` lines, one at a time. Avoid `…performance_indexes.rollback.sql` at peak: in one transaction it blocked sleep writes for about 2 s locally. |
| 4b | Run `…incremental_break_invalidation.rollback.sql`. It restores today's function verbatim and drops `prune_invalid_breaks`. |
| 4c | Run `…recent_short_wakes.rollback.sql`. Clients fall back to the view automatically. |
| 4d | Redeploy the current `supabase/functions/check-feeding-reminders`, then run `…due_feeding_reminders.rollback.sql`. |
| Web | Vercel → Deployments → previous production deployment → Promote / Instant Rollback. |
| iOS | Stop the phased release or remove build 57 from sale. Build 56 remains. |

## 6. Web application deploy

1. **Before:**
   - approve and commit the application changes, then run `npm run build` and the full test suite on CI;
   - deploy a **preview** first and run the real-device checklist §1–4 with the web app as device B.
2. **Promote to production outside the evening peak.** Watch for 48 h:
   - API requests per hour; the expected direction is down, about −80 % to −90 % for active users;
   - the 5xx rate and Realtime errors.
3. **Rollback:** an instant rollback in Vercel. No database change depends on the web deploy.

## 7. iOS build 57

1. **Prerequisites:**
   - build 56 has completed App Store review (approved or rejected);
   - stages 6 and, preferably, 4b are done.
2. Build from the approved commit (`npm run build` → `npx cap sync ios` → Xcode archive). Distribute to TestFlight.
3. Run the whole real-device checklist (`SLEEPY_REAL_DEVICE_TEST_CHECKLIST.md`). Every row must pass.
4. Submit, with a **phased release** (7 days). Pause it if any §5 limit is breached.

## 8. Android

There is no Android project in the repository. Android compatibility is therefore not testable and not affected. The database changes are client-agnostic, and a future Android app built from this web code would behave like the web app.

## Summary of open decisions for you

1. Run stage 1 and share the CSV and screenshots.
2. Approve each of 4a–4e individually, including whether to schedule `prune_invalid_breaks` daily.
3. Approve committing the application changes. A web deploy and build 57 follow your separate go.
