-- PROPOSED ROLLBACK for 20261223090000_performance_indexes.sql.
-- Drops only indexes with the names that migration creates; indexes that
-- already existed under other names were skipped by it and are untouched.
-- DROP INDEX takes an exclusive lock on its table until COMMIT. The order
-- follows the order sleep writes take locks (sleep, then sleep_breaks), and
-- lock_timeout makes it give up instead of holding app writes; run it again.
-- Without any blocking, one statement at a time outside a transaction:
--   drop index concurrently if exists public.<name>;
begin;
set local lock_timeout = '5s';
drop index if exists public.sleep_baby_start_live_idx;
drop index if exists public.feed_baby_start_live_idx;
drop index if exists public.sleep_breaks_previous_id_idx;
drop index if exists public.sleep_breaks_baby_id_idx;
drop index if exists public.household_members_user_id_idx;
drop index if exists public.push_subscriptions_user_id_idx;
drop index if exists public.notification_settings_enabled_idx;
commit;
