# Sleepy release verification · 19 December 2026

Local code candidate 5ec64ee includes 4acf2bb and c768ae7. Public and paid releases remain NO-GO. This is the current migration order and single physical acceptance checklist. It supersedes older ledger snapshots. See [the entitlement matrix](plus-launch-gate.md) for all 13 unchanged definitions, coverage and separate paid activation procedure. See [launch report](launch-report.md) for legal and operational gates.

## Regression evidence

Clean Git archive sleepy-5ec64ee.tar SHA-256 F3BFB7C37BBEBF3B85018A52CDCBF90A67C362426FBE7E5581FE7AEB63A29EE7. Fresh npm install, 537 automated tests including isolated PGlite, zero failures or skips, ESLint, TypeScript, production web and native web builds passed. Both iOS validation scripts passed on staged unsigned assets. No Swift compilation, signing or IPA verification on device occurred on Windows.

Browser checks passed with paid enforcement both ways, including provider lifecycle and routes. The update screen, account access, offline hold and rollback passed. Default, Alive and Outrun each passed 738 mobile screen/state checks, 2,214 total. Standalone Live Activity and native push migration suites passed. All ten Edge entrypoints passed Deno checking. These results do not establish StoreKit, Apple or provider behavior on hardware.

## Read-only production check

Original Supabase project zebrmlignzctngbxijql. All 19 tracked versions through 20261218110000 are recorded, including the five December 12–13 entries, notification isolation, account erasure and Apple erasure. Do not repair or replay these. Apple proof table exists. Guardian authority, retention audit, Plus gate and client compatibility tables are pending. No active scheduled call to run_privacy_retention was found. Checked referenced timestamps and UUIDs including feed.id and notification_settings.last_feeding_notification_for. The live feature registry matches all 13 keys and tiers. The resolver permits authenticated execution and denies anonymous execution. This does not verify an individual grant, provider configuration or deployed source parity.

## Controlled rollout after approval only

From a clean tracked export, compare the linked ledger again, verify backup and erasure replay on an isolated restore, then rehearse the exact pending list. Exclude untracked 20261127120000_admin_traffic.sql. Stop on any discrepancy. For a freshly linked clean checkout of the original project, review the dry run before executing the separate production step.

```sh
npx supabase migration list --linked
npx supabase db push --linked --dry-run
```

1. 20261218120000_privacy_launch_safeguards.sql
2. 20261218130000_privacy_retention_completion.sql
3. 20261219100000_plus_gate.sql
4. 20261219110000_client_compatibility.sql

Only after the dry run matches exactly and deployment is approved, apply through the migration ledger. Verify each version and defaults before updating dependent functions. Compare all ten deployed function sources against the approved candidate and reconcile earlier changes per launch report. Active versions alone cannot establish parity.

```sh
npx supabase db push --linked
npx supabase migration list --linked
npx supabase functions deploy family-message --project-ref zebrmlignzctngbxijql
npx supabase functions deploy sound-monitor-status --project-ref zebrmlignzctngbxijql
npx supabase functions deploy subscription-reconcile --project-ref zebrmlignzctngbxijql
```

Leave retention execution unscheduled, Plus disabled and both minimums zero. Verify Free account access, old and new requests and restore before web distribution. For migration failure stop at the last confirmed ledger entry and prepare a reviewed forward correction. Preserve grants, records and erasure proofs.

## Version control

Web version 1 is independent of iOS CFBundleVersion. Confirm the real numeric App Store ID for no.strandeconsulting.sleepy and test its listing on the target storefront before raising iOS minimum. Ship compatible clients first. After separate authorization, use privileged psql with approved_build and verified_apple_id supplied by the operator. Confirm one returned row before committing.

```sql
begin;
update private.client_compatibility
set min_web=1, min_ios=:approved_build, app_id=:'verified_apple_id'
where singleton returning *;
-- commit after verification or roll back
```

