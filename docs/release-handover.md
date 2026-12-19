# Sleepy release handover · 19 December 2026

Read this file first. It supersedes the status lines in the [launch report](launch-report.md), [Plus gate](plus-launch-gate.md) and [iPhone verification](iphone-release-verification.md). Those files remain the detailed procedures. **Public launch: NO-GO. Paid launch: NO-GO.**

## Current state

- Workspace C:\Users\larsm\sleepy, branch main. Local main is ahead of origin/main (e7d02b9). **main has not been pushed.** Untracked admin traffic, design kits, experiments, the bundle, the stray `on` file and supabase/.temp drift are unrelated. Leave them untouched and never stage them.
- Candidate commit: see `git log -1 --format=%H -- docs/release-handover.md`. Code candidate 10f2e7d = 5ec64ee plus release tooling fixes only (no app feature or runtime change).
- Release gates unchanged. Plus enforcement is off (client constant and `private.plus_gate`). Minimum iOS and web versions are 0. Retention is unscheduled.

## Deployment triggers (verified from GitHub deployment history)

- Vercel Git integration: **push to main = Production deploy**, any other branch = Preview. `vercel.json` now sets `git.deploymentEnabled["rc/**"] = false`. Verified that pushes of rc/4dc3e3d and rc/10f2e7d created no Vercel deployment.
- GitHub Actions: ios-build.yml and ios-release.yml are workflow_dispatch only. ios-release runs on main or `rc/<sha>`. Upload to App Store Connect requires `upload_to_testflight=true` **and** main. An rc ref can only build, sign and store the IPA artifact for 14 days.
- `scripts/test-backend.mts isolated()` builds the production identity only on main or an exact `rc/<7–40 hex>` ref. All other CI refs build the isolated TEST identity.

## Signed build procedure (no production effect)

```sh
git push origin <sha>:refs/heads/rc/<sha>        # never push main for this
# Actions → iOS App Store release → Run workflow on rc/<sha>, both inputs false
# or POST /repos/shaftpunk/sleepy/actions/workflows/ios-release.yml/dispatches {"ref":"rc/<sha>","inputs":{"upload_to_testflight":false,"live_activity_diagnostics":false}}
git push origin --delete rc/<sha>                 # after the artifact is reviewed
```

The build-number step is read-only. It now also prints the numeric App Store Connect Apple ID needed for `client_compatibility.app_id`.

## Work completed this session

