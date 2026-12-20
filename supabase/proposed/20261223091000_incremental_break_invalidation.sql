-- PROPOSED - NOT APPLIED. Requires explicit approval.
--
-- Problem: private.invalidate_breaks() runs after every sleep insert and every
-- update of baby_id/starttime/endtime/deleted_at. Its predicate
--   b.baby_id=new.baby_id or b.sleep_id=new.id or b.previous_id=new.id
-- is an OR across three columns, and for each matching break it re-evaluates
-- public.short_wakes, a lag() window over the baby's entire history. The plan
-- is a sequential scan of sleep_breaks for every family, so each sleep write
-- got slower as the whole service grew (local benchmark: 22 ms with 10 other
-- babies, 721 ms with 400; see the report).
--
-- Change: only breaks that this row change can invalidate are examined:
--   * breaks in which the changed row is the later or the earlier sleep
--     (old and new id), and
--   * the break of the row's new successor (a row moved or inserted between
--     a confirmed pair breaks that pair).
-- Breaks depend only on the rows of their own baby, never on the time of day,
-- so every other break is unaffected by this statement; the previous version
-- deleted nothing else either (verified by the differential test
-- tests/proposed-db.test.cjs against the original trigger).
-- Each candidate is validated with indexed lookups of the two rows and of "a
-- row in between" instead of reading the short_wakes window. The validity rule
-- is exactly the view's: same baby, both rows live, adjacent in
-- (starttime, id) order, onset >= wake, onset < wake + 20 min, began < wake.
--
-- Same name, signature, owner, SECURITY DEFINER and search_path; the trigger
-- definition is unchanged. RLS and grants are not touched.
--
-- Concurrency: when two transactions overlap, neither trigger sees the
-- other's uncommitted row, so a pair can be invalidated jointly by two edits
-- that are each harmless alone (e.g. one device moves the earlier sleep, the
-- other moves the later one). Today's trigger has the same race; it later
-- removes such a break on the next write for the same baby, because it
-- re-checks all of the baby's breaks. The proposed trigger only re-checks
-- breaks around the changed row, so such a break can stay. It is never
-- shown: public.short_wakes only returns breaks whose gap is currently
-- valid. public.prune_invalid_breaks() below removes them (service_role only;
-- e.g. daily, off-peak). p_limit caps deletions per call, not the scan: a
-- full call read 270 k breaks in 3.7-8.5 s locally. See tests/proposed-postgres.test.cjs.
-- Rollback: 20261223091000_incremental_break_invalidation.rollback.sql.

begin;

create or replace function private.invalidate_breaks() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  old_id uuid;
  successor uuid;
begin
  if tg_op = 'UPDATE' then
    old_id := old.id;
  end if;
  if new.deleted_at is null and new.starttime is not null then
    select s.id into successor
    from public.sleep s
    where s.baby_id = new.baby_id and s.deleted_at is null and s.starttime is not null
      and (s.starttime, s.id) > (new.starttime, new.id)
    order by s.starttime, s.id
    limit 1;
  end if;

  delete from public.sleep_breaks b
  where (b.sleep_id in (new.id, old_id, successor) or b.previous_id in (new.id, old_id))
    and not exists (
      select 1
      from public.sleep c
      join public.sleep p on p.id = b.previous_id
      where c.id = b.sleep_id
        and c.baby_id = b.baby_id and p.baby_id = b.baby_id
        and c.deleted_at is null and p.deleted_at is null
        and c.starttime is not null and p.starttime is not null
        and (p.starttime, p.id) < (c.starttime, c.id)
        and c.starttime >= p.endtime
        and c.starttime < p.endtime + interval '20 minutes'
        and p.starttime < p.endtime
        and not exists (
          select 1 from public.sleep r
          where r.baby_id = b.baby_id and r.deleted_at is null and r.starttime is not null
            and (r.starttime, r.id) > (p.starttime, p.id)
            and (r.starttime, r.id) < (c.starttime, c.id)
        )
    );
  return new;
end $$;


create function public.prune_invalid_breaks(p_limit integer default 5000)
returns integer language plpgsql volatile security definer set search_path='' as $$
declare removed integer;
begin
  with stale as (
    select b.sleep_id from public.sleep_breaks b
    where not exists (
      select 1
      from public.sleep c
      join public.sleep p on p.id = b.previous_id
      where c.id = b.sleep_id
        and c.baby_id = b.baby_id and p.baby_id = b.baby_id
        and c.deleted_at is null and p.deleted_at is null
        and c.starttime is not null and p.starttime is not null
        and (p.starttime, p.id) < (c.starttime, c.id)
        and c.starttime >= p.endtime
        and c.starttime < p.endtime + interval '20 minutes'
        and p.starttime < p.endtime
        and not exists (
          select 1 from public.sleep r
          where r.baby_id = b.baby_id and r.deleted_at is null and r.starttime is not null
            and (r.starttime, r.id) > (p.starttime, p.id)
            and (r.starttime, r.id) < (c.starttime, c.id)
        )
    )
    limit greatest(1, least(p_limit, 50000))
  )
  delete from public.sleep_breaks b using stale where b.sleep_id = stale.sleep_id;
  get diagnostics removed = row_count;
  return removed;
end $$;
revoke all on function public.prune_invalid_breaks(integer) from public, anon, authenticated;
grant execute on function public.prune_invalid_breaks(integer) to service_role;

commit;