Emergency compatibility rollback is `update private.client_compatibility set min_web=0,min_ios=0 where singleton returning *;`. Reopen or resume online to refresh. Disable minimums before reverting handlers. This does not switch off Plus. For paid rollback follow [Plus gate](plus-launch-gate.md), including replacement of enabled clients.

When either minimum is positive, missing or malformed client identity fails protected requests. Supported headers cannot grant an entitlement. Invitations, family alerts, sound event access, monitoring leases and purchase preparation or transfer have independent server checks. Authentication, access requests, raw history, account deletion and reconciliation remain available. Offline clients keep the last valid policy if available. A fresh offline install cannot infer a new minimum. A header can be forged and is not device attestation. Pre-gate binaries cannot display a new screen or be forced to stop computing local predictions on authorized raw history. Document distribution of old builds and resolve that residual risk before paid approval.

## Physical iPhone acceptance record

Target: **TestFlight build 52** (main 87a286d, production backend, migration 20261220100000 applied, all activation switches off). Status 19 Dec 18:05 UTC: items marked owner-confirmed were reported by the owner for build 53; everything else is pending. Record candidate SHA, build, device and iOS, locale, scenario, timestamp and redacted evidence. Test only synthetic accounts, children and Apple sandbox purchases. Use an isolated enforced test build and backend for lifecycle and destructive cases. Repeat non-destructive checks on the signed original-backend candidate with enforcement off. Never enable production to run a test.

