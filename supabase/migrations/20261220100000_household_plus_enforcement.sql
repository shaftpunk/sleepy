begin;

-- Operator-only, household-scoped enforcement for acceptance testing.
-- A row can only ADD enforcement: global enforcement (private.plus_gate) always applies.
-- Delete the row (or let expires_at pass) to return the household to the global policy.
create table private.plus_enforcement_overrides (
  household_id uuid primary key references public.households(id) on delete cascade,
  reason text not null check (length(trim(reason)) > 0),
  created_at timestamptz not null default statement_timestamp(),
  expires_at timestamptz check (expires_at is null or (isfinite(expires_at) and expires_at > created_at))
);
alter table private.plus_enforcement_overrides enable row level security;
revoke all on private.plus_enforcement_overrides from public, anon, authenticated, service_role;

-- Effective enforcement for one household. A missing gate row fails closed.
create function private.plus_enforced(h uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select from private.plus_gate where not enabled)
 or exists(select from private.plus_enforcement_overrides o
   where o.household_id=h and (o.expires_at is null or o.expires_at>statement_timestamp()))
$$;
revoke all on function private.plus_enforced(uuid) from public, anon, authenticated, service_role;

-- Same funding predicates as before. Only the enforcement term is household-aware.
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
$$;

-- Unchanged resolution plus the caller household's effective enforcement decision.
create or replace function public.resolve_household_entitlements(p_household_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $resolve$
declare
  caller uuid := auth.uid();
  checked_at timestamptz := statement_timestamp();
  plus_count bigint;
  unlimited boolean;
  access_end timestamptz;
  next_boundary timestamptz;
  allowed jsonb;
  override_end timestamptz;
begin
  if caller is null or not exists (
    select 1 from public.household_members hm
    where hm.household_id=p_household_id and hm.user_id=caller
  ) then raise exception 'Household unavailable or access denied' using errcode='42501'; end if;

  with qualifying as (
    select g.valid_until as ends_at
    from private.household_access_grants g
    where g.household_id=p_household_id and g.environment='production'
      and g.status='active' and g.valid_from<=checked_at
      and (g.valid_until is null or g.valid_until>checked_at)
    union all
    select f.verified_access_until
    from private.entitlement_funding_sources f
    where f.funded_household_id=p_household_id and f.environment='production'
      and f.status='active' and f.valid_from<=checked_at and f.verified_at<=checked_at
      and f.verified_access_until>checked_at and exists (
        select 1 from public.household_members purchaser
        where purchaser.household_id=f.funded_household_id and purchaser.user_id=f.purchaser_user_id
      )
  ) select count(*),coalesce(bool_or(ends_at is null),false),max(ends_at)
    into plus_count,unlimited,access_end from qualifying;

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
    'recheck_at',least(checked_at+interval '5 minutes',next_boundary,override_end,
      case when plus_count>0 and not unlimited then access_end else null end),
    'policy_version',1,'enforced',private.plus_enforced(p_household_id)
  );
end
$resolve$;
revoke all on function public.resolve_household_entitlements(uuid) from public, anon;
grant execute on function public.resolve_household_entitlements(uuid) to authenticated;

commit;
