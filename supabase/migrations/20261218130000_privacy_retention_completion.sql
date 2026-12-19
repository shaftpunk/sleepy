begin;

alter table private.privacy_retention_holds
  drop constraint privacy_retention_holds_category_check,
  add constraint privacy_retention_holds_category_check check (category in (
    'invitations','sound_events','prediction_observations','rights_cases',
    'soft_deleted_sleep','soft_deleted_feed','stale_web_push','stale_native_push','expired_live_activity'
  ));

create table private.privacy_retention_audit (
  run_id uuid not null,
  executed_at timestamptz not null default now(),
  category text not null,
  affected bigint not null check (affected>=0),
  primary key (run_id,category)
);
alter table private.privacy_retention_audit enable row level security;
revoke all on private.privacy_retention_audit from public,anon,authenticated,service_role;

alter function private.run_privacy_retention(boolean) rename to run_base_privacy_retention;
create function private.run_privacy_retention(
  p_apply boolean default false, p_include_devices boolean default false
) returns table(category text, affected bigint)
language plpgsql security invoker set search_path='' as $$
declare item record; run uuid:=gen_random_uuid();
begin
  if current_user <> 'postgres' or auth.uid() is not null then raise insufficient_privilege; end if;

  if p_apply is true then
    -- Bound lock waits at the caller. Prevent a new hold or retained history
    -- reference racing the eligibility checks during a purge transaction.
    lock table private.privacy_retention_holds in share mode;
    lock table public.sleep,public.feed,public.sleep_breaks,public.settling_attempts,
      public.live_activity_tokens,public.notification_settings in share row exclusive mode;
  end if;

  for category,affected in select b.category,b.affected from private.run_base_privacy_retention(p_apply) b
  loop
    if p_apply is true then insert into private.privacy_retention_audit(run_id,category,affected)
      values(run,category,affected); end if;
    return next;
  end loop;

  for item in select * from (values
    ('soft_deleted_sleep','public.sleep', $sleep$
      target.deleted_at <= now()-interval '30 days'
      and not exists(select 1 from public.sleep_sound_events e where e.sleep_id=target.id)
      and not exists(select 1 from public.prediction_observations o where o.source_sleep_id=target.id)
      and not exists(select 1 from public.sleep_breaks b where target.id in (b.sleep_id,b.previous_id))
      and not exists(select 1 from public.settling_attempts s where target.id in (s.sleep_id,s.source_id))
      -- Never cascade through an activity hold or the separate device opt-in.
      and not exists(select 1 from public.live_activity_tokens l where l.sleep_id=target.id)
    $sleep$,false),
    ('soft_deleted_feed','public.feed', $feed$
      target.deleted_at <= now()-interval '30 days'
      and not exists(select 1 from public.notification_settings n where n.last_feeding_notification_for=target.id)
    $feed$,false),
    ('stale_web_push','public.push_subscriptions', $web$
      target.updated_at < now()-interval '90 days'
    $web$,true),
    ('stale_native_push','public.native_push_tokens', $native$
      target.last_seen_at < now()-interval '90 days'
      and not exists(select 1 from public.live_activity_tokens l where l.installation_id=target.installation_id)
    $native$,true),
    ('expired_live_activity','public.live_activity_tokens', $activity$
      target.expires_at <= now()
    $activity$,true)
  ) as rules(name,relation,predicate,device)
  loop
    category:=item.name;
    if exists(select 1 from private.privacy_retention_holds h where h.category=item.name) then
      affected:=0;
    elsif p_apply is true and (not item.device or p_include_devices is true) then
      execute format('delete from %s as target where %s',item.relation,item.predicate);
      get diagnostics affected=row_count;
    elsif p_apply is true then
      affected:=0; -- Device pruning requires its own explicit opt-in.
    else
      execute format('select count(*) from %s as target where %s',item.relation,item.predicate) into affected;
    end if;
    if p_apply is true then insert into private.privacy_retention_audit(run_id,category,affected)
      values(run,category,affected); end if;
    return next;
  end loop;
end $$;
revoke all on function private.run_privacy_retention(boolean,boolean) from public,anon,authenticated,service_role;
commit;
