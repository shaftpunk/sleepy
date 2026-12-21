-- Temporary service-only quota and idempotency. Roll back independently.
begin;
create table private.notification_lab_runs (
  owner_id uuid references auth.users(id) on delete cascade,
  event_id uuid not null, started timestamptz not null default now(),
  primary key(owner_id,event_id)
);
revoke all on private.notification_lab_runs from public,anon,authenticated;
create function public.reserve_notification_test(p_user uuid,p_event uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,58));
  delete from private.notification_lab_runs where owner_id=p_user and started<now()-interval '1 day';
  if exists(select from private.notification_lab_runs where owner_id=p_user and started>now()-interval '5 seconds')
    then return false; end if;
  insert into private.notification_lab_runs values(p_user,p_event) on conflict do nothing;
  return found;
end $$;
revoke all on function public.reserve_notification_test(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_notification_test(uuid,uuid) to service_role;
commit;
