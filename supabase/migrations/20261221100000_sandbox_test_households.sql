begin;

-- Operator-only acceptance testing of the Apple sandbox -> RevenueCat -> Supabase -> Plus
-- path on the production backend, for explicitly approved test households only.
--
-- Verified sandbox funding (written only by revenuecat_apply after RevenueCat and Apple
-- verification) may count as Plus for a household only while ALL of these hold:
--   * an unexpired row here (explicit approval, reason, mandatory expiry <= 30 days);
--   * an unexpired household enforcement override (private.plus_enforcement_overrides);
--   * the funding row is sandbox, active, verified and its purchaser is a member.
-- Access ends at the earliest of the allowlist expiry, override expiry and the verified
-- subscription end. Sandbox rows are never rewritten as production evidence, and the
-- resolver labels such access sandbox_test so it is never shown as a paid subscription.
create table private.sandbox_test_households (
  household_id uuid primary key references public.households(id) on delete cascade,
  reason text not null check (length(trim(reason)) between 1 and 500),
  approval_reference text not null check (length(trim(approval_reference)) between 1 and 200),
  created_at timestamptz not null default statement_timestamp(),
  expires_at timestamptz not null check (isfinite(expires_at) and expires_at > created_at
    and expires_at <= created_at + interval '30 days')
);
alter table private.sandbox_test_households enable row level security;
revoke all on private.sandbox_test_households from public, anon, authenticated, service_role;

-- Approval requires household-scoped enforcement already in place, and every change is audited.
create function private.sandbox_test_households_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op in ('INSERT','UPDATE') then
    if not exists(select from private.plus_enforcement_overrides o where o.household_id=new.household_id
        and (o.expires_at is null or o.expires_at>statement_timestamp())) then
      raise exception 'Sandbox testing requires an active household enforcement override' using errcode='23514';
    end if;
    insert into private.revenuecat_audit(action,to_household_id,detail)
      values('sandbox_test_enabled',new.household_id,jsonb_build_object('expires_at',new.expires_at,'approval_reference',new.approval_reference));
    return new;
  end if;
  insert into private.revenuecat_audit(action,from_household_id,detail)
    values('sandbox_test_disabled',old.household_id,jsonb_build_object('expires_at',old.expires_at));
  return old;
end $$;
revoke all on function private.sandbox_test_households_guard() from public, anon, authenticated, service_role;
create trigger sandbox_test_households_guard before insert or update or delete on private.sandbox_test_households
  for each row execute function private.sandbox_test_households_guard();

-- End of sandbox-derived access for h, or null when sandbox testing is not active.
create function private.sandbox_test_until(h uuid) returns timestamptz
language sql stable security definer set search_path='' as $$
 select least(s.expires_at, coalesce(o.expires_at, 'infinity'::timestamptz))
 from private.sandbox_test_households s
 join private.plus_enforcement_overrides o on o.household_id=s.household_id
 where s.household_id=h and s.expires_at>statement_timestamp()
   and (o.expires_at is null or o.expires_at>statement_timestamp())
$$;
revoke all on function private.sandbox_test_until(uuid) from public, anon, authenticated, service_role;

