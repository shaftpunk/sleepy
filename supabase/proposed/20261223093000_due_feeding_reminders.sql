-- PROPOSED - NOT APPLIED. Requires explicit approval, together with the
-- proposed Edge Function in supabase/proposed/functions/check-feeding-reminders.
--
-- Today the scheduler loads every enabled reminder setting and, one setting at
-- a time, calls feeding_reminder_member and reads the latest feed: 1 + 2N
-- sequential round trips per run, for every user, whether or not anything is
-- due. It also has no protection against overlapping or retried runs: two
-- runs that read the same settings before either records a delivery both send.
--
-- 1. public.due_feeding_reminders(p_now, p_limit): only the settings that are
--    due now, in one query:
--      * enabled, with a baby and a user,
--      * the user is still a member of a household linked to the baby
--        (same rule as public.feeding_reminder_member),
--      * the baby's latest live feed (same ordering the function used:
--        starttime desc) is not the one already notified for, and
--      * coalesce(endtime, starttime) + reminder minutes <= p_now
--        (a null minutes value behaved as 0 in the function; kept).
--    Reminders are never disabled or skipped for users who have not opened the
--    app recently.
--
-- 2. Exactly-once claiming per (setting, feed):
--    public.claim_feeding_reminders(...) atomically records a claim with a
--    fresh token for each due reminder. A concurrent or later run cannot claim
--    the same (setting, feed) while the claim is live, so overlapping or
--    retried executions do not send twice.
--    public.complete_feeding_reminder(...) either records the delivery (and
--    sets last_feeding_notification_for, as today) or, when nothing was
--    delivered, releases the claim so the next run retries (as today).
--    A run that dies after claiming leaves a claim that expires after the
--    lease (default 15 min, longer than an Edge Function can run); only then
--    can another run retry it. The one remaining duplicate case is a run that
--    dies after delivering but before recording the delivery: that reminder is
--    retried once after the lease (documented in the phase 2 report).
--
-- private.feeding_reminder_claims holds only operational UUIDs and timestamps,
-- is not exposed through the API (private schema, RLS on, no grants) and
-- claims older than 7 days are removed by the claim function.
--
-- All functions: service_role only.
-- Rollback: 20261223093000_due_feeding_reminders.rollback.sql.

begin;

create function public.due_feeding_reminders(p_now timestamptz default now(), p_limit integer default 1000)
returns table (setting_id uuid, user_id uuid, baby_id uuid, feed_id uuid)
language sql stable security definer set search_path='' as $$
  select s.id, s.user_id, s.baby_id, f.id
  from public.notification_settings s
  cross join lateral (
    select feed.id, feed.starttime, feed.endtime
    from public.feed feed
    where feed.baby_id = s.baby_id and feed.deleted_at is null
    order by feed.starttime desc
    limit 1
  ) f
  where s.feeding_reminder_enabled
    and s.baby_id is not null and s.user_id is not null
    and s.last_feeding_notification_for is distinct from f.id
    and coalesce(f.endtime, f.starttime) + make_interval(mins => coalesce(s.feeding_reminder_minutes, 0)) <= p_now
    and exists (
      select 1 from public.household_members m
      join public.baby_households bh using (household_id)
      where m.user_id = s.user_id and bh.baby_id = s.baby_id
    )
  order by coalesce(f.endtime, f.starttime)
  limit greatest(1, least(p_limit, 5000))
$$;

create table private.feeding_reminder_claims (
  setting_id uuid not null,
  feed_id uuid not null,
  token uuid not null,
  claimed_at timestamptz not null,
  completed_at timestamptz,
  primary key (setting_id, feed_id)
);
create index feeding_reminder_claims_claimed_at on private.feeding_reminder_claims (claimed_at);
alter table private.feeding_reminder_claims enable row level security;
revoke all on private.feeding_reminder_claims from public, anon, authenticated;

create function public.claim_feeding_reminders(p_now timestamptz default now(), p_limit integer default 1000,
  p_lease interval default interval '15 minutes')
returns table (setting_id uuid, user_id uuid, baby_id uuid, feed_id uuid, token uuid)
language plpgsql volatile security definer set search_path='' as $$
begin
  delete from private.feeding_reminder_claims c where c.claimed_at < p_now - interval '7 days';
  return query
  with due as (
    select d.setting_id, d.user_id, d.baby_id, d.feed_id from public.due_feeding_reminders(p_now, p_limit) d
  ), claimed as (
    insert into private.feeding_reminder_claims as c (setting_id, feed_id, token, claimed_at)
    select due.setting_id, due.feed_id, gen_random_uuid(), p_now from due
    on conflict on constraint feeding_reminder_claims_pkey do update
      set token = excluded.token, claimed_at = excluded.claimed_at
      where c.completed_at is null and c.claimed_at < p_now - p_lease
    returning c.setting_id, c.feed_id, c.token
  )
  select due.setting_id, due.user_id, due.baby_id, due.feed_id, claimed.token
  from claimed join due on due.setting_id = claimed.setting_id and due.feed_id = claimed.feed_id;
end $$;

create function public.complete_feeding_reminder(p_setting uuid, p_feed uuid, p_token uuid, p_delivered boolean)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if p_delivered then
    update private.feeding_reminder_claims c set completed_at = now()
    where c.setting_id = p_setting and c.feed_id = p_feed and c.token = p_token and c.completed_at is null;
    if not found then return false; end if;
    update public.notification_settings s
    set last_feeding_notification_for = p_feed, updated_at = now()
    where s.id = p_setting;
    return true;
  end if;
  -- Nothing delivered: release so the next run retries, as the current function does.
  delete from private.feeding_reminder_claims c
  where c.setting_id = p_setting and c.feed_id = p_feed and c.token = p_token and c.completed_at is null;
  return found;
end $$;

revoke all on function public.due_feeding_reminders(timestamptz, integer) from public, anon, authenticated;
revoke all on function public.claim_feeding_reminders(timestamptz, integer, interval) from public, anon, authenticated;
revoke all on function public.complete_feeding_reminder(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.due_feeding_reminders(timestamptz, integer) to service_role;
grant execute on function public.claim_feeding_reminders(timestamptz, integer, interval) to service_role;
grant execute on function public.complete_feeding_reminder(uuid, uuid, uuid, boolean) to service_role;

commit;
