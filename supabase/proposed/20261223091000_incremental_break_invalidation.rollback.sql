-- PROPOSED ROLLBACK: restores private.invalidate_breaks() exactly as defined
-- in supabase/migrations/20261213090000_sleep_breaks.sql.
begin;
create or replace function private.invalidate_breaks() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.sleep_breaks b where (b.baby_id=new.baby_id or b.sleep_id=new.id or b.previous_id=new.id)
 and not exists(select from public.short_wakes w where w.sleep_id=b.sleep_id and w.previous_id=b.previous_id and w.baby_id=b.baby_id);
 return new;
end $$;
drop function if exists public.prune_invalid_breaks(integer);
commit;
