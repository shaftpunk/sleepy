begin;
-- One operator-enrolled household at a time. No client can self-enrol.
create table public.prediction_pilot (
 singleton boolean primary key default true check(singleton),
 household_id uuid not null references public.households(id) on delete cascade,
 enabled boolean not null default false,
 unique(household_id)
);
alter table public.prediction_pilot enable row level security;
revoke all on public.prediction_pilot from public, anon, authenticated;
grant select on public.prediction_pilot to authenticated;
create policy pilot_member on public.prediction_pilot for select to authenticated using
 (enabled and exists(select 1 from public.household_members m where m.household_id=prediction_pilot.household_id
 and m.user_id=auth.uid() and m.role in ('owner','parent','caregiver')));

create table public.prediction_observations (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.prediction_pilot(household_id) on delete cascade,
 baby_id uuid not null references public.babies(id) on delete cascade,
 source_sleep_id uuid not null references public.sleep(id) on delete cascade,
 source_start timestamptz not null,
 wake_at timestamptz not null,
 captured_at timestamptz not null,
 elapsed_seconds numeric generated always as (extract(epoch from captured_at-wake_at)) stored,
 checkpoint smallint not null check(checkpoint in (0,30,60,90,120)),
 timezone text not null check(length(timezone) between 1 and 80),
 production_at timestamptz,
 regression_at timestamptz,
 interval_anchor timestamptz,
 lower50 timestamptz, upper50 timestamptz, lower80 timestamptz, upper80 timestamptz,
 previous_minutes double precision not null check(previous_minutes>0),
 previous_nap boolean,
 nap_position smallint check(nap_position between 1 and 4),
 effective_days double precision,
 training_count integer, residual_count integer,
 availability text not null check(length(availability)<=120),
 production_version text not null check(length(production_version)<=64),
 experimental_version text not null check(length(experimental_version)<=64),
 created_at timestamptz not null default now(),
 unique(baby_id,source_sleep_id,checkpoint),
 check(source_start<wake_at and captured_at>=wake_at+checkpoint*interval '1 minute'
 and (checkpoint=0 or captured_at<wake_at+(checkpoint+1)*interval '1 minute')),
 check(num_nonnulls(lower50,upper50,lower80,upper80)=0 or
 (num_nonnulls(lower50,upper50,lower80,upper80)=4 and captured_at<=lower80 and lower80<=lower50 and lower50<=upper50 and upper50<=upper80))
);
create index prediction_history on public.prediction_observations(baby_id,captured_at);
alter table public.prediction_observations enable row level security;
revoke all on public.prediction_observations from public, anon, authenticated;
grant select,insert on public.prediction_observations to authenticated;
create policy pilot_scope on public.prediction_observations for all to authenticated using (
 private.has_baby_role(baby_id,array['owner','parent','caregiver'])
 and exists(select 1 from public.prediction_pilot p join public.baby_households bh using(household_id)
 where p.enabled and bh.baby_id=prediction_observations.baby_id and p.household_id=prediction_observations.household_id)
 and exists(select 1 from public.sleep s where s.id=source_sleep_id and s.baby_id=prediction_observations.baby_id)
);
-- Read-time revisions, no triggers or writes on the registration path.
create view public.prediction_outcomes with (security_invoker=true) as
select o.*, n.id outcome_id,n.starttime actual_at,n.updated_at outcome_updated_at,
 case when s.deleted_at is not null then 'source_deleted'
 when s.starttime is distinct from o.source_start or s.endtime is distinct from o.wake_at then 'source_edited'
 when exists(select 1 from public.sleep z where z.baby_id=o.baby_id and z.id<>s.id and z.deleted_at is null
   and z.starttime<o.wake_at and (z.endtime is null or z.endtime>s.starttime)) then 'overlap'
 when n.id is null then case when d.at is null then 'pending' else 'outcome_deleted' end
 when n.starttime<=o.captured_at then 'captured_too_late'
 when d.at<=n.starttime then 'deleted_intervening'
 when exists(select 1 from public.sleep z where z.baby_id=o.baby_id and z.deleted_at is null and z.id<>n.id
   and z.starttime>=n.starttime and (n.endtime is null or z.starttime<n.endtime)) then 'ambiguous'
 else 'resolved' end outcome_status
from public.prediction_observations o join public.sleep s on s.id=o.source_sleep_id and s.baby_id=o.baby_id
left join lateral (select x.* from public.sleep x where x.baby_id=o.baby_id and x.deleted_at is null
 and x.starttime>=o.wake_at order by x.starttime,x.id limit 1) n on true
left join lateral (select min(x.starttime) at from public.sleep x where x.baby_id=o.baby_id
 and x.deleted_at is not null and x.starttime>=o.wake_at) d on true;
revoke all on public.prediction_outcomes from public,anon,authenticated;
grant select on public.prediction_outcomes to authenticated;
commit;