- [ ] On macOS use the existing release workflow on the verified main SHA after approval to publish that SHA. Keep upload and diagnostics off. Verify signature, provisioning, version 1.0, unique build, original bundle and .widgets extension, shared groups, APNs, Apple sign-in and production backend. Distribute privately only when authorized.
- [ ] *(Partly owner-confirmed 19 Dec: core Free tracking, edit, history and timers in NO/EN. Onboarding, guardian confirmation and account switching not yet confirmed.)* In Norwegian and English test cold start, moon pulse, onboarding, guardian confirmation, Apple sign-in and account switching. Check Free tracking, edit and history, seven-day rhythm, basic Sleep Clock, age guidance, timer and generic reminders. Confirm raw JSON and rights work without payment.
- [ ] **Build 52 upgrade (Live Activity).** On build 51 start a sleep with a visible Live Activity, install build 52 from TestFlight without opening it, then open it. Expect exactly one card for the ongoing sleep (the existing card, or one fresh card if the update ended it), with the timer matching. Dismiss a card on build 52 and reopen: it must not reappear for that sleep. A sleep whose card already reached 8 hours stays without a card. End the sleep and confirm the card ends.
- [x] *(Owner-confirmed 19 Dec.)* **Login lands on Home.** Sign out from Settings → Account, sign in again (email and Apple). The app opens on Home. Repeat after completing onboarding for a new synthetic account. A cold start with an existing session still opens normally.
- [ ] **Date of birth fits its card.** On the smallest available iPhone and at the largest Dynamic Type size, check the date field in onboarding (create), Settings → Family → Add child and the child birth date row. The field stays inside the card in Norwegian and English, light and dark, and the native picker opens and saves.
- [ ] **Offline Plus (24 h).** On a Plus test household (admin grant plus household override), open Insights online, then enable flight mode and force-quit. Cold start offline: personal forecasts, longer history and smart Live Activity stay available, while invitations and sound monitoring are unavailable. With a grant ending in about 10 minutes, the offline features stop at that time. Online, revoke the grant: after the next refresh, flight mode no longer restores Plus. Switch to another household offline: it gets no Plus from the first. Sign out and in as another account: no Plus is inherited.
- [ ] **No paywall flash.** With a Plus test household (dashboard grant plus household override per the release handover), force-quit and cold start online and on a slow network. Home, Insights and Settings show neither a Plus link nor premium content until the entitlement resolves, then premium content. On a Free enforced household the Plus links appear only after it resolves.
- [x] *(Owner-confirmed 19 Dec, build 53: purchase without approval reported it does not unlock Plus; Free → Plus as sandbox test access after approval and refresh; restore; rollback to normal. Household switching and offline expiry not yet confirmed.)* **Build 53 sandbox Free → Plus (approved test household only).** Prerequisites: build 53 export compliance answered and added to the internal group; a new sandbox Apple tester signed in on the iPhone; a dedicated test account. Enable it with handover steps 1–3 and a fresh sandbox tester. In build 53 on the test household: Free restrictions are visible; buy monthly; within about 2 minutes the app shows "test access … not a paid subscription" and Plus features unlock, including family invitations and sound monitoring. The Plus status reads sandbox test access. Restore purchases keeps it. Remove the approval: after refresh or within 5 minutes the household returns to Free; offline it never outlasts the approval expiry. Repeat a purchase in an ordinary (non-approved) household: it reports a verified test purchase that does not unlock Plus. Switch households: no Plus carries over.
- [x] *(Owner-confirmed 19 Dec, build 53.)* **Build 53 purchase reliability.** With the old sandbox tester (still owned by another account), buy: the app shows the "belongs to another Sleepy account" message, not an endless "Aktiverer…". Enable flight mode immediately after the Apple sheet: the app keeps checking, and after about 2 minutes shows "may have completed" with Refresh and Restore. Back online, Refresh activates without a second charge. Confirm in the dashboard that the conflict webhook shows `conflict` and is not retried.
- [ ] **Household-scoped enforcement on production build 52.** Follow the handover dashboard steps on a dedicated synthetic household only: override on → Free restrictions (invitations, family alert, sound monitoring and timeline, personal forecasts, longer history, smart reminders, smart Live Activity) while tracking, raw history, members, joining a funded household, rights requests, JSON export and deletion still work. Temporary grant → Plus. Revoke → Free within 5 minutes or on foreground. Offline: Plus lapses at the grant end or within 5 minutes. Remove the override → unrestricted. Other households are unaffected throughout.
- [ ] With enforcement on, open each locked surface in the matrix from routes, modals and resume. Inspect previews, cached results and upgrade actions. No personal forecast, probability, smart preparation, longer trends, family send, new unfunded invitation, monitoring or sound timeline. No enhanced export is shipped. With enforcement off verify existing access under normal roles.
- [ ] Confirm RevenueCat default offering, plus entitlement, sleepy_plus_monthly and sleepy_plus_yearly. Check StoreKit localized prices against Norwegian NOK 29 and 249. Cancel checkout once. Buy each separately in sandbox. Verify renewal and restore after reinstall using the same Apple and Sleepy identity. Verify no ordinary production grant from sandbox.
- [ ] Verify personalized Sleep Clock, Daily Sleep Plan, probability comparisons, longer history, Smart Insights and reminders. Start and stop permitted local sound capture, deny microphone permission and verify safe recovery. Inspect timeline and confirm no audio upload.
- [ ] Invite a second account to a funded household, redeem and check shared access. Check an unrelated household, remove the member and switch accounts while offline and online. Verify old results clear, membership recalculates and existing access follows roles.
- [ ] Cancel renewal and verify access until the paid end. Exercise billing retry with and without verified grace, expiry, refund and revocation. Replay duplicate and stale events in the isolated harness. Verify loss of the final grant cancels smart reminders, stops monitoring, removes estimates and preserves raw history and JSON. Recheck restore.
- [ ] *(Partly owner-confirmed 19 Dec: Live Activity and lock-screen notifications work. Wake action, widget, expiry and sign-out cases not yet confirmed.)* Lock phone and inspect sleep, feeding and family notifications for generic text. Test tap, wake action, widget, Live Activity and Dynamic Island when supported. Verify timer fallback and no stale personal detail on expiry, sign-out and relaunch.
- [ ] In isolation raise minimums separately. Check current and legacy requests, both translations, App Store destination, web reload, offline restart, resume and rollback. Check authenticated account download, request and deletion during update hold.
- [ ] With disposable accounts test owner succession, Apple reauthentication and revocation, deletion, session and token cleanup and surviving member access. Verify erasure replay on the isolated backup. Attach evidence and resolve failures before signing off.
