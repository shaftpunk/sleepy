-- Operator rollback after retiring all settling clients. Keep data for review.
begin;
revoke execute on function public.settle(uuid,uuid,text,timestamptz,uuid,uuid,uuid) from authenticated;
revoke select on public.settling_attempts from authenticated;
drop trigger settling_sleep_change on public.sleep;
-- Remove inbound sleep FKs to ensure later legacy deletes cannot violate
-- the success constraint in the retained, read-only archive.
alter table public.settling_attempts
  drop constraint settling_attempts_sleep_id_fkey,
  drop constraint settling_attempts_source_id_fkey;
commit;
