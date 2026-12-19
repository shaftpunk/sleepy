# Sleepy release handover · 19 December 2026

Read this file first. It supersedes the status lines in the [launch report](launch-report.md), [Plus gate](plus-launch-gate.md) and [iPhone verification](iphone-release-verification.md). Those files remain the detailed procedures. **Public launch: NO-GO. Paid launch: NO-GO.**

## Build 54 release (final release candidate f2f6195)

Scope: guardian consent (consent-v1) with a one-time prompt for existing children, deletion deadline wording, automatic-renewal disclosure, iPhone only, ITSAppUsesNonExemptEncryption = NO. Isolated rehearsal of migration 20261222100000 and an account deletion drill passed (synthetic data, cleaned up).

### Rollout (19 December 2026, approved)

| Step | Result |
|---|---|
| Pre-checks | Latest backup 12:19 UTC COMPLETED (PITR off). Migration history identical to the isolated project. Dependencies present. Baseline: 8 households, 11 children, 13 memberships, 11 links, 2 attestations, 2 funding rows, gate off, 0 overrides, 0 sandbox approvals |
| 1. Migration 20261222100000 | Dry run showed only this file (identical to commit f2f6195); applied about 19:21 UTC |
| 2. Verification | guardian_consents RLS on, no policies, closed to anon/authenticated/service_role; build 53 five-argument and build 54 six-argument creation paths granted to authenticated only; new functions security definer with pinned search_path; may_consent_for not callable by clients; 0 consent rows, 11 children awaiting consent; all counts unchanged |
| 3. Web | main pushed 632016d..df764fa; Vercel production deployment 8692517442 success; bundle contains build 54 markers; legal pages unchanged |
| 4. iOS | Run 50529313437 success; build 54 uploaded, delivery 0c95502d-8a94-494e-87e0-b2c652b2df39; one server warning 90725 (iOS 27 SDK required from April 2027, not a blocker now) |
| 5. Apple | Build 54 VALID at 19:36 UTC, internal IN_BETA_TESTING. Signed IPA: UIDeviceFamily [1] for app and widget, ITSAppUsesNonExemptEncryption false, so no per-build compliance question |
| After | 19:37 UTC: counts unchanged, 0 consents yet, gate off, 0 overrides, 0 sandbox approvals, 0 open webhook events |

### Known outdated layout test mocks (not caused by build 54)

Three checks in tests/mobile-layout.cjs fail with identical errors when run against the source of 6d0bae4 (before build 54) and of f2f6195, so they predate this release. They are test-harness defects, not app defects; fixing them is outside the launch scope.

| Mode | Failure | Cause |
|---|---|---|
| --settings-only | Timeout waiting for the first /settings page | The predictionReminder.ts mock lacks the preservePendingReminder export added in 51a26c9 (6 Dec), so the module fails to load |
| --settings-only (with that export patched in a temporary copy) | Plus page text matches /sandbox/ | The purchase fixture now ends in the build 53 sandbox-verified message; the assertion predates sandbox messages (a5f98cd onwards) |
| --home-only | "state transition should preserve keyboard action focus" | Same failure with and without the build 54 Home prompt; harness timing around the sleep action |

Build 54 screens were checked in a temporary patched copy instead: onboarding consent, Plus renewal line and the Home consent request pass the overflow, tap-target and contrast checks at 320, 390 and 430 px, light and dark, Norwegian and English. --entitlements-only passes unchanged.

## Readiness assessment (19 December 2026, 18:05 UTC, read-only)

**Recommendation: internal TestFlight GO. Public launch NO-GO. Paid launch NO-GO.**

### Confirmed results
- **Physical, build 53, owner-confirmed on the iPhone on 19 Dec:**
  - A sandbox purchase in a household without approval showed "Testkjøpet er bekreftet. Sandbox-kjøp låser ikke opp Plus…".
  - After approval (17:49 UTC, 2 h) and a refresh, Free → Plus activated as sandbox test access with no second purchase.
  - Rollback at 17:52 UTC returned the household to unrestricted access.
  - Restore Purchases worked without a second charge.
  - Purchase reliability (ownership message and timeout or refresh) behaved as described.
  - Login lands on Home. Core Free tracking, editing, history and timers work in Norwegian and English. Live Activity and lock-screen notifications work.
  - Build 53 export compliance is answered, and the build is in the internal group.
- **Database evidence for the test household** (opaque id `3052a949-…`):
  - One active sandbox `sleepy_plus_monthly` purchase, verified by `revenuecat-v2+apple-server`. The purchaser is the household owner, and the purchase is bound through a consumed intent.
  - The November sandbox purchase is `revoked/expired`, which is production evidence of expiry handling.
  - The 17:43 sandbox TRANSFER was processed on its first attempt under the new code.
  - Audit trail: `sandbox_test_enabled` 17:49, then `sandbox_test_disabled` 17:52.
- **Switches at 18:01 UTC:** gate false; 0 overrides; 0 approvals; 0 enforced households; 0 grants; 0 production funding.
- **TRANSFER and maintenance follow-up.**
  - The 16:00 and 18:00 cron calls also hit the 1 s pg_net client timeout, yet both still did their work (the function keeps running after the client disconnects). So the timeout alone does not explain 17:00. The 17:00 call was the first invocation after the redeploy, so an interrupted cold start remains the most likely cause, though still unconfirmed.
  - At **18:00:04** the 14:37 event was marked **processed**. Both users reconciled without an ownership conflict, consistent with the account state after the new 17:43 purchase. It was correctly not marked as a conflict, and the inbox now has 0 open events.
  - That run only refreshed the verification timestamps on the two sandbox rows (status, expiry and household unchanged). The chains are unchanged.
