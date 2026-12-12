-- Private, read-only. Bind baby_id in psql. Use complete wake periods for
-- grouped measurements. An unlinked interruption has no inferred outcome.
with periods(days) as (values(7),(14),(30),(60)),
attempts as (
 select a.*,extract(epoch from ended_at-started_at)/60 minutes
 from public.settling_attempts a
 where baby_id=:'baby_id'::uuid and started_at>=now()-interval '60 days'
), totals as (
 select days,count(*) attempts,count(*) filter(where status='interrupted') interrupted,
 avg((status='interrupted')::int) filter(where status in ('success','interrupted')) interruption_rate,
 percentile_cont(.5) within group(order by minutes) filter(where status='success') typical_minutes
 from attempts cross join periods where started_at>=now()-days*interval '1 day' group by days
), episodes as (
 select a.baby_id,a.sleep_id,a.source_id,a.ended_at,min(i.started_at) first_start,
 count(*) attempt_count,sum(extract(epoch from i.ended_at-i.started_at)/60) active_minutes,
 extract(epoch from a.ended_at-min(i.started_at))/60 elapsed_minutes
 from attempts a join public.settling_attempts i on i.baby_id=a.baby_id and i.source_id=a.source_id
 and i.started_at<=a.started_at and (i.id=a.id or i.status='interrupted')
 where a.status='success'
 group by a.baby_id,a.sleep_id,a.source_id,a.ended_at
), grouped as (
 select days,count(*) linked_successes,count(*) filter(where attempt_count>1) multiple_attempts,
 avg(active_minutes) mean_active,avg(elapsed_minutes) mean_elapsed
 from episodes cross join periods where first_start>=now()-days*interval '1 day' group by days
), comparisons as (
 select days,o.checkpoint,o.production_version,o.experimental_version,m.model,count(*) paired_count,
 avg(extract(epoch from e.first_start-m.predicted)/60) first_start_minus_prediction,
 avg(extract(epoch from e.ended_at-m.predicted)/60) onset_minus_prediction
 from episodes e join public.prediction_outcomes o on o.baby_id=e.baby_id
 and o.outcome_id=e.sleep_id and o.source_sleep_id=e.source_id
 cross join periods cross join lateral (values ('production',o.production_at),('regression',o.regression_at)) m(model,predicted)
 where o.outcome_status='resolved' and o.captured_at<=e.first_start and m.predicted is not null
 and e.first_start>=now()-days*interval '1 day'
 group by days,o.checkpoint,o.production_version,o.experimental_version,m.model
)
select * from totals left join grouped using(days) left join comparisons using(days)
order by days,checkpoint,model;