| Item | Result |
|---|---|
| Defect: ios-release archive step | Called verify-ios-signing.py with unset `$APP_PATH` (fails under `set -u`). Fixed to `$ARCHIVE_APP_PATH`. Verifier now also runs on the exported IPA |
| Defect: rc signing impossible | Non-main CI refs were forced to the TEST identity (run 50482378492 failed at native web build, before any signing). Narrowly allowed `rc/<sha>`. Tests added |
| Swift on macOS | NativeSoundCore and LiveActivityCore Swift test suites passed on the macOS runner (run 50482378492) |
| Production ledger (read-only) | 19 versions through 20261218110000 applied. Pending exactly 20261218120000, 20261218130000, 20261219100000, 20261219110000. Local-only 20261127120000_admin_traffic excluded (untracked, not in git archive) |
| Isolated rehearsal | sleepy-v2-test (eegkbjvnxhiovislzcbo) had an empty CLI ledger and catalog equal to production's state. Recorded 19 versions as applied, dry run listed exactly the 4 pending, `db push` applied all 4 in 7 s (11:39 UTC) from a clean `git archive` export. Ledger now 23/23. New tables present: guardian_authority, privacy_requests, privacy_retention_audit, privacy_retention_holds, plus_gate, client_compatibility. Migrations seed plus_gate=false and compatibility minimums 0 |
| Signing run | [Run 50482912830](https://github.com/shaftpunk/sleepy/actions/runs/50482912830) on rc/10f2e7d: success. Swift native core tests 0 failures, ARCHIVE and EXPORT SUCCEEDED, Apple Distribution team D4C5KHQKM4, app no.strandeconsulting.sleepy and widget .widgets verified on archive and IPA (App Store profiles, aps-environment production, no shared container, sleepy deep link), version 1.0 build 51, original production backend and key verified in the IPA. Upload steps skipped. Artifact Sleepy-AppStore-IPA, sha256:671d78e217408ca6fbec9dd83d56adce8f4eaaf2367a30d190ab1471aacb003f, expires 2 Jan 2027. Not uploaded, so 51 stays the next available build |
| Local regression on 10f2e7d | Node 24 with isolated PGlite: 537 tests, 537 passed, 0 failed, 0 skipped. ESLint, production web build and native web build passed. Live Activity and native push migration suites passed. The mobile layout matrix was not rerun because no UI files changed |
| App Store Apple ID | **6832604832** (from App Store Connect API via the workflow). Use it for `client_compatibility.app_id`. Not yet publicly listed |

Not done (needs operator credentials): authenticated synthetic-account checks against the isolated backend (`scripts/check-isolated.mjs` needs the SLEEPY_PASSWORD_* test passwords). Docker Desktop's engine would not start, so no schema dump was taken.

## Rollout attempt 19 December 2026: STOPPED at the backup gate

The owner authorised the 4 migrations, the dependent functions, a main push and internal TestFlight, conditional on verified recovery protection. Nothing in production was changed.

- **Failed gate:** `npx supabase backups list --project-ref zebrmlignzctngbxijql` returns `backups: null`, `pitr_enabled: false` (region eu-west-1). No restorable provider backup exists. The organisation's data rules do not allow the agent to dump real family data to a local disk. Docker is also unavailable.
- **Compatibility:** 20261218120000 moves the 3-argument `create_household_with_baby` and `create_baby_for_household` to private and revokes direct `babies` insert. The live web (e7d02b9) and installed iOS builds call the 3-argument RPCs. After migration they cannot create a household or child until updated. Reads, logging and existing access are unaffected. The new web must deploy in the same window, and TestFlight users must update. All other changes are additive. Retention deletes exist only inside functions that the migrations do not run.
- **Synthetic checks:** no `SLEEPY_PASSWORD_*` values are stored locally (checked by name only). Supply them in the shell environment to run `scripts/check-isolated.mjs`.
- **Disabled controls confirmed:** `ENTITLEMENT_ENFORCEMENT_ENABLED = false`, plus_gate seeded false, minimums default 0, no retention cron in any migration.
- TestFlight is held: the candidate calls the new 5-argument RPCs, so it would fail onboarding against the unmigrated production backend.

**To unblock (owner, one of):**
1. **Recommended:** in the Supabase Dashboard for project zebrmlignzctngbxijql, move to a paid plan with daily backups (optionally the PITR add-on). Wait until `npx supabase backups list --project-ref zebrmlignzctngbxijql` shows a completed backup. Prove restorability with Dashboard → Database → Backups → "Restore to a new project" into a temporary project, check row counts there, then delete that project.
2. Or, with Docker running, take a logical backup yourself into an encrypted folder outside the repo, from a clean export linked to production: `npx supabase db dump --linked --role-only -f roles.sql`, `npx supabase db dump --linked -f schema.sql`, `npx supabase db dump --linked --data-only --use-copy -f data.sql`. Test the restore into a local `npx supabase start` stack, never the isolated test project.

Then tell the agent the gate is satisfied. The rollout below runs unchanged in one window: migrations → functions → main push → TestFlight.

## Production migration rollout (only after rollout approval)

From a clean `git archive <candidate>` export linked to zebrmlignzctngbxijql (never the primary folder, which holds the untracked admin traffic migration):

1. Confirm backup or PITR point. `npx supabase migration list --linked` must show 19 applied and exactly the 4 pending.
2. `npx supabase db push --linked --dry-run` must list exactly the 4 files in order. Stop on any difference.
3. `npx supabase db push --linked`, then `migration list` again (23 applied).
4. Verify `select enabled from private.plus_gate` = one false row and `select min_ios,min_web from private.client_compatibility` = 0,0. Confirm no cron job calls run_privacy_retention.
5. Deploy dependent Edge Functions only after step 4: family-message, sound-monitor-status, subscription-reconcile (`--project-ref zebrmlignzctngbxijql`). Smoke-test Free access, sign-in, existing household reads, rights request and account download.
6. Only then push main (this triggers the Vercel production web deploy) and run ios-release on main.

Rollback: each migration is a single transaction, so a failure leaves the last confirmed ledger entry. Prepare a reviewed forward fix. Never delete grants, records or erasure proofs. Compatibility emergency: `update private.client_compatibility set min_web=0,min_ios=0 where singleton returning *;`. Plus emergency: `update private.plus_gate set enabled=false where singleton returning enabled;`. Web: promote the previous Vercel deployment.

The current production web (e7d02b9) predates the guardian RPC cutover in 20261218120000. Run the old-client check in the [launch report](launch-report.md) step 2 before applying. Otherwise apply migrations and deploy the new web in the same window.

## Owner actions in order

1. **Approve the production rollout window** (above). Needed before TestFlight distribution, because the candidate calls the 4 pending migrations.
2. **TestFlight**: after step 1, push main, run ios-release on main with upload=true, then add internal testers in App Store Connect and answer export compliance.
3. **Physical iPhone acceptance**: run the single checklist in [iphone-release-verification.md](iphone-release-verification.md) top to bottom with synthetic accounts and sandbox Apple IDs. Production-connected Apple erasure stops at revocation and request receipt. Final deletion only on the isolated backend.
4. **RevenueCat and StoreKit**: confirm offering default, entitlement plus, both products, NOK 29 and NOK 249 in App Store Connect, and the production webhook. Run the sandbox matrix.
5. **Legal**: decide in [privacy-launch-decisions.md](privacy-launch-decisions.md): Article 6 basis per purpose, Article 9 position for care data, DPIA residual risk sign-off, provider DPAs and regions, backup retention and erasure replay. Then approve the bilingual notices in [legal-review-drafts.md](legal-review-drafts.md) and the App Privacy labels. Publish only after approval.
6. **App Store metadata**: screenshots, reviewer synthetic account, age rating, App Privacy, encryption ([store-submission.md](store-submission.md)).
7. **Paid activation**: separate explicit approval. Follow the [Plus gate](plus-launch-gate.md) activation steps: enabled client build first, then the plus_gate row, then the minimum build with the verified Apple ID.
8. **Final App Store submission**: separate explicit approval.
