begin;
create table private.client_compatibility (
 singleton boolean primary key check(singleton),
 min_ios integer not null default 0 check(min_ios>=0),
 min_web integer not null default 0 check(min_web>=0),
 app_id text check(app_id ~ '^[1-9][0-9]{7,11}$'),
 check(min_ios=0 or app_id is not null)
);
insert into private.client_compatibility(singleton) values(true);
alter table private.client_compatibility enable row level security;
revoke all on private.client_compatibility from public,anon,authenticated,service_role;

create function public.sleepy_compatibility() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('min_ios',min_ios,'min_web',min_web,'app_id',app_id)
 from private.client_compatibility
$$;
revoke all on function public.sleepy_compatibility() from public;
grant execute on function public.sleepy_compatibility() to anon,authenticated;

-- A compatibility hint can deny, never grant. Do not trust it for identity,
-- membership, funding, revocation or entitlement resolution.
create function public.sleepy_client_supported(p_client text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from private.client_compatibility where
   case when min_ios=0 and min_web=0 then true
    when p_client ~ '^sleepy-ios/[1-9][0-9]{0,9}$' then split_part(p_client,'/',2)::bigint>=min_ios
    when p_client ~ '^sleepy-web/[1-9][0-9]{0,9}$' then split_part(p_client,'/',2)::bigint>=min_web
    else false end)
$$;
revoke all on function public.sleepy_client_supported(text) from public,anon,authenticated;
grant execute on function public.sleepy_client_supported(text) to service_role;

create function private.supported_request() returns boolean language sql stable security definer set search_path='' as $$
 select public.sleepy_client_supported(nullif(current_setting('request.headers',true),'')::jsonb->>'x-client-info')
$$;
revoke all on function private.supported_request() from public,anon,service_role;
grant execute on function private.supported_request() to authenticated;

create or replace function private.check_new_share() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not private.supported_request() or not private.plus_available(new.household_id) then
   raise exception 'Sharing unavailable' using errcode='42501';
 end if;
 return new;
end $$;
create policy sound_supported_client on public.sleep_sound_events as restrictive
 for all to authenticated using(private.supported_request()) with check(private.supported_request());

-- Older server callers have no forwarded client identity. Keep the old
-- signature callable during rollout but deny it once minimums are active.
alter function public.plus_child_scopes(uuid,uuid) set schema private;
revoke all on function private.plus_child_scopes(uuid,uuid) from service_role;
create function public.plus_child_scopes(p_user uuid,p_baby uuid) returns uuid[]
language sql stable security definer set search_path='' as $$
 select case when public.sleepy_client_supported('')
   then private.plus_child_scopes(p_user,p_baby) else array[]::uuid[] end
$$;
revoke all on function public.plus_child_scopes(uuid,uuid) from public,anon,authenticated;
grant execute on function public.plus_child_scopes(uuid,uuid) to service_role;
create or replace function private.can_read_sound(p_baby uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select cardinality(private.plus_child_scopes(auth.uid(),p_baby))>0
$$;
create function public.supported_plus_scopes(p_user uuid,p_baby uuid,p_client text) returns uuid[]
language sql stable security definer set search_path='' as $$
 select case when public.sleepy_client_supported(p_client)
   then private.plus_child_scopes(p_user,p_baby) else array[]::uuid[] end
$$;
revoke all on function public.supported_plus_scopes(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.supported_plus_scopes(uuid,uuid,text) to service_role;
commit;
