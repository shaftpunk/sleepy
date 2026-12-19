# Sleepy launch report · 19 December 2026

**Latest release verification** · [iPhone checklist, current migration order and compatibility rollback](iphone-release-verification.md). This supersedes earlier ledger and test snapshots. Public and paid launch remain NO-GO.

**Mandatory addendum — [Plus entitlement and paywall verification](plus-launch-gate.md).** Paid launch remains NO-GO. The addendum supersedes the original subscription implementation status, adds migration 20261219100000 after retention, and requires both compatibility and enforced verification before any activation. The candidate and test figures below describe the earlier baseline.

**Public NO-GO. Paid NO-GO.** Local integration is ready for controlled verification. No production changes, Apple uploads, purchases, enforcement changes, retention runs or submissions were made. Lars Marius Strande owns the remaining release decisions for Strande Consulting, 833831682, larsmstrande@outlook.com.

## Candidate and recovery

Local main in C:\Users\larsm\sleepy. Tested code commit `0c3b32119c3d89b885a342e62cb5d7b4857e2718`. The following report-only commit identifies the handoff with `git log -1 --format=%H -- docs/launch-report.md`. Fetched origin/main at e7d02b9. No push. GitHub iOS jobs are manually dispatched. Vercel Git production triggers are unverified. Treat a main push as a deployment.

- Both detached worktrees and the fox worktree were clean. The current styling already carries the fox refinements. Main includes fa96b21 from the settling bundle, the mobile polish, moon pulse, Sleep Wave, advanced analysis and the existing predictors.
- Recovered local privacy, legal, native and isolated test work. Compared 55757f9 and retained the main-only production release workflow. The missing 2a3fb23 object was unavailable, so its exact contents cannot be certified. The operator audit branch was not merged.
- The primary folder still contains unrelated admin traffic work including SQL, design kits, experiments, older private reports, a bundle, a stray file and CLI cache drift. These remain untouched and outside the candidate. Deploy only from a fresh export of the tested commit. Never run a blanket migration push from the primary folder.

## Implementation and QA evidence

Guardian statements protect both new-child RPCs. No retroactive authority is inferred. Access, correction, portability, restriction, objection and child erasure enter a private, deduplicated queue. Deletion requires operator verification, current Apple revocation proof where linked, checked exclusive scope and an eligible parent successor. Partial failures roll back. The restore helper requires offline opt-in and the original evidence.

Notifications use generic bilingual content, provider allowlists and no free-text family payload. App release builds drop direct console calls. Platform, SDK and external logs still require evidence. Local sound remains available. Cloud sound and research inserts are blocked by the pending migration. Leave VITE_PREDICTION_SHADOW unset. Retention is manual and defaults to counts. Eligible deleted sleep/feed rows age 30 days and sound metadata 90 days. Linked rows may be deferred. Device cleanup requires its own opt-in. Category holds protect related records from cascades.