- **Not yet verified:**
  - Sandbox renewal on a device: the current period runs to 21:48 UTC, and no RENEWAL event has been seen yet.
  - Yearly product, cancellation to paid end, billing retry, refund and revocation on a device.
  - Household switching and offline expiry on a device.
  - The rest of the physical checklist, and a backup restore.

### Launch blockers (public)
1. **Privacy/GDPR sign-off:** the legal bases, DPIA, retention schedule, processor records and bilingual notices are proposals only ([privacy-launch-decisions.md](privacy-launch-decisions.md)).
2. **App Store:** the App Privacy labels, approved legal URLs, review account and final metadata are not done ([store-submission.md](store-submission.md)), and the final build has not been verified against them.
3. **Recovery evidence:** no restore drill has been done. PITR is off, there are 9 daily backups, and the newest is 12:19 UTC.
4. **Physical acceptance:** account deletion, owner succession, Apple revocation, invitations and role changes, sound monitoring, minimum-version hold and the remaining checklist rows are open.
5. **Global gate incident:** `plus_gate` was found enabled at 15:53 UTC with no recorded author. Establish who can change it, and record the change control.

### Additional blockers (paid)
6. Device renewal, expiry, cancellation, billing retry, refund and revocation; the yearly product; NOK 29 and 249 price check.
7. Separate approval for enforcement activation and its rollback rehearsal on the final build ([plus-launch-gate.md](plus-launch-gate.md)).

### Optional improvements (not blockers)
- Raise the maintenance cron `timeout_milliseconds` (1000 ms) and alert on inbox rows that stay `failed` for more than 2 hours.
- Enable PITR. Update the Supabase CLI (2.116 → 3.4).
- Prepare for the iOS 27 SDK requirement from April 2027.
- Add a dashboard query for sandbox approvals that are nearing expiry.

### Readiness (estimate)
| Category | % | Basis |
|---|---|---|
| Core Free app (functional) | 85 | 558 automated tests, layout matrix, owner-confirmed core flows on device |
| Subscription backend and purchase flow | 80 | Sandbox purchase, activation, restore, rollback and conflict handling proven; renewal and refund paths only in automated tests |
| Physical device acceptance | 40 | 3 of 17 checklist rows fully and 2 partly owner-confirmed |
| Security | 80 | RLS and admin-only controls verified, functions refuse unauthenticated calls, ownership checks unchanged; the gate change-control gap is open |
| Privacy and GDPR | 40 | Technical controls exist; legal decisions, DPIA and notices are unsigned |
| App Store submission | 45 | Signed builds valid and compliance answered; labels, metadata and review account open |
| Backup and recovery | 50 | Daily backups complete; no restore drill, no PITR |
| Operations and monitoring | 65 | Webhook inbox self-heals; there is no alerting |
| **Overall public readiness** | **60** | NO-GO until blockers 1–5 close |

## Build 53 release (19 December 2026, from 15:53 UTC)

Approved commits: 839dcf9 (implementation) and 632016d (evidence and docs). origin/main = **632016d**. This approval covers technical deployment and internal TestFlight only.

- **Pre-checks.**
  - The newest backup was COMPLETED at 12:19 UTC on 19 Dec (9 daily backups, PITR off; no restore test). The linked project ref is zebrmlignzctngbxijql.
  - The clean `git archive 632016d` export has 26 migrations and no admin traffic migration. `migration list` showed exactly 20261221100000 pending, and the dry run listed only that file.
  - The build 52 entitlement parser (87a286d) accepts the new response with `sandbox_test` for both tiers.
- **Incident before deployment.** At 15:53 UTC `private.plus_gate.enabled` was **true**, meaning global enforcement covered all 8 households. It was false at 13:51 UTC after the build 52 release. This release did not make that change, and the table has no record of who did or when.
  - With the owner's decision, it was reset at 16:03:53 UTC (`update private.plus_gate set enabled=false where singleton`). Afterwards 0 households were enforced, and funding was unchanged (digest identical before and after).
  - **Owner action:** find out who or what enabled it.
- **Database.** 20261221100000 applied; the ledger shows **26 applied, 0 pending, 0 remote-only**. Verified afterwards:
  - The gate is false, with 0 overrides, 0 enforced households and **0 sandbox approvals**.
  - 0 grants; 2 funding rows, 0 production, with the digest unchanged. 8 households and 13 members, unchanged by the release. Compatibility is min_ios 0, min_web 0.
  - The allowlist has RLS on, and anon, authenticated and service_role have no privileges on it. Authenticated cannot execute `sandbox_test_until` or `revenuecat_conflict_event`; service_role can execute the conflict function. The audit trigger is present.
  - Audit writes were proven in the isolated rehearsal. **No approval was written in production, not even in a rolled-back transaction.**
- **Edge Functions** (deployed from the 632016d export with `--no-verify-jwt`, as before):
  - revenuecat-webhook v9→v10, subscription-reconcile v11→v12, subscription-maintenance v9→v10. All are ACTIVE with verify_jwt false, as before; each handler verifies its own credential.
  - Probes: without a token or with an invalid bearer, all three returned **401**. The reconcile CORS preflight returned 200.
  - Ownership protection is unchanged (`revenuecat.ts` is identical, and the SQL ownership check is identical). The build 52 client's calls are unchanged: the response only gains the `subscriptionState` it already parses.
