begin;
create table private.prediction_admins(user_id uuid primary key references auth.users on delete cascade);
revoke all on private.prediction_admins from public,anon,authenticated;
alter table private.prediction_admins enable row level security;

create function public.prediction_report() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select from private.prediction_admins where user_id=auth.uid()) then
   raise insufficient_privilege;
 end if;
 return (
 with recursive continuations as (
 select previous_id,sleep_id,endtime,baby_id from public.short_wakes where continued
 ), chains as (
 select previous_id root,sleep_id,endtime,baby_id from continuations
 union all
 select c.root,n.sleep_id,n.endtime,n.baby_id from chains c join continuations n
 on n.previous_id=c.sleep_id and n.baby_id=c.baby_id
 ), tails as (
 select * from chains c where not exists(select from continuations n where n.previous_id=c.sleep_id)
 ), enrolled as (
 select household_id,left(md5(household_id::text),10) h from public.prediction_pilot where enabled
 ), facts as (
 select h,left(md5(o.baby_id::text),10) b, left(md5(source_sleep_id::text),16) event,
 (wake_at at time zone coalesce(z.name,'UTC'))::date as day,
 (now() at time zone coalesce(z.name,'UTC'))::date today,
 timezone zone,checkpoint cp,previous_minutes duration,nap_position nap,
 production_version prod,experimental_version model,availability reason,
 elapsed_seconds/60 delay,outcome_status status, captured_at capture,o.created_at synced,
 production_at is not null hasp,regression_at is not null hasr,
 case when outcome_status='resolved' then extract(epoch from production_at-actual_at)/60 end p,
 case when outcome_status='resolved' then extract(epoch from regression_at-actual_at)/60 end r,
 case when outcome_status='resolved' then extract(epoch from actual_at-wake_at)/60 end gap,
 case when outcome_status='resolved' then actual_at between lower50 and upper50 end hit50,
 case when outcome_status='resolved' then actual_at between lower80 and upper80 end hit80,
 extract(epoch from upper50-lower50)/60 width50,extract(epoch from upper80-lower80)/60 width80,
 case when outcome_status='resolved' then extract(epoch from production_at-
   case when w.continued then next_episode.at else actual_at end)/60 end distinct_error,
 w.continued, coalesce(w.continued,false) and not exists(select from public.short_wakes prev
 where prev.sleep_id=o.source_sleep_id and prev.continued) first_break,
 a.stops,a.active,a.success,a.lead,a.span,a.hour
 from public.prediction_outcomes o join enrolled e using(household_id)
 join public.baby_households bh on bh.household_id=o.household_id and bh.baby_id=o.baby_id
 left join pg_catalog.pg_timezone_names z on z.name=o.timezone
 left join public.short_wakes w on w.sleep_id=o.outcome_id and w.previous_id=o.source_sleep_id
 left join tails t on t.root=o.source_sleep_id and t.baby_id=o.baby_id
 left join lateral (
 select min(s.starttime) at from public.sleep s where s.baby_id=t.baby_id
 and s.deleted_at is null and s.starttime>=t.endtime
 ) next_episode on true
 left join lateral (
 select count(*) filter(where status='interrupted') stops,
 sum(extract(epoch from ended_at-started_at)/60) active,
 max(extract(epoch from ended_at-started_at)/60) filter(where sleep_id=o.outcome_id) success,
 extract(epoch from min(started_at)-o.production_at)/60 lead,
 extract(epoch from o.actual_at-min(started_at))/60 span,
 extract(hour from min(started_at) at time zone coalesce(z.name,'UTC')) as hour
 from public.settling_attempts s where s.baby_id=o.baby_id and s.source_id=o.source_sleep_id
 and s.status in ('success','interrupted') and s.started_at>=o.wake_at and s.ended_at<=o.actual_at
 and o.outcome_status='resolved'
 ) a on true
 )
 select jsonb_build_object('homes',coalesce((select jsonb_agg(h) from enrolled),'[]'),
 'rows',coalesce((select jsonb_agg(f) from facts f),'[]'))
 );
end $$;
revoke all on function public.prediction_report from public,anon;
grant execute on function public.prediction_report to authenticated;
commit;
