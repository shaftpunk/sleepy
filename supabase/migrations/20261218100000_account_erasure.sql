begin;
-- Only the authenticated subject may initiate. Operators must verify identity
-- out of band and resolve Apple, processor and ownership steps before completion.
create table private.account_erasure_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  request_id uuid unique not null default gen_random_uuid(),
  requested_at timestamptz not null default now()
);
alter table private.account_erasure_requests enable row level security;
revoke all on private.account_erasure_requests from public,anon,authenticated,service_role;

create function public.request_account_erasure(p_expected_user uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid := auth.uid(); ticket uuid;
begin
  if u is null or u is distinct from p_expected_user then raise insufficient_privilege; end if;
  insert into private.account_erasure_requests as pending(user_id) values(u)
    on conflict(user_id) do update set requested_at=now(),request_id=gen_random_uuid()
      where pending.requested_at <= now()-interval '30 days';
  select request_id into strict ticket from private.account_erasure_requests where user_id=u;
  return ticket;
end $$;
revoke all on function public.request_account_erasure(uuid) from public,anon,service_role;
grant execute on function public.request_account_erasure(uuid) to authenticated;

-- Retain shared records without attributing someone else's events to a successor.
alter table public.babies alter column created_by_user_id drop not null;
alter table public.households alter column created_by_user_id drop not null;
alter table public.sleep_sound_events alter column created_by_user_id drop not null;

-- Preserve the installed audit logic and reject unexpected drift. Only a direct
-- postgres transaction can take the erasure branch, never an API role.
do $guard$
declare body text;
begin
  select prosrc into strict body from pg_proc
    where oid='public.set_sleepy_audit_fields()'::regprocedure and not prosecdef;
  if md5(regexp_replace(body,'[[:space:]]','','g')) <> '260bb89b6243d0c274750f3e1552825b'
    then raise exception 'Unexpected audit trigger version'; end if;
  execute format('create or replace function public.set_sleepy_audit_fields() returns trigger
    language plpgsql security invoker set search_path = '''' as %L',
    $outer$begin
      if tg_op='UPDATE' and current_user='postgres' and auth.uid() is null
         and current_setting('sleepy.erasing',true)='yes'
         and (to_jsonb(new)-array['created_by_user_id','updated_by_user_id','deleted_by_user_id'])
           = (to_jsonb(old)-array['created_by_user_id','updated_by_user_id','deleted_by_user_id'])
      then return new; end if;
    $outer$ || body || ' end;');
end $guard$;

-- No client-facing completion RPC. Both identity and impact must be confirmed.
create function private.complete_account_erasure(
  subject uuid, ticket uuid, sole_households uuid[], exclusive_babies uuid[], successors jsonb
) returns void language plpgsql security invoker set search_path='' as $$
declare h record; successor uuid; homes uuid[]; children uuid[];
begin
  if current_user <> 'postgres' or auth.uid() is not null then raise insufficient_privilege; end if;
  perform 1 from private.account_erasure_requests
    where user_id=subject and request_id=ticket and requested_at > now()-interval '30 days' for update;
  if not found then raise exception 'No matching pending request'; end if;
  perform 1 from auth.users where id=subject for update;
  -- Serialize with joins, new profiles and household relinking during finalization.
  lock table public.household_members, public.baby_households in share row exclusive mode;
  select array(select m.household_id from public.household_members m
    where m.user_id=subject and m.role='owner' and not exists
      (select from public.household_members n where n.household_id=m.household_id and n.user_id<>subject)
    order by 1) into homes;
  select array(select distinct b.baby_id from public.baby_households b
    where b.household_id=any(homes) and not exists
      (select from public.baby_households n where n.baby_id=b.baby_id and n.household_id<>all(homes))
    order by 1) into children;
  if homes is distinct from sole_households or children is distinct from exclusive_babies
    then raise exception 'Erasure scope changed'; end if;
  for h in select * from public.household_members where user_id=subject and household_id<>all(homes)
  loop
    if not exists(select from public.household_members where household_id=h.household_id
                   and role='owner' and user_id<>subject) then
      successor := (successors->>h.household_id::text)::uuid;
      update public.household_members set role='owner' where household_id=h.household_id
        and user_id=successor and user_id<>subject and role='parent' and h.role='owner';
      if not found then raise exception 'Verified parent successor required'; end if;
    end if;
  end loop;
  delete from public.household_invitations where created_by_user_id=subject or used_by_user_id=subject;
  delete from public.push_subscriptions where user_id=subject;
  delete from public.notification_settings where user_id=subject or baby_id=any(children);
  delete from private.revenuecat_purchase_intents where user_id=subject
    or household_id=any(homes) or baby_id=any(children);
  update private.revenuecat_audit set actor_user_id=null where actor_user_id=subject;
  delete from public.feed where baby_id=any(children);
  delete from public.sleep where baby_id=any(children);
  delete from public.babies where id=any(children);
  delete from public.households where id=any(homes);
  update public.households set created_by_user_id=null where created_by_user_id=subject;
  update public.babies set created_by_user_id=null where created_by_user_id=subject;
  update public.sleep_sound_events set created_by_user_id=null where created_by_user_id=subject;
  perform set_config('sleepy.erasing','yes',true);
  update public.sleep set created_by_user_id=nullif(created_by_user_id,subject),
    updated_by_user_id=nullif(updated_by_user_id,subject),deleted_by_user_id=nullif(deleted_by_user_id,subject)
    where subject in (created_by_user_id,updated_by_user_id,deleted_by_user_id);
  update public.feed set created_by_user_id=nullif(created_by_user_id,subject),
    updated_by_user_id=nullif(updated_by_user_id,subject),deleted_by_user_id=nullif(deleted_by_user_id,subject)
    where subject in (created_by_user_id,updated_by_user_id,deleted_by_user_id);
  perform set_config('sleepy.erasing','no',true);
  -- FK cascades remove memberships, profile, device tokens and request.
  delete from auth.users where id=subject;
  if not found then raise exception 'Missing account'; end if;
end $$;
revoke all on function private.complete_account_erasure(uuid,uuid,uuid[],uuid[],jsonb)
  from public,anon,authenticated,service_role;
commit;
