# Sleepy release handover · 19 December 2026

Read this file first. It supersedes the status lines in the [launch report](launch-report.md), [Plus gate](plus-launch-gate.md) and [iPhone verification](iphone-release-verification.md). Those files remain the detailed procedures. **Public launch: NO-GO. Paid launch: NO-GO.**

## Current state (19 December 2026, about 14:10 UTC)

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

### Deployment order (requires approval)
1. Migration `20261221100000` from a clean export (dry run shows only it). It must come first, because the new Edge code calls `revenuecat_conflict_event`.
2. Edge Functions `revenuecat-webhook`, `subscription-reconcile` and `subscription-maintenance` (they share `_shared`). Use the existing verify_jwt settings.
3. Push main (web), then ios-release with upload (build 53).

Build 52 and the current web ignore `sandbox_test`. In an approved test household they would show "Sleepy Plus er aktivt", so test with build 53.

### SQL Editor: enable sandbox purchase testing for one dedicated test household
Use only a synthetic household with no real purchases. Replace `<HID>`. Use a **new sandbox Apple tester** for each Sleepy test account: App Store Connect → Users and Access → Sandbox → Test Accounts. Alternatively, clear the tester's purchase history. Otherwise you get the ownership conflict above.

```sql
begin;
insert into private.plus_enforcement_overrides(household_id, reason, expires_at)
values ('<HID>', 'Build 53 sandbox purchase acceptance', now() + interval '2 days')
on conflict (household_id) do update set reason = excluded.reason, expires_at = excluded.expires_at;
insert into private.sandbox_test_households(household_id, reason, approval_reference, expires_at)
values ('<HID>', 'TestFlight sandbox Free-to-Plus acceptance', 'release-53-acceptance', now() + interval '2 days');
commit;
-- Check (read-only): access window and evidence
select private.sandbox_test_until('<HID>') as sandbox_access_until, private.plus_enforced('<HID>') as enforced;
select environment, status, verified_access_until from private.entitlement_funding_sources where funded_household_id = '<HID>';
```

### SQL Editor: disable it (immediate; the app follows on its next refresh, at most 5 minutes)
```sql
begin;
delete from private.sandbox_test_households where household_id = '<HID>';
delete from private.plus_enforcement_overrides where household_id = '<HID>';
commit;
select action, created_at from private.revenuecat_audit where action like 'sandbox_test_%' order by created_at desc limit 10;
```

Never edit `private.entitlement_funding_sources`, chains or intents. Expiry needs no action: access stops at `expires_at`. To review webhook conflicts: `select event_type, environment, status, attempts, received_at from private.revenuecat_webhook_inbox where status in ('conflict','failed') order by received_at desc;`

## Owner actions in order

1. **Export compliance for build 52** (and build 51 if still open): App Store Connect → Sleepy → TestFlight → build 1.0 (52) → Provide Export Compliance Information. Encryption in the app is HTTPS/TLS, Sign in with Apple and Apple CryptoKit, all provided by Apple's operating system, with no bundled non-OS cryptography. On that basis the expected answer is: uses encryption → **"None of the algorithms mentioned above"** → exempt, no documents. Confirm it is accurate before saving. Later builds can skip the question with `ITSAppUsesNonExemptEncryption = false` in Info.plist.
2. **Internal TestFlight:** TestFlight → Internal Testing → the existing internal group → add build 52, unless the group distributes automatically. No external groups. Then delete the temporary branch rc/b0ac567.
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
