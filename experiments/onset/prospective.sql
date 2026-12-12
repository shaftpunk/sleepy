-- Read only. Run with an authorized session, bind the one enrolled baby below.
with base as (
 select o.*, extract(epoch from actual_at-production_at)/60 a,
 extract(epoch from actual_at-regression_at)/60 b
 from public.prediction_outcomes o
 where baby_id = :'baby_id'::uuid
 and captured_at >= now()-interval '60 days'
), groups as (
 select *, case when not previous_nap or previous_nap is null then 'other'
 when previous_minutes<30 then 'short' else 'normal_or_long' end prior
 from base cross join (values(7),(14),(30),(60)) d(days)
 where captured_at>=now()-days*interval '1 day'
), scored as (
 select g.*, m.*, slice from groups g
 cross join lateral (values ('production',a),('regression',b),
 ('paired_A',case when b is not null then a end),('paired_B',case when a is not null then b end)) m(model,err)
 cross join lateral (values ('all'),('nap_'||coalesce(nap_position::text,'unknown')),('prior_'||prior),
 ('delay_'||case when checkpoint=0 and elapsed_seconds>=60 then 'late' else 'timely' end)) s(slice)
)
select days,checkpoint,production_version,experimental_version,slice,model,outcome_status,
 count(*) observed,count(original_error) available, count(original_error)::float/count(*) coverage,
 count(err) filter(where outcome_status='resolved') scored_n,
 avg(abs(err)) mae,percentile_cont(.5) within group(order by abs(err)) median_ae,
 percentile_cont(.9) within group(order by abs(err)) p90,avg(err) bias,
 avg((abs(err)<=5)::int) within5,avg((abs(err)<=10)::int) within10,
 avg((abs(err)<=15)::int) within15,avg((abs(err)<=20)::int) within20,avg((abs(err)<=30)::int) within30,
 avg(abs(b)-abs(a)) paired_delta,
 count(lower50) intervals,avg((actual_at between lower50 and upper50)::int) hit50,
 avg((actual_at between lower80 and upper80)::int) hit80,
 avg(extract(epoch from upper50-lower50)/60) width50,avg(extract(epoch from upper80-lower80)/60) width80
from (select days,checkpoint,production_version,experimental_version,slice,model,outcome_status,
 err original_error,case when outcome_status='resolved' then err end err,
 case when outcome_status='resolved' then a end a,b,actual_at,
 case when outcome_status='resolved' then lower50 end lower50,
 case when outcome_status='resolved' then upper50 end upper50,
 case when outcome_status='resolved' then lower80 end lower80,
 case when outcome_status='resolved' then upper80 end upper80 from scored) eligible
group by days,checkpoint,production_version,experimental_version,slice,model,outcome_status
order by days,checkpoint,slice,model,outcome_status;
