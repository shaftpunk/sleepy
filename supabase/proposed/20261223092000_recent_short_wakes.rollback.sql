-- PROPOSED ROLLBACK for 20261223092000_recent_short_wakes.sql.
-- Clients fall back to public.short_wakes automatically when the function is absent.
begin;
drop function if exists public.recent_short_wakes(uuid, timestamptz);
commit;
