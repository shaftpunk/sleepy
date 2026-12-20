-- PROPOSED - NOT APPLIED. Requires explicit approval before it is copied to
-- supabase/migrations or run anywhere other than a local/isolated database.
--
-- Supporting indexes for hot paths identified in
-- SLEEPY_API_DATABASE_SCALABILITY_AUDIT.md and SLEEPY_PERFORMANCE_OPTIMIZATION_REPORT.md.
--
-- Nothing is assumed missing: each index is created only when no valid index
-- on the same table already starts with the same columns (any name). Run
-- SLEEPY_PRODUCTION_DIAGNOSTICS.sql (section 01) first to see what exists.
--
-- Lock impact (measured locally, see SLEEPY_PERFORMANCE_PHASE2_REPORT.md):
--   * Recommended for production: the "CONCURRENTLY variant" at the bottom,
--     one statement at a time, outside a transaction. Writes continue while
--     each index builds. If one fails it leaves an INVALID index: drop it and
--     run that statement again (the inventory script lists invalid indexes).
--   * This transactional file blocks writes to each table until COMMIT. Its
--     order follows the order in which sleep writes take locks (sleep, then
--     sleep_breaks through the break trigger and cascades). The first version
--     indexed sleep_breaks before sleep and deadlocked with a concurrent sleep
--     write in a local test. lock_timeout makes it give up rather than hold
--     app writes in the lock queue; just run it again.
--
-- Rollback: 20261223090000_performance_indexes.rollback.sql (drops only the
-- index names created here).

begin;
set local lock_timeout = '5s';

-- create or replace + drop at the end: pg_temp lives as long as the
-- connection, and the SQL editor may reuse one.
create or replace function pg_temp.ensure_index(p_table text, p_columns text[], p_ddl text)
returns text language plpgsql as $$
declare existing text;
begin
  if to_regclass('public.' || p_table) is null then
    raise notice 'skip %: table not present', p_table;
    return null;
  end if;
  select ic.relname into existing
  from pg_index i
  join pg_class t on t.oid = i.indrelid
  join pg_namespace n on n.oid = t.relnamespace
  join pg_class ic on ic.oid = i.indexrelid
  where n.nspname = 'public' and t.relname = p_table and i.indisvalid
    and (select array_agg(a.attname::text order by k.ord)
         from unnest(i.indkey::int2[]) with ordinality k(attnum, ord)
         join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
         where k.ord <= cardinality(p_columns)) = p_columns
  limit 1;
  if existing is not null then
    raise notice 'skip %(%): covered by %', p_table, array_to_string(p_columns, ','), existing;
    return existing;
  end if;
  execute p_ddl;
  return null;
end $$;

-- Active sleep, last completed sleep, 35-day window, predecessor lookups.
select pg_temp.ensure_index('sleep', array['baby_id','starttime'],
  'create index sleep_baby_start_live_idx on public.sleep(baby_id, starttime, id) where deleted_at is null');

-- Last feed (Home, reminders), feeds since date.
select pg_temp.ensure_index('feed', array['baby_id','starttime'],
  'create index feed_baby_start_live_idx on public.feed(baby_id, starttime) where deleted_at is null');

-- invalidate_breaks (and ON DELETE CASCADE from sleep) look up breaks by
-- previous_id; today that is a sequential scan of every family's breaks.
select pg_temp.ensure_index('sleep_breaks', array['previous_id'],
  'create index sleep_breaks_previous_id_idx on public.sleep_breaks(previous_id)');
-- Per-baby reads (RLS, erasure, cascade from babies).
select pg_temp.ensure_index('sleep_breaks', array['baby_id'],
  'create index sleep_breaks_baby_id_idx on public.sleep_breaks(baby_id)');

-- RLS helpers resolve membership by auth.uid(); the primary key is
-- (household_id, user_id), which does not serve user_id lookups.
select pg_temp.ensure_index('household_members', array['user_id'],
  'create index household_members_user_id_idx on public.household_members(user_id)');

-- Feeding reminder subscriptions by user.
select pg_temp.ensure_index('push_subscriptions', array['user_id'],
  'create index push_subscriptions_user_id_idx on public.push_subscriptions(user_id)');

-- The reminder scheduler reads enabled settings only.
select pg_temp.ensure_index('notification_settings', array['baby_id','user_id'],
  'create index notification_settings_enabled_idx on public.notification_settings(baby_id, user_id) where feeding_reminder_enabled');

drop function pg_temp.ensure_index(text, text[], text);
commit;

-- CONCURRENTLY variant (run each line separately, outside a transaction, only
-- for indexes the inventory shows as missing):
--   create index concurrently if not exists sleep_baby_start_live_idx on public.sleep(baby_id, starttime, id) where deleted_at is null;
--   create index concurrently if not exists feed_baby_start_live_idx on public.feed(baby_id, starttime) where deleted_at is null;
--   create index concurrently if not exists sleep_breaks_previous_id_idx on public.sleep_breaks(previous_id);
--   create index concurrently if not exists sleep_breaks_baby_id_idx on public.sleep_breaks(baby_id);
--   create index concurrently if not exists household_members_user_id_idx on public.household_members(user_id);
--   create index concurrently if not exists push_subscriptions_user_id_idx on public.push_subscriptions(user_id);
--   create index concurrently if not exists notification_settings_enabled_idx on public.notification_settings(baby_id, user_id) where feeding_reminder_enabled;
