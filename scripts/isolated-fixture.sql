-- TEST PROJECT ONLY. Never install as a migration. One transaction, fresh schema only.
begin;
do $$ begin
  if exists(select from public.households) or exists(select from public.babies)
    or exists(select from public.sleep) or (select count(*) from auth.users) <> 4
    then raise exception 'Expected empty isolated project with four synthetic users'; end if;
end $$;
-- Recheck at build time and before writes by the authenticated test runner.
create function public.sleepy_test_marker() returns text language sql stable security invoker set search_path=''
as $marker$
  select 'sleepy-isolated-v2'::text where not exists (
    select from pg_trigger tr join pg_proc f on f.oid=tr.tgfoid
    join pg_class r on r.oid=tr.tgrelid join pg_namespace n on n.oid=r.relnamespace
    where n.nspname in ('public','private','auth') and not tr.tgisinternal and tr.tgenabled <> 'D'
      and (tr.tgname='sleep_notify_event' or f.proname='http_request'
           or f.prosrc ~* '(http_(post|get|delete|request)|https?://|net[.]http|vault[.])')
  )
$marker$;
revoke all on function public.sleepy_test_marker() from public;
grant execute on function public.sleepy_test_marker() to anon,authenticated;
do $$
declare
  a uuid; b uuid; c uuid; v uuid;
  h uuid; other_h uuid; child uuid; sparse uuid; other_child uuid;
  result jsonb; invitation jsonb; prior uuid := gen_random_uuid();
  nap uuid := gen_random_uuid(); t timestamptz; day_no integer;
begin
  select id into strict a from auth.users where email='sleepy-a@example.com';
  select id into strict b from auth.users where email='sleepy-b@example.com';
  select id into strict c from auth.users where email='sleepy-care@example.com';
  select id into strict v from auth.users where email='sleepy-view@example.com';
  -- The legacy notification migration embeds the live webhook URL.
  -- Keep the trigger definition but block delivery BEFORE inserting any fixture.
  if exists(select from pg_trigger where tgrelid='public.sleep'::regclass and tgname='sleep_notify_event') then
    alter table public.sleep disable trigger sleep_notify_event;
  end if;
  if public.sleepy_test_marker() is null then
    raise exception 'Review outbound triggers before seeding';
  end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  result := public.create_household_with_baby('Synthetic A','Clover',current_date-215);
  h := (result->>'household_id')::uuid;
  child := (result->>'baby_id')::uuid;
  sparse := (public.create_baby_for_household(h,'Mint',current_date-75)->>'id')::uuid;
  invitation := public.create_household_invitation(h,'caregiver',24);
  perform set_config('request.jwt.claim.sub',c::text,true);
  perform public.accept_household_invitation(invitation->>'token');
  perform set_config('request.jwt.claim.sub',a::text,true);
  invitation := public.create_household_invitation(h,'viewer',24);
  perform set_config('request.jwt.claim.sub',v::text,true);
  perform public.accept_household_invitation(invitation->>'token');
  perform set_config('request.jwt.claim.sub',b::text,true);
  result := public.create_household_with_baby('Synthetic B','Sage',current_date-350);
  other_h := (result->>'household_id')::uuid;
  other_child := (result->>'baby_id')::uuid;
  t := ((now() at time zone 'Europe/Oslo')::date - 1 + time '10:00') at time zone 'Europe/Oslo';
  insert into public.sleep(id,baby_id,sleep_type,starttime,endtime,durationminutes,created_by_user_id,updated_by_user_id)
    values(gen_random_uuid(),other_child,'sleep',t,t+interval '1 hour',60,b,b);
  perform set_config('request.jwt.claim.sub',a::text,true);
  for day_no in 1..21 loop
    insert into public.sleep(id,baby_id,sleep_type,starttime,endtime,durationminutes,created_by_user_id,updated_by_user_id)
    select gen_random_uuid(),child,'sleep',onset,onset+mins*interval '1 minute',mins,a,a
    from (values (0,40+day_no%12),(260,60+day_no%15),(570,625+day_no%20)) as naps(offset_min,mins)
    cross join lateral (select (((t at time zone 'Europe/Oslo')-day_no*interval '1 day'
      +(offset_min+day_no%9)*interval '1 minute') at time zone 'Europe/Oslo') as onset) times;
  end loop;
  insert into public.sleep(id,baby_id,sleep_type,starttime,endtime,durationminutes,created_by_user_id,updated_by_user_id)
    values(prior,child,'sleep',t,t+interval '35 minutes',35,a,a),
    (gen_random_uuid(),sparse,'sleep',t,t+interval '20 minutes',20,a,a);
  perform public.settle(child,nap,'start',t+interval '37 minutes',nap,null,a);
  perform public.settle(child,nap,'finish',t+interval '43 minutes',gen_random_uuid(),nap,a);
  update public.sleep set endtime=t+interval '75 minutes',durationminutes=32 where id=nap;
  perform public.confirm_break(child,nap,prior,true,null,gen_random_uuid(),a);
  insert into public.sleep_sound_events(sleep_id,baby_id,started_at,ended_at,avg_level,max_level)
    values(prior,child,t+interval '5 minutes',t+interval '6 minutes',0.2,0.5);
  insert into public.diaper_changes(baby_id,type,changed_at) values(child,'wet',t);
  insert into private.household_access_grants(household_id,source,environment,status,valid_from,valid_until,issued_by,provenance)
    values(h,'beta','production','active',now()-interval '1 day',now()+interval '90 days','isolated-fixture','{"reason":"synthetic test"}');
  insert into public.prediction_pilot(household_id,enabled) values(h,true);
  if public.resolve_household_entitlements(h)->>'tier' is distinct from 'plus' then raise exception 'expected Plus'; end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  if public.resolve_household_entitlements(other_h)->>'tier' is distinct from 'free' then raise exception 'expected Free'; end if;
end $$;
notify pgrst, 'reload schema';
commit;
