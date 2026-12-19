begin;
-- Operator only. A missing gate row fails closed.
create table private.plus_gate (
 singleton boolean primary key check(singleton),
 enabled boolean not null
);
insert into private.plus_gate values(true,false);
alter table private.plus_gate enable row level security;
revoke all on private.plus_gate from public,anon,authenticated,service_role;

-- Same production funding predicates as resolve_household_entitlements.
-- Redemption has no membership yet. Existing invitation RPCs still validate
-- caller, invitation secret, role, expiry and one-time use.
create function private.plus_available(h uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from private.plus_gate where not enabled)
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
revoke all on function private.plus_available(uuid) from public,anon,authenticated,service_role;

create function private.check_new_share() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not private.plus_available(new.household_id) then
   raise exception 'Sharing unavailable' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.check_new_share() from public,anon,authenticated,service_role;
create trigger require_plus_invite before insert or update of used_at on public.household_invitations
 for each row execute function private.check_new_share();

-- Child-scoped operations require a currently linked and funded membership.
-- Only verified server callers may supply a principal.
create function public.plus_child_scopes(p_user uuid,p_baby uuid) returns uuid[]
language sql stable security definer set search_path='' as $$
 select array(select m.household_id from public.household_members m
   join public.baby_households b using(household_id)
   where b.baby_id=p_baby and m.user_id=p_user and private.plus_available(m.household_id))
$$;
revoke all on function public.plus_child_scopes(uuid,uuid) from public,anon,authenticated;
grant execute on function public.plus_child_scopes(uuid,uuid) to service_role;

create function private.can_read_sound(p_baby uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select cardinality(public.plus_child_scopes(auth.uid(),p_baby))>0
$$;
revoke all on function private.can_read_sound(uuid) from public,anon,service_role;
grant execute on function private.can_read_sound(uuid) to authenticated;
create policy sound_paid_read on public.sleep_sound_events as restrictive
 for select to authenticated using(private.can_read_sound(baby_id));
-- Defense in depth if the privacy collection hold is ever lifted.
create policy sound_paid_insert on public.sleep_sound_events as restrictive
 for insert to authenticated with check(private.can_read_sound(baby_id));
commit;
