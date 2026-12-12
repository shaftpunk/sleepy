# Settling and prediction validation

## Release sequence

Use an isolated copy of the existing Sleepy schema first. It needs the UUID sleep and baby schema, auth users, household membership, private.has_baby_role and the existing end_sleep RPC. The checked-in migrations alone do not bootstrap a blank Supabase project. The PGlite tests reconstruct the household baseline and representative sleep columns.

Review and apply these individual files in timestamp order, with an operator account. Never include the separate admin traffic experiment or run a blanket migration push.

1. `supabase/migrations/20261212090000_prediction_observations.sql` installs the optional research tables and invoker-rights view. Leave the pilot empty for normal builds.
2. `supabase/migrations/20261212100000_settling_attempts.sql` installs settling independently and joins supabase_realtime if that publication exists. Verify that publication and the table grants in staging.

Ship the client after the settling migration. A missing table hides the optional controls after the first read. If an RPC is missing during rollout, the pending events are shown for reconciliation. Direct sleep uses the existing service. Settling, Log → Insights → Data, sleep registration, reminders and monitoring need no research enrollment.

## State, ownership and replay

Home records UTC instants at interaction time. The clock renders elapsed hours and minutes from the start and current instant. Tap its center to adjust an active attempt. The existing time control on Fell asleep adjusts onset. Cancel retains an interruption. There is no automatic timeout or inferred success. For a forgotten attempt, adjust it before confirming or cancel and use direct registration.

The client sends ordered commands with stable UUIDs and the previous revision. The RPC checks the authenticated owner of the command and a writer role for the target baby. A transaction lock per baby, a unique active index, revision checks and a shared attempt/sleep UUID enforce one completion. A caregiver can finish another caregiver’s active attempt. A direct start from an older client invalidates any conflicting active attempt. Edits follow linked onset. Deletion or an impossible onset invalidates the link. Server write times are separate from event times.

The origin-local queue is per account and baby, limited to 128 outstanding commands per key. It contains identifiers, times and status, without names, notes or audio. Local storage is not encrypted by the app. Delivery retries on login, connectivity, foreground, resume and every 30 seconds while visible. A wake recorded before the pending sleep reaches the server is ordered behind it through end_sleep. Existing direct sleep writes still require connectivity. A lost response reuses the same identifiers. On a permanent conflict, compare the listed actions with Log and correct any missing registration before dismissing. Access denial removes the inaccessible queue. Signing out clears local records and warns when changes are pending. Browser storage eviction or clearing app data can lose unsent changes. A cold offline launch requires a cached app, session and baby selection.

Home subscribes to the selected baby. Insights reads synced data when opened. The default period is 14 local calendar days. Medians require three successes in each displayed group. Daytime uses onset from 06:00 through 17:59, and the bedtime comparison uses evening starts lasting at least three hours. Nap position counts daytime starts in the recorded day. Missing logs can change these groups. The recent chart shows up to seven successes. Active totals exclude open or invalid attempts. These are descriptive measures only.

## Private validation

See [the pilot instructions](../experiments/onset/SHADOW.md) for enrollment, seven-day device retention, checkpoint timing, residual calibration and disabling collection. Use only a consented household. No change to recommendations or notifications is enabled. Use a private authorized psql connection with a bound baby_id variable.

```sql
begin read only;
\i experiments/onset/prospective.sql
\i experiments/onset/settling.sql
rollback;
```

The second report groups attempts by preceding sleep and excludes unlinked periods from grouped comparisons. Counts repeat across model/checkpoint slices. Only observations preceding the first settling start enter these comparisons. Review cohort sizes, missing registrations and late captures before drawing conclusions. No prospective outcome is established by synthetic tests.

## Verification and designated build

Use Node 24 and the lockfile. Supply the normal public Supabase client configuration for the intended staging environment. Keep secrets and private exports outside Git.

```powershell
npm.cmd ci
npm.cmd install --prefix "$env:TEMP/sleepy-shadow-pg" --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.3.14
$env:SLEEPY_TEST_PGLITE="$env:TEMP/sleepy-shadow-pg/node_modules/@electric-sql/pglite"
node --test tests/*.test.cjs
npm.cmd run lint
Remove-Item Env:VITE_PREDICTION_SHADOW -ErrorAction SilentlyContinue
npm.cmd run build
$env:VITE_PREDICTION_SHADOW='true'
npm.cmd run build
node_modules/.bin/vite.cmd build --mode native
Remove-Item Env:VITE_PREDICTION_SHADOW
```

Use a Playwright installation with Chromium available. Run `node tests/mobile-layout.cjs <absolute-path-to-playwright-module> --settling`. Screenshots go to the OS temporary directory under sleepy-review. The fixture blocks external traffic.

For a designated iOS test build on macOS, use the staging environment and run the following before opening Xcode. Omit the flag and rebuild for non-pilot distribution. Check any environment files for overrides.

```sh
npm ci
VITE_PREDICTION_SHADOW=true npm run build -- --mode native
npx cap sync ios
npx cap open ios
```

- Verify the bundle ID, signing, version/build number, entitlements, APNs environment and deployment target before archiving.
- On physical iPhones test safe areas, large text, VoiceOver, haptics, background and cold resume, time zone changes, notification delivery, microphone permission, sound monitoring and Live Activity updates.
- On two signed-in devices verify concurrent confirmation, cancellation, offline edits and reconnect, membership removal, logout and a legacy direct start. Inspect server rows and pending changes.
- Confirm disabled builds collect nothing and an unenrolled household cannot read or write pilot rows. Review the first enrolled samples privately.

## Rollback

Revert the client first, reconcile pending commands and disable the pilot as described in SHADOW.md. Older clients can keep the settling schema. If the registration trigger must be detached, use [the operator rollback](../experiments/onset/rollback-settling.sql) after stopping all settling clients. It archives the table in place, removes client access and detaches sleep references. Reconcile archived links and permissions before reactivation. Avoid rerunning the original migration over an archive. Back up and review retention requirements before destructive schema changes.

## TestFlight-tekst

Du kan nå velge «Start legging» på hjemskjermen. Trykk «Sovnet» når barnet sovner, eller «Avbryt legging» hvis dere tar en pause. Du kan fortsatt registrere søvn direkte. Under Logg → Søvninnsikt → Data kan du følge med på hvor lang tid leggingen vanligvis tar. Prøv gjerne å endre starttidspunktet og sjekk at registreringene stemmer når flere deler på leggingen.