| Evidence | Result |
|---|---|
| Node 24, synthetic PGlite, tests/*.test.cjs | 528 passed, zero skipped. Includes auth, onboarding, authority, isolation, succession, Apple proof, rollback, replay, rights, retention, push, sound, predictions, both languages, subscription state and webhook handling |
| Standalone native push and Live Activity migrations | Both passed with in-memory fixtures |
| Chromium mobile layout | 738 checks per skin for default, Alive and Outrun, 2,214 total. Widths 320, 375, 390 and 430, light and dark, English and Norwegian. After entitlement wiring, repeated default in full and 94 checks each on Alive and Outrun |
| Edge Functions | All ten pass Deno check after removing a stray export in sleep-notify |
| Web and native | TypeScript, ESLint, production web and native Vite builds passed. Both asset guards matched the original project on staged unsigned assets |
| iOS | Property lists, entitlements, signing script syntax and workflow YAML parsed. App and widget 1.0. No Xcode build, profile validation, distribution signature or physical device result on Windows |

The database tests use representative fixtures. They do not establish production catalog equivalence or a successful provider restore. Browser simulation does not establish WebKit, APNs, real StoreKit or microphone behavior.

## Deployment sequence and rollback

These commands are for an authorized release operator after staging passes. Replace the target variable with the independently verified original project reference. Check the dashboard branch mapping, existing migrations and function versions before any write.

1. Export the code with `git archive 0c3b321 -o sleepy-rc.tar` and unpack in an empty directory. Install with `npm ci`. Configure only approved client settings. Run `npm run lint`, `npm run build`, `npx vite build --mode native`. Use Node 24. Run `node --test "tests/*.test.cjs"` with SLEEPY_TEST_PGLITE pointing to an isolated PGlite installation. Run both tests/*-migration.cjs scripts with PGLITE_MODULE pointing there.
2. Follow [catalog reconciliation and cutover](phase1-operations.md). Compare `npx supabase migration list --linked` and [catalog SQL](phase1-catalog.sql). Review five December 12–13 ledger discrepancies, including grants, ownership and publication. No repair without verified equivalence and separate authorization. Rehearse the original schema, Auth dependencies, storage, provider backup restoration and access replay offline. Check old client behavior before replacing child creation signatures.
3. Apply only missing approved migrations in ascending order. Use `psql -X -v ON_ERROR_STOP=1 -f <reviewed-file>` in an explicitly targeted operator session with short timeouts and record the migration ledger through the approved process. Skip verified applied versions. Check every transaction before continuing.

| Version | Dependency or check |
|---|---|
| 20261218090000 | Notification isolation, RLS and scheduler membership RPC |
| 20261218100000 | Erasure queue, ownership transfer and reviewed cleanup |
| 20261218110000 | Apple proof wrapper before enabling the deletion client |
| 20261218120000 | Guardian RPC cutover, privacy queue and collection holds, coordinated with upgraded clients |
| 20261218130000 | Retention counts and audit. Only run `select * from private.run_privacy_retention(false,false)` after approval |

4. Confirm Vault scheduler header, webhook secrets and Apple key configuration out of band. Use `npx supabase functions deploy NAME --project-ref PROJECT_REF` separately for send-push, check-feeding-reminders, family-message, sleep-notify and apple-account-erasure. Review JWT settings from config.toml. Check existing subscription-reconcile, revenuecat-webhook and subscription-maintenance against the approved revisions separately. No duplicate scheduler. Smoke-test synthetic members, nonmembers, removal, Apple deletion and notification delivery.
5. Only after signed-off notices replace holding pages, preview and verify all signed-out routes. For the existing linked Vercel project, install the missing CLI with `npm i -g vercel`, verify project and environment, then use `vercel deploy` for preview and separately authorized `vercel deploy --prod` for production. Preserve preview isolation. Never use production secrets in preview. Run the main-only iOS release workflow with diagnostics and upload disabled first. Require both signed profile checks, production backend guard and device verification. Authorize TestFlight separately.
6. Roll back web to the previous verified deployment and halt distribution of the failed build. Pause affected notifications, billing jobs or retention. Restore only compatible guarded handlers. Preserve access restrictions and use forward SQL fixes for committed changes. Never restore unauthenticated broadcast, deleted data or revoked access. Follow the [restore procedure](privacy-operator-runbook.md) before reconnecting. A snapshot predating request or Apple proof requires manual reconciliation.

## Subscription decision

The app uses StoreKit priceString through RevenueCat, offering default, entitlement plus, $rc_monthly → sleepy_plus_monthly and $rc_annual → sleepy_plus_yearly. Product targets are NOK 29 monthly and NOK 249 annually. Prices and active packages were not read from the live storefront. Tests cover selection, restore, cancellation, verified funding, renewal chains, expiration, refunds, billing retry, grace, duplicate and unauthorized webhooks, sandbox separation and household isolation. They are synthetic.

Global enforcement remains false. Analysis, history, clock and sound entry checks now consult the household resolver. Existing access is intentionally retained. Before any paid rollout, reconcile every advertised benefit with actual Free and Plus access, particularly family, export, full history, ongoing sound and smart Live Activities. Do not restrict rights requests or cleanup controls. Do not offer a paid upgrade for features already available without payment. Verify sandbox purchases on the original app, Apple server state and webhook reconciliation, then obtain explicit activation approval. No real purchase was attempted.

## Owner actions in release order

1. Lars Marius Strande and counsel must resolve [purpose-specific grounds](privacy-operations-proposal.md), including child data, health inferences and Article 9 applicability. Record the [DPIA residual risk decision](privacy-dpia-draft.md), existing-family treatment, contested guardianship, any consultation requirement and the outstanding retention exceptions. Use the [GDPR text](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng). No legal approval is inferred.
2. Assign rights and recovery operators. Verify daily queue and mailbox coverage, provider agreements, regions, transfers, log settings, erasure, independent evidence storage and backup expiry using the [operator checklist](privacy-operator-runbook.md). Supply dated evidence for Supabase, Vercel, Apple/APNs, RevenueCat, push providers and mail. Test a full isolated disaster recovery and processor deletion drill.
3. Approve [English and Norwegian drafts](legal-review-drafts.md), fill outstanding terms, effective date, contacts and transfer details. Replace the privacy and terms holding pages only after approval. Verify the support inbox and three public URLs in [store submission materials](store-submission.md). Do not submit placeholders.
4. Approve the database reconciliation, staging results and production change window. Confirm deployment triggers before pushing. Require the signed app and widget, correct Apple team, App Store profiles, original no.strandeconsulting.sleepy app, original backend, APNs and Sign in with Apple. Run the [device protocol](phase2-device-testing.md) including lock screen, audio interruption, backgrounding, sign-in, fresh Apple revocation, household handoff and deletion. No second Apple application.
5. Complete the sandbox matrix and verify both Norwegian prices, purchase terms, access separation and production webhook configuration. Keep sales out of a free launch unless the paid gate passes. Explicitly authorize any enforcement change separately.
6. Finish native screenshots, synthetic reviewer credentials, age questionnaire, SDK privacy report, App Privacy labels and encryption questionnaire. Store copy, proposed URLs, keywords, review notes and asset specifications are in the linked store packet. Authorize the final upload and public submission only after all applicable gates close.

**Timing estimate.** Allow 3–6 working days of hands-on staging, device, billing, correction and submission preparation once access, decisions and provider evidence are available. Budget 1–3 weeks of calendar time if reviews and sandbox cycles proceed promptly. External legal review, provider remediation, failed drills and Apple review can extend that range. No submission date is guaranteed.
