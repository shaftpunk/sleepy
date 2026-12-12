-- Run with psql -v admin_id=AUTH_USER_UUID -f docs/activate-predictions.sql
-- Requires the original prediction and settling migrations. No enrollment changes.
\set ON_ERROR_STOP on
select exists(select from information_schema.columns where table_schema='public'
 and table_name='prediction_pilot' and column_name='singleton') as legacy \gset
\if :legacy
\ir ../supabase/migrations/20261212110000_prediction_multi_household.sql
\endif
select to_regclass('public.sleep_breaks') is null as need_breaks \gset
\if :need_breaks
\ir ../supabase/migrations/20261213090000_sleep_breaks.sql
\endif
select to_regprocedure('public.prediction_report()') is null as need_admin \gset
\if :need_admin
\ir ../supabase/migrations/20261213100000_prediction_admin.sql
\endif
insert into private.prediction_admins(user_id) values (:'admin_id'::uuid) on conflict do nothing;
-- Revoke with DELETE FROM private.prediction_admins WHERE user_id=:'admin_id'::uuid;