create or replace function private.plus_available(h uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select not private.plus_enforced(h)
 or exists(select from private.household_access_grants g
   where g.household_id=h and g.environment='production' and g.status='active'
   and g.valid_from<=statement_timestamp()
   and (g.valid_until is null or g.valid_until>statement_timestamp()))
 or exists(select from private.entitlement_funding_sources f
   join public.household_members m on m.household_id=f.funded_household_id and m.user_id=f.purchaser_user_id
   where f.funded_household_id=h and f.environment='production' and f.status='active'
   and f.valid_from<=statement_timestamp() and f.verified_at<=statement_timestamp()
   and f.verified_access_until>statement_timestamp())
 or coalesce(private.sandbox_test_until(h)>statement_timestamp(),false) and exists(select from private.entitlement_funding_sources f
   join public.household_members m on m.household_id=f.funded_household_id and m.user_id=f.purchaser_user_id
   where f.funded_household_id=h and f.environment='sandbox' and f.provider='revenuecat' and f.status='active'
   and f.provenance->>'verification'='revenuecat-v2+apple-server'
   and f.valid_from<=statement_timestamp() and f.verified_at<=statement_timestamp()
   and f.verified_access_until>statement_timestamp())
$$;

create or replace function public.resolve_household_entitlements(p_household_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $resolve$
declare
  caller uuid := auth.uid();
  checked_at timestamptz := statement_timestamp();
  plus_count bigint;
  unlimited boolean;
  access_end timestamptz;
  sandbox_only boolean;
  next_boundary timestamptz;
  allowed jsonb;
  override_end timestamptz;
  sandbox_end timestamptz := private.sandbox_test_until(p_household_id);
begin
  if caller is null or not exists (
    select 1 from public.household_members hm
    where hm.household_id=p_household_id and hm.user_id=caller
  ) then raise exception 'Household unavailable or access denied' using errcode='42501'; end if;

  with qualifying as (
    select g.valid_until as ends_at, false as sandbox
    from private.household_access_grants g
    where g.household_id=p_household_id and g.environment='production'
      and g.status='active' and g.valid_from<=checked_at
      and (g.valid_until is null or g.valid_until>checked_at)
    union all
    select f.verified_access_until, false
    from private.entitlement_funding_sources f
    where f.funded_household_id=p_household_id and f.environment='production'
      and f.status='active' and f.valid_from<=checked_at and f.verified_at<=checked_at
      and f.verified_access_until>checked_at and exists (
        select 1 from public.household_members purchaser
        where purchaser.household_id=f.funded_household_id and purchaser.user_id=f.purchaser_user_id
      )
    union all
    select least(f.verified_access_until, sandbox_end), true
    from private.entitlement_funding_sources f
    where sandbox_end is not null and f.funded_household_id=p_household_id and f.environment='sandbox'
      and f.provider='revenuecat' and f.status='active' and f.provenance->>'verification'='revenuecat-v2+apple-server'
      and f.valid_from<=checked_at and f.verified_at<=checked_at and f.verified_access_until>checked_at and exists (
        select 1 from public.household_members purchaser
        where purchaser.household_id=f.funded_household_id and purchaser.user_id=f.purchaser_user_id
      )
  ) select count(*),coalesce(bool_or(ends_at is null),false),max(ends_at),coalesce(bool_and(sandbox),false)
    into plus_count,unlimited,access_end,sandbox_only from qualifying;

  select coalesce(jsonb_agg(key order by key),'[]'::jsonb) into allowed
    from jsonb_each(private.entitlement_feature_definitions())
    where value->>'requiredTier'='free' or plus_count>0;

  select min(boundary) into next_boundary from (
    select g.valid_from as boundary from private.household_access_grants g
      where g.household_id=p_household_id and g.environment='production' and g.status='active' and g.valid_from>checked_at
    union all
    select f.valid_from from private.entitlement_funding_sources f
      where f.funded_household_id=p_household_id and f.environment='production' and f.status='active' and f.valid_from>checked_at
  ) upcoming;

  select o.expires_at into override_end from private.plus_enforcement_overrides o
    where o.household_id=p_household_id and o.expires_at>checked_at;

  return jsonb_build_object(
    'household_id',p_household_id,'tier',case when plus_count>0 then 'plus' else 'free' end,
    'is_plus',plus_count>0,'features',allowed,'verification_state','verified',
    'verified_at',checked_at,'valid_until',case when plus_count>0 and not unlimited then access_end else null end,
    'recheck_at',least(checked_at+interval '5 minutes',next_boundary,override_end,sandbox_end,
      case when plus_count>0 and not unlimited then access_end else null end),
    'policy_version',1,'enforced',private.plus_enforced(p_household_id),
    'sandbox_test',plus_count>0 and sandbox_only
  );
end
$resolve$;
revoke all on function public.resolve_household_entitlements(uuid) from public, anon;
grant execute on function public.resolve_household_entitlements(uuid) to authenticated;

-- Webhook ownership conflicts confirmed from verified provider data are terminal and
-- audited instead of retried hourly forever. Transient failures stay 'failed' (retryable).
alter table private.revenuecat_webhook_inbox drop constraint revenuecat_webhook_inbox_status_check;
alter table private.revenuecat_webhook_inbox add constraint revenuecat_webhook_inbox_status_check
  check (status in ('pending','processed','failed','conflict'));

create or replace function public.revenuecat_accept_event(p_id text,p_project text,p_app text,p_environment text,p_type text,p_at timestamptz,p_users uuid[],p_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
declare e private.revenuecat_webhook_inbox;
begin
  insert into private.revenuecat_webhook_inbox(event_id,project_id,app_id,environment,event_type,event_at,affected_users,payload_hash)
    values(p_id,p_project,p_app,p_environment,p_type,p_at,p_users,p_hash) on conflict do nothing;
  select * into e from private.revenuecat_webhook_inbox where event_id=p_id for update;
  if e.payload_hash<>p_hash or e.project_id<>p_project or e.app_id<>p_app then raise exception 'Webhook identity conflict' using errcode='42501'; end if;
  if e.status in ('processed','conflict') then return false; end if;
  update private.revenuecat_webhook_inbox set attempts=attempts+1,last_attempt_at=statement_timestamp() where event_id=p_id;
  return true;
end $$;

create or replace function public.revenuecat_finish_event(p_id text,p_hash text,p_success boolean) returns void
language sql security definer set search_path='' as $$
  update private.revenuecat_webhook_inbox set status=case when p_success then 'processed' else 'failed' end,
    processed_at=case when p_success then statement_timestamp() else null end,last_attempt_at=statement_timestamp()
    where event_id=p_id and payload_hash=p_hash and status not in ('processed','conflict');
$$;

create function public.revenuecat_conflict_event(p_id text,p_hash text,p_users uuid[]) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_users is null or cardinality(p_users)=0 then raise exception 'Conflict requires affected users'; end if;
  update private.revenuecat_webhook_inbox set status='conflict',processed_at=statement_timestamp(),last_attempt_at=statement_timestamp()
    where event_id=p_id and payload_hash=p_hash and status not in ('processed','conflict') and p_users <@ affected_users;
  if found then
    insert into private.revenuecat_audit(actor_user_id,action,detail)
      select u,'webhook_ownership_conflict',jsonb_build_object('event_id',p_id) from unnest(p_users) u;
  end if;
end $$;

create or replace function public.revenuecat_maintenance_work(p_project text,p_app text) returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object(
    'events',(select coalesce(jsonb_agg(jsonb_build_object('id',event_id,'hash',payload_hash,'users',affected_users)),'[]')
      from (select * from private.revenuecat_webhook_inbox where project_id=p_project and app_id=p_app and status not in ('processed','conflict')
        order by coalesce(last_attempt_at,received_at) limit 1) e),
    'users',(select coalesce(jsonb_agg(user_id),'[]') from (
      select a.user_id from private.revenuecat_accounts a where a.project_id=p_project and a.app_id=p_app
        and a.updated_at<statement_timestamp()-interval '2 minutes'
        and exists(select 1 from private.entitlement_funding_sources f where f.purchaser_user_id=a.user_id and f.provider='revenuecat'
          and f.provider_project_id=p_project and f.provider_app_id=p_app and f.status='active')
        order by a.updated_at limit 5) a));
$$;

revoke all on function public.revenuecat_conflict_event(text,text,uuid[]) from public, anon, authenticated;
grant execute on function public.revenuecat_conflict_event(text,text,uuid[]) to service_role;

commit;
