# Sleepy release handover · 19 December 2026

Read this file first. It supersedes the status lines in the [launch report](launch-report.md), [Plus gate](plus-launch-gate.md) and [iPhone verification](iphone-release-verification.md). Those files remain the detailed procedures. **Public launch: NO-GO. Paid launch: NO-GO.**

## Current state (19 December 2026, about 13:00 UTC)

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

## Remote Plus enforcement (local, not deployed)

This supersedes the client-constant activation step 3 in [plus-launch-gate.md](plus-launch-gate.md). The hardcoded `ENTITLEMENT_ENFORCEMENT_ENABLED` is removed. Enforcement is now server-resolved per household.

- **Database:** migration `20261220100000_household_plus_enforcement.sql` adds `private.plus_enforcement_overrides` (household_id primary key, reason, created_at, optional expires_at). There is no client or service_role access and RLS is on. `private.plus_enforced(h)` = global gate on (or gate row missing), **or** an unexpired override row for h. An override can only add enforcement and never bypasses the global gate. `private.plus_available(h)` uses it, which covers invitations, redemption, sound timeline reads, `supported_plus_scopes` (family-message and sound-monitor-status) and native monitoring leases. No Edge Function redeploy is needed. `resolve_household_entitlements` adds `enforced`, and recheck happens at least every 5 minutes and at override expiry. The commercial registry is unchanged.
- **Client:** `enforced` from the resolver drives `canUse`. The last verified decision is cached per user and household (`sleepy.plusPolicy.v1`) and cleared on sign-out. No verified policy (fresh install offline, sign-out, failed first request) means **enforced**, so a failure never unlocks. Household switching uses only that household's policy. Foreground, resume and grant boundaries refresh. Purchase reconciliation parses tier only and never sets policy. Rights, deletion and raw JSON export stay Free.
- **Compatibility:** build 51 and web 625f72c ignore the new field. With an override they keep their unrestricted UI, but the server restrictions apply. **Deploy order is mandatory: migration first, then web and iOS.** The new client treats a resolver without `enforced` as unknown, which means enforced.
- **Evidence:** 540/540 tests passed, 0 skipped, including the new DB scenario (global off/on, scoped override, admin grant, revoke, expiry, sandbox ignored, isolation, independent rollback, missing gate fails closed) and client policy and cache tests. ESLint, web and native builds passed. Browser entitlement lifecycle passed in both modes, including household-scoped enforce, failed refresh and release. Rehearsed on sleepy-v2-test (ledger 25/25).
- **Limits:** a cached decision applies while offline. A modified client can still compute locally from authorized raw records. All server-protected operations are enforced independently.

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

### Deployment of this change (not authorised yet)

From a clean `git archive` export linked to production: `migration list` must show exactly 20261220100000 pending, then `db push --dry-run`, then `db push`. Then push main (Vercel production), then ios-release on main with upload. Next build number **52**. The commit to release is the implementation commit or later.

## Owner actions in order

1. **Export compliance for build 51:** App Store Connect → Sleepy → TestFlight → build 1.0 (51) → Provide Export Compliance Information. Encryption in the app is HTTPS/TLS, Sign in with Apple and Apple CryptoKit, all provided by Apple's operating system, with no bundled non-OS cryptography. On that basis the expected answer is: uses encryption → **"None of the algorithms mentioned above"** → exempt, no documents. Confirm it is accurate before saving. Later builds can skip the question with `ITSAppUsesNonExemptEncryption = false` in Info.plist.
2. **Internal TestFlight:** TestFlight → Internal Testing → the existing internal group → add build 51, unless the group distributes automatically. No external groups.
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
