-- PROPOSED - NOT APPLIED. Requires explicit approval.
--
-- public.short_wakes computes lag() over a baby's entire sleep history on
-- every read; an onset filter cannot be pushed below the window, so a read of
-- "the last three days" still processes every sleep since birth (local
-- benchmark: 7 ms at 30 days of history, 140 ms at two years).
--
-- recent_short_wakes(p_baby, p_since) returns exactly the rows of
--   select * from public.short_wakes where baby_id = p_baby and onset >= p_since
-- reading only the sleeps since p_since plus one indexed predecessor lookup
-- per sleep.
--
-- SECURITY INVOKER (the default): the caller's RLS applies to public.sleep and
-- public.sleep_breaks exactly as it does through the security_invoker view.
-- The app calls it when present and falls back to the view otherwise
-- (src/services/shortWakesService.ts), so it can be applied independently.
-- Rollback: 20261223092000_recent_short_wakes.rollback.sql.

begin;

create function public.recent_short_wakes(p_baby uuid, p_since timestamptz)
returns table (baby_id uuid, sleep_id uuid, onset timestamptz, endtime timestamptz,
  previous_id uuid, wake timestamptz, began timestamptz, continued boolean, revision uuid)
language sql stable set search_path='' as $$
  select c.baby_id, c.id, c.starttime, c.endtime, p.id, p.endtime, p.starttime, b.continued, b.revision
  from public.sleep c
  cross join lateral (
    select r.id, r.starttime, r.endtime
    from public.sleep r
    where r.baby_id = c.baby_id and r.deleted_at is null and r.starttime is not null
      and (r.starttime, r.id) < (c.starttime, c.id)
    order by r.starttime desc, r.id desc
    limit 1
  ) p
  left join public.sleep_breaks b on b.baby_id = c.baby_id and b.sleep_id = c.id and b.previous_id = p.id
  where c.baby_id = p_baby and c.deleted_at is null and c.starttime >= p_since
    and c.starttime >= p.endtime and c.starttime < p.endtime + interval '20 minutes' and p.starttime < p.endtime
$$;

revoke all on function public.recent_short_wakes(uuid, timestamptz) from public, anon;
grant execute on function public.recent_short_wakes(uuid, timestamptz) to authenticated;

commit;
