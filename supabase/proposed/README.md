# Proposed database changes (not applied)

Nothing in this folder has been run against production or any shared database. The folder sits outside `supabase/migrations` and `supabase/functions`, so `supabase db push` and `supabase functions deploy` do not pick it up. Each change needs separate approval.

| File | Purpose | Rollback |
|---|---|---|
| `../../SLEEPY_PRODUCTION_DIAGNOSTICS.sql` (repo root) | Read-only, aggregate-only production diagnostics; run first | none needed |
| `20261223090000_performance_indexes.sql` | Supporting indexes, each only if no equivalent exists. Use the CONCURRENTLY lines at the bottom in production | `…performance_indexes.rollback.sql` |
| `20261223091000_incremental_break_invalidation.sql` | Sleep writes no longer scan every family's breaks. Adds `prune_invalid_breaks()` (`service_role`) | `…incremental_break_invalidation.rollback.sql` (restores today's function verbatim) |
| `20261223092000_recent_short_wakes.sql` | Bounded interrupted-sleep read. The app falls back to the view while it is absent | `…recent_short_wakes.rollback.sql` |
| `20261223093000_due_feeding_reminders.sql` | Set-based due reminders, plus exactly-once claims for overlapping or retried scheduler runs | `…due_feeding_reminders.rollback.sql` |
| `functions/check-feeding-reminders/index.ts` | Scheduler using the claim functions. Falls back to today's loop | redeploy the current function |

**Timestamps** come after the latest migration in the repo (`20261222100000`). Order and rollout gates are in `SLEEPY_PERFORMANCE_ROLLOUT_PLAN.md`. Results are in `SLEEPY_PERFORMANCE_PHASE2_REPORT.md`.

## Tests

All tests use synthetic data, in-memory or throw-away local databases only.

- **`tests/proposed-db.test.cjs`** (PGlite, in-memory): differential tests against today's definitions, RLS, rollbacks, and claim semantics. Run with `SLEEPY_TEST_PGLITE=<path to @electric-sql/pglite>`.
- **`tests/proposed-postgres.test.cjs`** (a real PostgreSQL 17 started locally and deleted afterwards):
  - concurrent devices, transaction rollback and historical edits;
  - the known two-device race and `prune_invalid_breaks`;
  - isolation;
  - eight overlapping scheduler runs;
  - every migration and rollback under concurrent writes;
  - the diagnostics script, inside a read-only transaction.

  Run with `SLEEPY_TEST_POSTGRES=<folder whose node_modules has embedded-postgres@17 and pg>`, for example:

  ```
  mkdir pgtest && cd pgtest && npm init -y && npm i embedded-postgres@17.12.0-beta.19 pg@8
  ```
- **`tests/proposed-postgres-bench.cjs`**: benchmark at increasing volumes, including migration time and write blocking. Same variable; `--quick` for a short run.
