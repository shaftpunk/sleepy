-- Read-only. Compare with an isolated reconstruction BEFORE the Phase 1 migrations.
with objects as (
  select oid,relname from pg_class where relnamespace in ('private'::regnamespace,'public'::regnamespace)
    and relname in ('prediction_observations','prediction_pilot','prediction_admins','prediction_outcomes','short_wakes','settling_attempts','sleep_breaks')
), definitions as (
  select relname,'column' kind,attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull||':'||coalesce(pg_get_expr(adbin,adrelid),'') def
    from objects o join pg_attribute on attrelid=o.oid left join pg_attrdef on adrelid=attrelid and adnum=attnum
    where attnum>0 and not attisdropped
  union all select relname,'constraint',pg_get_constraintdef(c.oid) from objects o join pg_constraint c on conrelid=o.oid where contype<>'n'
  union all select relname,'index',pg_get_indexdef(indexrelid) from objects o join pg_index on indrelid=o.oid
  union all select relname,'policy',policyname||cmd||roles::text||permissive||coalesce(qual,'')||coalesce(with_check,'') from objects join pg_policies on tablename=relname
  union all select relname,'view',pg_get_viewdef(oid) from objects where relname in ('short_wakes','prediction_outcomes')
  union all select tgname,'trigger',pg_get_triggerdef(oid) from pg_trigger where tgrelid='public.sleep'::regclass and tgname in ('validate_breaks','settling_sleep_change')
)
select relname,kind,count(*) n,md5(string_agg(def,'|' order by md5(def))) fingerprint
from definitions group by relname,kind order by relname,kind;