- **TRANSFER events.** The 12:49 UTC sandbox TRANSFER was already marked processed at 15:00 UTC by the old code on its 6th attempt. The 14:37 UTC event (6 attempts, `failed`) is still **failed and retryable**. It is not terminal, no conflict audit row exists, and funding is unchanged (same digest), so it is in a safe state.
  - **Open verification item.** The 17:00 UTC cron run (job succeeded; pg_net reported a 1 s client timeout, as it does on many hourly calls) made **no attempt**: attempts stayed 6 and last_attempt_at stayed 16:00. The old code at 16:00 did make an attempt.
  - `revenuecat_maintenance_work` returns the event (1 event, 0 users), so the database side is correct. The functions boot: their own handlers returned the 401s.
  - The likely cause is the first, cold invocation of the new deployment being cut off by the 1 s client timeout. This is **not confirmed**, because function logs and the maintenance secret were not used.
  - **Owner action:** after 18:00 UTC, run `select status, attempts, last_attempt_at from private.revenuecat_webhook_inbox where status in ('failed','conflict');`. Expect `conflict` (with one `webhook_ownership_conflict` audit row per conflicting user) or attempts 7 with `failed`. If attempts is still 6, check the subscription-maintenance logs in the Supabase dashboard.
- **Web:** main pushed 87a286d..632016d. Vercel Production deployment 8689888840 succeeded: https://sleepy-3vecun32v-everntyrskogen.vercel.app. The alias https://sleepy-vert-ten.vercel.app returns 200. The bundle contains the build 53 strings and the production project ref, and does not contain the test project.
- **iOS:** [run 50508865036](https://github.com/shaftpunk/sleepy/actions/runs/50508865036) on main 632016d.
  - Archive and IPA **build 53**, bundle no.strandeconsulting.sleepy plus .widgets, team D4C5KHQKM4.
  - The production backend was verified in the signed IPA. Native tests passed (LiveActivityCore 13/13 plus the policy suites).
  - Upload delivery 6906c906-c50d-42b9-9377-1ab78e7a447e. Apple processing **VALID**. Internal and external state **MISSING_EXPORT_COMPLIANCE**.
- **Not done (as instructed):** no sandbox approval or household override was created. Global enforcement is off. Mandatory updates, retention purges and the research pilot are untouched. There was no public review submission, and no verified purchase record was modified.

## Build 52 state (superseded; 19 December 2026, about 14:10 UTC)

- Workspace C:\Users\larsm\sleepy, branch main. origin/main = **87a286d** (released; code candidate b0ac567 plus a docs commit). Untracked admin traffic, design kits, experiments, the bundle, the stray `on` file and supabase/.temp drift are unrelated. Never stage them.
- **Production database** (zebrmlignzctngbxijql). The newest backup before the change was COMPLETED at 12:19 UTC on 19 Dec (9 daily backups, PITR off). **No restore test has been performed.**
  - The migration ran from a clean `git archive 87a286d` export, which does not contain the admin traffic migration. `migration list` showed exactly 20261220100000 pending, and the dry run listed only that file.
  - Applied 13:50:55–13:50:59 UTC. The ledger now shows **25 applied, 0 pending, 0 remote-only**.
  - Verified read-only: an authenticated member's `resolve_household_entitlements` returns the new `enforced: false` with all 10 expected keys. The override table has RLS on and service_role cannot read it.
  - The 625f72c/build 51 parser accepts the new response.
  - No Edge Function redeploy was needed.
- **Web:** main pushed 625f72c..87a286d. Vercel Production deployment 8688139345 succeeded: https://sleepy-dmka02z49-everntyrskogen.vercel.app, alias https://sleepy-vert-ten.vercel.app. `/`, `/log`, `/settings`, `/settings/account`, `/privacy`, `/terms` and `/support` return 200. The live bundle contains the production reference, no test reference, and the new policy and offline Plus code. Supabase auth and REST answer (401 without an API key, as expected).
- **iOS:** [run 50495403778](https://github.com/shaftpunk/sleepy/actions/runs/50495403778) on main 87a286d signed Sleepy 1.0 **build 52**.
  - Verified: bundle no.strandeconsulting.sleepy plus .widgets, team D4C5KHQKM4, the production backend in the signed IPA, and LiveActivityCore tests 13/13.
  - Upload succeeded (delivery 83cc769a-0a32-4e87-a56f-d76118887e8e). Apple processing **VALID**. Internal and external state **MISSING_EXPORT_COMPLIANCE** (owner action 1).
  - altool warned that from April 2027 builds need the iOS 27 SDK. This build is not affected.
  - Sign-only rehearsal: run 50494075544 on rc/b0ac567.
- **Controls still off (verified after the migration):**
  - plus_gate is false, with 0 rows in plus_enforcement_overrides and 0 households for which `plus_enforced` is true.
  - 0 household_access_grants, and the 2 entitlement_funding_sources are unchanged.
  - Households and memberships are unchanged (7 and 12).
  - `sleepy_compatibility()` returns min_ios 0, min_web 0, app_id null.
  - The only cron jobs are the pre-existing check-feeding-reminders and sleepy-subscription-maintenance. No retention schedule exists.
  - The research pilot is untouched. No customer or purchase record was read individually or modified.
- **Regression on b0ac567:** 542/542 passed, 0 skipped. TypeScript, ESLint, web and native builds passed. The Live Activity and native push migration suites passed. The browser entitlement lifecycle passed in both modes. The mobile layout matrix passed 2,214 checks.
- **Not verified:** physical iPhone acceptance (all boxes in [iphone-release-verification.md](iphone-release-verification.md) are pending), backup restoration, and authenticated sessions on device.

## Remote Plus enforcement (deployed 19 Dec, inactive)

This supersedes the client-constant activation step 3 in [plus-launch-gate.md](plus-launch-gate.md). The hardcoded `ENTITLEMENT_ENFORCEMENT_ENABLED` is removed. Enforcement is now server-resolved per household.

- **Database:** migration `20261220100000_household_plus_enforcement.sql` adds `private.plus_enforcement_overrides` (household_id primary key, reason, created_at, optional expires_at). There is no client or service_role access and RLS is on. `private.plus_enforced(h)` = global gate on (or gate row missing), **or** an unexpired override row for h. An override can only add enforcement and never bypasses the global gate. `private.plus_available(h)` uses it, which covers invitations, redemption, sound timeline reads, `supported_plus_scopes` (family-message and sound-monitor-status) and native monitoring leases. No Edge Function redeploy is needed. `resolve_household_entitlements` adds `enforced`, and recheck happens at least every 5 minutes and at override expiry. The commercial registry is unchanged.
- **Client:** `enforced` from the resolver drives `canUse`. The last verified decision is cached per user and household (`sleepy.plusPolicy.v1`) and cleared on sign-out. No verified policy (fresh install offline, sign-out, failed first request) means **enforced**, so a failure never unlocks. Household switching uses only that household's policy. Foreground, resume and grant boundaries refresh. Purchase reconciliation parses tier only and never sets policy. Rights, deletion and raw JSON export stay Free.
- **Compatibility:** build 51 and web 625f72c ignore the new field. With an override they keep their unrestricted UI, but the server restrictions apply. **Deploy order is mandatory: migration first, then web and iOS.** The new client treats a resolver without `enforced` as unknown, which means enforced.
- **Evidence:** 540/540 tests passed, 0 skipped, including the new DB scenario (global off/on, scoped override, admin grant, revoke, expiry, sandbox ignored, isolation, independent rollback, missing gate fails closed) and client policy and cache tests. ESLint, web and native builds passed. Browser entitlement lifecycle passed in both modes, including household-scoped enforce, failed refresh and release. Rehearsed on sleepy-v2-test (ledger 25/25).
- **Limits:** a cached *enforced* decision applies offline indefinitely. A cached *unenforced* decision is trusted for at most 7 days, then counts as unknown (enforced). Offline Plus is described under "Offline Plus" below. A modified client can still compute locally from authorized raw records. All server-protected operations are enforced independently.

### Dashboard instructions (SQL Editor, production, after the migration and the new build are live)

Use a **dedicated test household** with no real purchase. A household with its own active verified funding stays Plus. Replace `<HID>` with its id. The app picks up changes within 5 minutes, or immediately when brought to the foreground.

```sql
-- 0. Record the original state (keep the output)
select * from private.plus_enforcement_overrides where household_id='<HID>';
select id,source,status,valid_from,valid_until from private.household_access_grants where household_id='<HID>';
select enabled from private.plus_gate;                       -- must be false

-- 1. Enforce for this household only (Free restrictions), auto-expiring
insert into private.plus_enforcement_overrides(household_id,reason,expires_at)
values ('<HID>','iPhone acceptance test',now()+interval '1 day') returning *;

-- 2a. Temporary Plus (admin test grant, never a RevenueCat record)
insert into private.household_access_grants(household_id,source,environment,status,valid_from,valid_until,issued_by,provenance)
values ('<HID>','admin','production','active',now(),now()+interval '2 hours','owner','{"reason":"acceptance test"}')
returning id;
-- 2b. Back to Free: revoke that grant (keep the row for audit)
update private.household_access_grants set status='revoked' where id='<GRANT_ID>' returning status;

-- 3. Restore the original state
delete from private.plus_enforcement_overrides where household_id='<HID>' returning household_id;
update private.household_access_grants set status='revoked'
 where household_id='<HID>' and source='admin' and status='active' and provenance->>'reason'='acceptance test' returning id;

-- 4. Global enforcement: ONLY after explicit paid-activation approval
begin; update private.plus_gate set enabled=true where singleton and not enabled returning enabled; commit;
-- Global rollback (independent of household overrides)
update private.plus_gate set enabled=false where singleton returning enabled;
```

Never edit `private.entitlement_funding_sources`. Sandbox rows never grant production Plus.

### Deployment of this change (completed 19 Dec, see Current state)

Production ledger verified read-only on 19 Dec: 24 applied, 0 remote-only. From the primary folder `migration list` also shows the untracked `20261127120000_admin_traffic`. **That migration must not be deployed**, which is why the release is run from a clean export.

1. Export the release commit (`git archive <sha>`) and link it to zebrmlignzctngbxijql. `migration list` must show exactly **20261220100000** pending.
2. `db push --dry-run` must list only that file. Then run `db push`. Verify with a resolver call that returns `enforced: false` and with the plus_gate row still false. No Edge Function redeploy is needed.
3. Push main (Vercel production). Verify the routes and that the bundle has the production reference.
4. Run ios-release on main with upload enabled to produce **build 52**. Answer export compliance, then add it to the internal group.

The order is mandatory. A new client that talks to a database without `enforced` treats the policy as enforced, which would show Free restrictions to everyone. Build 51 and web 625f72c are unaffected by the migration.

## Build 52 release fixes (deployed 19 Dec)

These are committed locally on top of the remote enforcement commit. Ship them together as one release.

- **Live Activity after an app upgrade.** The ledger `SleepyLiveActivity.attempted.v1` permanently suppressed a sleep's card once one was attempted. iOS can end a card when the app updates, so after an upgrade an ongoing sleep had no card. Now, on the first reconcile or start of a new build (CFBundleVersion stored in `SleepyLiveActivity.build.v1`), an attempt that is less than 8 hours old and has no ongoing card is cleared. That allows exactly one fresh card. Live cards, dismissed cards within the same build, and attempts older than the 8-hour lifetime keep their suppression. The pure rule is `SleepActivityPolicy.ledgerAfterUpgrade`, covered by PolicyTests, which run with `swift test` on macOS CI only.
- **Date of birth overflow on iOS.** A native date input keeps an intrinsic width in iOS WebKit unless `appearance` is reset. Only the Settings page had that fix. A global rule in src/mobile.css now sets `appearance: none; box-sizing: border-box; min-width: 0; max-width: 100%` on every date input, and `width: 100%` inside form fields. That covers onboarding, Add child and the birth-date row. The layout harness now fails any date input that lacks the reset or leaves its card.
- **Home after login.** The router mounted at the URL where the user signed out, often /settings/account. AuthGate now replaces the URL with `/` after an interactive sign-in or completed onboarding. A cold start with a restored session keeps its URL, so push notification deep links still work. A browser check covers both cases, and it fails on the previous AuthGate.
- **No paywall flash.** The new `useFeatureLocked()` hides Plus links and upgrade prompts while the first entitlement resolution is loading. Access stays denied while loading, so premium content does not render either. A failed request ends loading and shows the Free state. This applies to PlanPreview, family invitations, sound monitoring, sound timeline, smart reminders and longer history. The Plus settings page already required a verified Free tier before offering a purchase.
- **Offline cache bound.** The policy cache stores `{enforced, at}`. An unenforced entry expires after 7 days, and an entry from an older format or a future timestamp is ignored (enforced).
- **Offline Plus (owner decision, 19 Dec).** When the resolver can't be reached, previously verified Plus keeps the **local** premium features available: advanced analysis, full history, smart insights, smart Live Activity and export. It lasts until the earlier of **24 hours after the last successful verification** and the server's `valid_until`. Apple grace is already part of `valid_until` and is unchanged. Server features (family sharing, sound monitoring, sound timeline) still need a live verification, and the server refuses them regardless.
  - The entry is `sleepy.plusOffline.v1`, keyed by user and household. It is written only from a verified resolver row with tier plus. The resolver never counts sandbox sources, and purchase reconciliation never writes the entry.
  - A confirmed Free result, or an access denial (42501, no longer a member), removes it at once. Sign-out clears it together with the policy cache.
  - A clock set backwards, a malformed entry or a different user or household never grants Plus. Offline Plus does not report a verified tier, so purchase and upgrade screens still wait for the server.
  - A live resolution still rechecks every 5 minutes and always takes precedence.
- **Sign-only build of b0ac567 (19 Dec):** temporary branch rc/b0ac567, [run 50494075544](https://github.com/shaftpunk/sleepy/actions/runs/50494075544), upload disabled. Swift compiled, the archive and export succeeded and the IPA is numbered 52. All LiveActivityCore tests passed (13, including the upgrade test). The upload steps were skipped. Vercel ignores rc/**. Nothing was uploaded and main was not pushed. Delete the branch after the release. 542/542 tests and the 2,214-check layout matrix passed on this commit.
- **Commercial allocation verified.** Tests show a Free account can join a funded household, including one under a household override with an admin grant. They also show existing membership, tracking and rights survive a lapse to Free. The members list, Join household, Add child, tracking, raw history, JSON export and deletion are not gated on the client either. Only creating invitations and family alerts require Plus.
- **Evidence (before offline Plus):** 541/541 tests passed, 0 skipped. TypeScript, ESLint, web and native builds passed. The Live Activity and native push migration suites passed. The browser entitlement lifecycle passed in both modes, including loading without a flash and login navigation. The full mobile layout matrix passed: 3 skins × 738 = 2,214 checks.

## Build 53: purchase reliability and sandbox acceptance testing (local, not deployed)

### Investigation of the 19 Dec TestFlight purchase (build 52)
The Apple sandbox purchase completed and RevenueCat delivered it at 14:37 UTC as a sandbox **TRANSFER**. The sandbox Apple ID still held an active subscription originally bought by a different Sleepy account. The server correctly refused it (`subscription_ownership_conflict`, `revenuecat.ts`), so the intent stayed pending and no funding was written. Build 52 turned that typed answer into "Aktiverer Sleepy Plus…" with no retry and no timeout. The webhook kept retrying the conflict every hour. No purchase record was modified.

### Changes
- **Typed final answers.** After a completed Apple purchase or restore, `ownership` and `authentication` from the server are shown as such ("belongs to another Sleepy account", sign in again). Network errors, timeouts, stale revisions (409 → `context`), provider errors and unknown errors stay **pending and retryable**. They are never shown as a conflict.
- **Bounded activation checks.** Retries run after 2, 5, 15, 30 and 60 s (about 112 s) with the same private purchase proof and no new Apple sheet. Each check either ends the wait (verified, sandbox verified, ownership or sign-in problem, household choice needed) or, once exhausted, shows "Kjøpet kan være fullført. Oppdater eller gjenopprett…". The Plus page now always offers **Refresh subscription status** and **Restore purchases**. The purchase buttons stay hidden while a completed charge may be unconfirmed, to avoid a second charge.
- **Accurate sandbox messages.** A verified sandbox purchase with no access says that sandbox purchases do not unlock Plus for this family. Sandbox access in an approved test household says it is test access and not a paid subscription. The Plus status reads "Sleepy Plus test access (sandbox) — not a paid subscription".
- **Terminal webhook conflicts.** A conflict is terminal only when it is *confirmed*: RevenueCat's verified data shows another original purchaser, or our own verified chain or funding records belong to another purchaser. It is recorded as inbox status `conflict` with one `webhook_ownership_conflict` audit row per conflicting user. Duplicate deliveries are acknowledged without reprocessing, and maintenance no longer retries it. If any user in the event fails for a temporary reason, the whole event stays `failed` and retryable. The two failed TRANSFER events from 19 Dec will be classified on the next maintenance run after deployment.
- **Sandbox acceptance testing** (`20261221100000_sandbox_test_households.sql`). Admin-only `private.sandbox_test_households` (household, reason, approval_reference, mandatory `expires_at` ≤ 30 days). RLS is on, and anon, authenticated and service_role have no access. Every insert, update and delete is audited (`sandbox_test_enabled` / `sandbox_test_disabled`). An approval is refused unless the household has an active enforcement override.
  - Verified sandbox funding counts as Plus in `resolve_household_entitlements` and `private.plus_available` (server features) only while the approval and the override are both unexpired. It must be active, `provenance.verification = revenuecat-v2+apple-server`, bound through a purchase intent to that household, with the purchaser a member.
  - Access ends at the earliest of the approval expiry, the override expiry and the verified subscription end. `valid_until` and `recheck_at` carry that bound, so offline Plus cannot outlast it.
  - Sandbox rows stay `environment = 'sandbox'` and are never rewritten. Ownership checks and household binding are unchanged. The resolver returns `sandbox_test: true` when Plus exists only through sandbox evidence.
  - Production purchases and grants are unaffected, and production access is never labelled sandbox.
  - Sleepy has no revenue reporting. RevenueCat keeps sandbox transactions out of its production revenue charts.

### Evidence (local)
- 558/558 tests passed, 0 skipped. TypeScript, ESLint, web and native builds passed. The Live Activity and native push migration suites passed. The browser entitlement lifecycle passed in both modes, and the mobile layout matrix passed 2,214 checks.
- New database scenarios (`tests/sandbox-testing-db.test.cjs`): off by default; refused without enforcement, reason, reference or expiry, or beyond 30 days; no client or service_role access; approved household gets Plus bounded by the approval; members share it; non-members are refused; evidence stays sandbox; ordinary households and production purchases are unaffected; mixed production plus sandbox is never labelled sandbox; renewal is capped; restore keeps access; subscription expiry and revocation end it; approval expiry and removal end it; override removal or expiry ends it; another member's chain is refused as an ownership conflict; webhook conflict is terminal, audited and deduplicated; failures stay retryable.
- Edge handler tests: confirmed conflict is terminal; timeouts and mixed failures stay retryable; maintenance classifies the same way.
- Client tests: typed answers after purchase and restore; network then success (one Apple purchase); timeout after about 112 s; ownership during retries; Apple approval pending, household choice and disposal stop the checks; refresh after timeout; sandbox messages; offline cache bounded by the approval.

- **Isolated rehearsal (sleepy-v2-test):** clean export of 839dcf9. The dry run listed only 20261221100000. Applied; ledger 26/26. On real Postgres, in a transaction that was rolled back:
  - The documented enable/disable SQL worked. Approval was refused without an override and beyond 30 days. One enable and one disable audit row were written, and the access window became null after removal.
  - The inbox accepts `conflict`. Neither service_role nor authenticated can read the allowlist, and RLS is on. Only service_role can execute `revenuecat_conflict_event`.
  - No rows persisted.

### Deployment order (completed 19 Dec, see Build 53 release)
1. Migration `20261221100000` from a clean export (dry run shows only it). It must come first, because the new Edge code calls `revenuecat_conflict_event`.
2. Edge Functions `revenuecat-webhook`, `subscription-reconcile` and `subscription-maintenance` (they share `_shared`). Use the existing verify_jwt settings.
3. Push main (web), then ios-release with upload (build 53).

Build 52 and the current web ignore `sandbox_test`. In an approved test household they would show "Sleepy Plus er aktivt", so test with build 53.

### Physical purchase testing: Supabase SQL Editor (production), step by step
Every household reference is **`public.households.id`**. Both `private.plus_enforcement_overrides.household_id` and `private.sandbox_test_households.household_id` have a foreign key to it. Earlier manual attempts failed because a user id or baby id was used instead.

Use a dedicated test account whose household has no real family data and no purchases. Before testing, create a **new sandbox Apple tester**: App Store Connect → Users and Access → Sandbox → Test Accounts. Sign into it on the iPhone (Settings → App Store → Sandbox Account). The old tester still owns a subscription bought by another Sleepy account and will produce the ownership conflict.

Replace `<TEST_EMAIL>` and `<HOUSEHOLD_ID>`. Run each block on its own (the SQL Editor shows the last result).

**Step 1: find the household id from the test user's email (read-only).**
```sql
select h.id as household_id, h.name, m.role, h.created_at,
       (select count(*) from public.household_members x where x.household_id = h.id) as members,
       exists (select 1 from private.entitlement_funding_sources f where f.funded_household_id = h.id and f.environment = 'production') as has_production_purchase
from auth.users u
join public.household_members m on m.user_id = u.id
join public.households h on h.id = m.household_id
where lower(u.email) = lower('<TEST_EMAIL>');
```
Choose the row for the test household (`has_production_purchase` must be false). If no row is returned, the email has no household yet: finish onboarding in the app first.

**Step 2: enable household enforcement and sandbox approval (one block, 2 days; refuses wrong ids, non-members and households with production purchases or grants).**
```sql
-- Enable sandbox purchase testing for ONE dedicated test household (2 days).
do $$
declare
  v_email text := '<TEST_EMAIL>';          -- the test user's Sleepy sign-in email
  v_household uuid := '<HOUSEHOLD_ID>';    -- household_id from step 1 (public.households.id)
  v_reference text := 'release-53-acceptance';
  v_until timestamptz := now() + interval '2 days';
begin
  if not exists (select 1 from public.households where id = v_household) then
    raise exception 'Household % does not exist in public.households (do not use a baby or user id)', v_household;
  end if;
  if not exists (select 1 from public.household_members m join auth.users u on u.id = m.user_id
                 where m.household_id = v_household and lower(u.email) = lower(v_email)) then
    raise exception 'The test user is not a member of household %', v_household;
  end if;
  if exists (select 1 from private.entitlement_funding_sources where funded_household_id = v_household and environment = 'production')
     or exists (select 1 from private.household_access_grants where household_id = v_household) then
    raise exception 'Household % has production purchases or grants; use a dedicated test household', v_household;
  end if;
  insert into private.plus_enforcement_overrides(household_id, reason, expires_at)
  values (v_household, 'Build 53 sandbox purchase acceptance', v_until)
  on conflict (household_id) do update set reason = excluded.reason, expires_at = excluded.expires_at;
  insert into private.sandbox_test_households(household_id, reason, approval_reference, expires_at)
  values (v_household, 'TestFlight sandbox Free-to-Plus acceptance', v_reference, v_until)
  on conflict (household_id) do update set reason = excluded.reason, approval_reference = excluded.approval_reference, expires_at = excluded.expires_at;
  raise notice 'Sandbox testing enabled for % until %', v_household, v_until;
end $$;
```

**Step 3: verify both settings (read-only).**
```sql
select s.household_id, s.reason, s.approval_reference, s.expires_at as approval_expires,
       o.expires_at as enforcement_expires, private.plus_enforced(s.household_id) as enforced,
       private.sandbox_test_until(s.household_id) as sandbox_access_window_until
from private.sandbox_test_households s
left join private.plus_enforcement_overrides o using (household_id)
where s.household_id = '<HOUSEHOLD_ID>';
```
Expect `enforced = true` and a non-null window. In the app, pull to refresh or reopen: the household is now **Free** (enforced) until a purchase is verified.

**Step 4: after the TestFlight purchase, check the sandbox evidence and the entitlement (read-only).**
```sql
select environment, status, subscription_status, auto_renewal_status, product_id,
       verified_access_until, provenance->>'verification' as verification, updated_at
from private.entitlement_funding_sources
where funded_household_id = '<HOUSEHOLD_ID>'
order by updated_at desc;
```
Expect `environment = sandbox`, `status = active` and `verification = revenuecat-v2+apple-server`. If it is empty, check the intent with `select status, created_at, consumed_at from private.revenuecat_purchase_intents where household_id = '<HOUSEHOLD_ID>' order by created_at desc limit 5;` A `pending` intent plus a `conflict` inbox event means the Apple tester belongs to another account.
```sql
-- What the test user's app receives for the household (read-only).
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from auth.users where lower(email) = lower('<TEST_EMAIL>')), 'role', 'authenticated')::text, false);
select r->>'tier' as tier, r->>'sandbox_test' as sandbox_test, r->>'enforced' as enforced,
       r->>'valid_until' as valid_until, r->>'recheck_at' as recheck_at,
       private.plus_available('<HOUSEHOLD_ID>') as server_plus_features
from (select public.resolve_household_entitlements('<HOUSEHOLD_ID>') as r) x;
```
Expect `tier = plus`, `sandbox_test = true`, `enforced = true` and `server_plus_features = true`, with `valid_until` no later than the approval expiry.

**Step 5: remove the sandbox approval and the enforcement override (the app returns to its previous state on the next refresh, at most 5 minutes).**
```sql
delete from private.sandbox_test_households where household_id = '<HOUSEHOLD_ID>';
delete from private.plus_enforcement_overrides where household_id = '<HOUSEHOLD_ID>';
select action, created_at from private.revenuecat_audit
where action like 'sandbox_test_%' and '<HOUSEHOLD_ID>' in (from_household_id, to_household_id)
order by created_at desc limit 10;
```
Expect a `sandbox_test_disabled` row. To also re-check: `select count(*) from private.sandbox_test_households;` should be 0.

Never edit `private.entitlement_funding_sources`, chains or intents. Expiry needs no action, because access stops at `expires_at`. To review webhook conflicts: `select event_type, environment, status, attempts, received_at from private.revenuecat_webhook_inbox where status in ('conflict','failed') order by received_at desc;`

Both scripts were rehearsed on the isolated project (rolled back; 0 rows remain). A wrong id fails with "does not exist in public.households".

## Owner actions in order

0. **Investigate the global gate change.** `private.plus_gate.enabled` was found true at 15:53 UTC on 19 Dec and reset at 16:03:53 UTC. Find out who ran it; only the owner should switch it, and only with approval.
1. **Export compliance for build 53** (and builds 52 and 51 if still open): App Store Connect → Sleepy → TestFlight → build 1.0 (53) → Provide Export Compliance Information. Encryption in the app is HTTPS/TLS, Sign in with Apple and Apple CryptoKit, all provided by Apple's operating system, with no bundled non-OS cryptography. On that basis the expected answer is: uses encryption → **"None of the algorithms mentioned above"** → exempt, no documents. Confirm it is accurate before saving. Later builds can skip the question with `ITSAppUsesNonExemptEncryption = false` in Info.plist.
2. **Internal TestFlight:** TestFlight → Internal Testing → the existing internal group → add build 53, unless the group distributes automatically. No external groups. Delete the temporary branch rc/b0ac567 if it still exists.
2a. **Sandbox purchase acceptance:** follow *Physical purchase testing* (steps 1–5) with a new sandbox Apple tester, then the build 53 items in the checklist. Remove the approval afterwards.
3. **Production check on device:** sign in to your existing account. Confirm households, children and history are intact and log a sleep. Test adding a child (guardian statement) only in a synthetic household.
4. **Physical acceptance:** follow [iphone-release-verification.md](iphone-release-verification.md) in this order: login → Free tracking → household and guardian authority → privacy request and JSON export → notifications and lock-screen privacy → Apple revocation with a dedicated synthetic Apple ID (production stops at request receipt) → sound monitoring → widget, Live Activity and Dynamic Island → StoreKit sandbox monthly and annual, cancel and restore → household entitlement sharing and member removal → expiry, refund and revocation → sandbox isolation (no production Plus from sandbox). Run enforced Free/Plus tests only on the isolated TEST build and backend. Never enable plus_gate in production for testing. No real purchases.
5. Optional: a restore-to-new-project drill to close the recovery evidence gap, and SLEEPY_PASSWORD_* values to run `scripts/check-isolated.mjs`.
6. Legal: Article 6 and 9 bases, DPIA sign-off, provider DPAs, backup retention, bilingual notices, App Privacy labels ([privacy-launch-decisions.md](privacy-launch-decisions.md)).
7. App Store metadata ([store-submission.md](store-submission.md)). Then separate approvals for: Plus enforcement ([Plus gate](plus-launch-gate.md)), mandatory updates (app_id 6832604832 and min_ios 51 or later, only once that build is available to users), and public submission.

## Emergency rollback

- Compatibility: `update private.client_compatibility set min_web=0,min_ios=0 where singleton returning *;`
- Plus: `update private.plus_gate set enabled=false where singleton returning enabled;`
- Web: promote the previous Vercel production deployment (e7d02b9). Note that e7d02b9 cannot create households or children against the migrated database (it receives the update notice).
- iOS: stop TestFlight distribution of the build. Never downgrade the database. Write forward fixes and preserve grants, records and erasure proofs.

## Deployment triggers and sign-only builds

- Vercel: **push to main = Production**, other branches = Preview, `rc/**` skipped by vercel.json (verified).
- ios-release.yml runs on main or an exact `rc/<sha>`. Upload requires `upload_to_testflight=true` **and** main. The build-number step is read-only and prints the Apple ID.
- Sign-only candidate: `git push origin <sha>:refs/heads/rc/<sha>`, dispatch ios-release on that ref with both inputs false, then delete the ref.
- Production migrations: always from a clean `git archive` export linked to the project. Run `migration list`, then `db push --dry-run`, then `db push`. Never from the primary folder.

## History

- Defects fixed: `$APP_PATH` unset in the archive verification step; rc refs were forced to the TEST identity. Commits 4dc3e3d and 10f2e7d.
- Sign-only run 50482912830 (rc/10f2e7d) passed before the upload run.
- Isolated sleepy-v2-test rehearsed all 5 migrations (ledger 24/24).
- The first rollout attempt stopped at the backup gate (no backups, PITR off). The owner then upgraded the plan, and daily backups now exist.
- 19 Dec 12:18–12:25 UTC: release of 625f72c (5 migrations, 3 Edge Functions, web, build 51). The previous status block follows.

  - Workspace C:\Users\larsm\sleepy, branch main. origin/main = **625f72c** (released). Local docs commits after it are not pushed, because every main push redeploys production web. Push them with the next release. Untracked admin traffic, design kits, experiments, the bundle, the stray `on` file and supabase/.temp drift are unrelated. Never stage them.
  - **Production database migrated** (zebrmlignzctngbxijql). The ledger shows 24 applied and 0 pending. Applied 12:18:57–12:19:05 UTC from a clean `git archive 625f72c` export, after a dry run that matched exactly: 20261218120000, 20261218130000, 20261219100000, 20261219110000 and the transitional 20261219120000_legacy_creation_notice. The untracked admin traffic migration was excluded.
  - **Edge Functions:** family-message v12 (verify_jwt true), sound-monitor-status v11 and subscription-reconcile v11 (verify_jwt false, unchanged). All three boot and reject unauthenticated calls (401, 400, 401). The other seven functions are unchanged.
  - **Web:** main pushed e7d02b9..625f72c at 12:20 UTC. Vercel Production deployment succeeded: https://sleepy-gscip0v7k-everntyrskogen.vercel.app, alias https://sleepy-vert-ten.vercel.app. `/`, `/log`, `/settings`, `/privacy`, `/terms` and `/support` all return 200. The live bundle contains the guardian flow and the production project reference, not the test project. Privacy and terms remain the "pending approval" holding pages.
  - **iOS:** [run 50486774889](https://github.com/shaftpunk/sleepy/actions/runs/50486774889) on main 625f72c signed Sleepy 1.0 **build 51**, with app, widget, App Store profiles and production backend verified. Upload succeeded (delivery 50de78b0-a1df-47d4-98e9-23da4c849609). Apple processing **VALID**. Internal and external state **MISSING_EXPORT_COMPLIANCE** (owner action 1). App Store Connect Apple ID 6832604832.
  - **Controls still off:** `sleepy_compatibility()` returns min_ios 0, min_web 0, app_id null. plus_gate holds its single seeded false row. `ENTITLEMENT_ENFORCEMENT_ENABLED = false`. No retention schedule exists and privacy_retention_audit is empty. The research pilot is untouched. No customer record was read or modified.
  - **Recovery basis:** daily physical backups, newest COMPLETED at 03:11 UTC 19 Dec. PITR off. **No restore test was performed. The owner explicitly accepted proceeding without one.** Every migration is a single transaction and additive. Prefer forward fixes.
  - **Legacy clients:** pre-guardian web and iOS builds keep sign-in, tracking, history, households, invitations and privacy access. Their 3-argument household or child creation creates nothing and shows "Oppdater Sleepy for å legge til et barn. Update Sleepy to add a child." No authority statement is inferred. Rehearsed on isolated and tested in tests/privacy-operations.test.cjs.
  - **Regression on 625f72c:** 537/537 passed, 0 skipped. ESLint, web and native builds passed. Live Activity and native push migration suites passed on 10f2e7d.
  - **Not verified with real sessions:** authenticated RLS, household and entitlement checks against production or the isolated project. No synthetic passwords are stored locally. These are covered by owner actions 3 and 5.
