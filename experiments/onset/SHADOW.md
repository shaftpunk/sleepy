# Prospective validation

This pilot is off by default. The analytics pipeline never reads shadow tables. Only the shadow module imports the existing analytics primitives. Home supplies the very same prediction object it renders. Observation failures do not participate in sleep registration, refresh, notification or reminder promises.

## Activation after review

1. Test the migration in a disposable database with the existing Sleepy schema and role helpers. The automated test uses PostgreSQL in memory with minimal representative fixtures. Review any unrelated pending migrations before applying anything. Do not run a bulk push for this feature.
2. After consent, a database operator can apply only supabase/migrations/20261212090000_prediction_observations.sql to the intended environment. Then apply `supabase/migrations/20261212110000_prediction_multi_household.sql`, including on existing installations. This preserves enrollment, observations, grants and RLS, and enrolls nobody. Clients cannot enroll themselves.
3. Verify the household UUID in the authorized environment. Use a bound variable in a private operator session. No household or baby UUID belongs in a source file.

```sql
insert into public.prediction_pilot(household_id,enabled)
values (:'household_id_1'::uuid,true), (:'household_id_2'::uuid,true)
on conflict (household_id) do update set enabled=excluded.enabled;
```

For each future consenting household, run this explicit enrollment query. No rebuild is needed when the global switch is already enabled. Never enroll households automatically.

```sql
insert into public.prediction_pilot(household_id,enabled)
values (:'household_id'::uuid,true)
on conflict (household_id) do update set enabled=excluded.enabled;
```

Both existing consenting test households can be enrolled simultaneously. The client resolves enrollment for the active baby, including accounts belonging to both households. Shadow collection has no parent UI or settings.

4. For the designated test build only, set VITE_PREDICTION_SHADOW=true at build time. Example in PowerShell for a local test against a configured disposable backend:

```powershell
$env:VITE_PREDICTION_SHADOW='true'
npm.cmd run dev
```

Stop the development server and remove the variable from that process when finished. A general release should omit it. This is a public build switch, never a secret. Access is enforced by the pilot row, household membership, baby role and source registration. Owners, parents and caregivers in that household may read and insert. The pilot applies to all babies linked to the enrolled household. There is no service key in the client.

5. Check the first few rows via a private operator console. Avoid exporting raw IDs or timestamps to logs. For a read-only report in psql use a private authorized connection and set the baby_id variable. Run the file with the repository as the working directory.

```sql
begin read only;
\i experiments/onset/prospective.sql
rollback;
```

## Interpretation

Checkpoint 0 means first available awake snapshot, including a production decline. elapsed_seconds is its delay. Other checkpoints are captured only during the corresponding elapsed minute in visible Home. A delayed first capture can coincide with a scheduled checkpoint. Never pool checkpoints. Absence of a row is not a production decline. Compare capture reach to eligible registrations separately if estimating coverage beyond observed Home visits.

The regression uses the available 35-day normalized snapshot, recorded minute durations, merged overlaps, fixed F features, ridge 20 and minimum 40 transitions. Null regression means no independent estimate. The retrospective runner copied A in fallback cases. For that specific comparison use coalesce(regression_at,production_at) only for known sparse-training fallback, and report independent availability separately. The predictor version identifies the baseline nextSleep.ts hash prefix. Bump versions and separate cohorts before any future algorithm change.

Intervals use the first captured point as anchor, never a reconstructed wake prediction. The later Home point is stored separately. Residuals use prior resolved local daytime first observations captured under 60 seconds after waking, written before this wake, with outcome update at or before wake. Local hour matching uses the current zone. Evaluate travel separately. At least 25 surviving comparable observations are required, otherwise use 25 pooled survivors or decline. This means a prospective cold start. The historical runner had all simulated wake predictions. Actual observations may be sparse. Inspect interval_anchor for differences between devices and separate late first captures. No missing past predictions are simulated. History is the currently known registration snapshot, not a database edit log.

The outcome view follows subsequent registration edits on read. Compare only resolved rows. Rapid returns count if capture preceded onset. Other groups expose source changes, overlaps, late captures, intervening soft deletes and ambiguous or pending results. Hard deletion of the source, baby or pilot row cascades. This is a current outcome projection, not a permanent revision archive. Preserve a dated aggregate for reproducible reviews. Counts in analysis slices overlap. Use the all slice for totals, paired_A and paired_B for the common cohort. Fractions are zero to one and error is actual minus prediction in minutes.

## Reliability and privacy

First accepted insert wins. Device clocks and network ordering may differ. The client keeps one local pending payload per checkpoint for up to seven days, checked on flush. Successful and duplicate writes leave only a receipt. Pending records use origin-local storage, are scoped to the signed-in account and are cleared at sign-out. Storage is not application-encrypted. Use trusted test devices. Retry on reconnect, foreground, auth initialization and three bounded retry delays. Fresh history and prior authorization are required. A cold offline start, app termination before persistence, blocked storage or a missed foreground minute can leave gaps. No background timer reconstructs past checkpoints. Pilot membership is cached for up to one hour and server enforcement is immediate.

Example synthetic observation excerpt:

```json
{"checkpoint":0,"timezone":"Europe/Oslo","wake_at":"2026-11-10T10:00:00Z","captured_at":"2026-11-10T10:00:08Z","elapsed_seconds":8,"production_at":"2026-11-10T11:40:00Z","regression_at":"2026-11-10T11:36:00Z","lower50":"2026-11-10T11:20:00Z","upper50":"2026-11-10T11:55:00Z","lower80":"2026-11-10T11:03:00Z","upper80":"2026-11-10T12:08:00Z","availability":"ridge/bands"}
```

## Disable and rollback

Disable collection immediately as operator. Rebuild with the flag absent. Sign out of the test build before removing it to clear its outbox. Do not clear unrelated application storage.

```sql
update public.prediction_pilot set enabled=false where household_id=:'household_id'::uuid;
```

Disabling preserves existing rows but hides them from clients. If authorized to destroy the study data, deleting the pilot row cascades to its observations. For full schema rollback after retention review drop public.prediction_outcomes (view), public.prediction_observations (table), then public.prediction_pilot (table), in that order. No change to sleep tables is needed.

## Verification

```powershell
npm.cmd install --prefix "$env:TEMP/sleepy-shadow-pg" --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.3.14
$env:SLEEPY_TEST_PGLITE="$env:TEMP/sleepy-shadow-pg/node_modules/@electric-sql/pglite"
node --test tests/shadow*.test.cjs
node --test tests/*.test.cjs
node_modules/.bin/eslint.cmd src/pages/Home.tsx src/shadow
npm.cmd run lint
npm.cmd run build
$env:VITE_PREDICTION_SHADOW='true'
npm.cmd run build
Remove-Item Env:VITE_PREDICTION_SHADOW
npm.cmd run build
git diff --check
```

The temporary PGlite package is test-only. The numerical oracle in tests/helpers/frozen-onset.cts is extracted from the frozen experiment. No CSV is needed.
