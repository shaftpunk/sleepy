begin;

-- Explicit guardian consent (GDPR Art. 6(1)(a) and 9(2)(a), precautionary) for a child's care log.
-- One auditable record per child and consenting adult: who, when, which statement version,
-- under which authority, and whether given at creation or later for an existing child.
-- Withdrawal is a child-erasure request (private.privacy_requests); erasing the child removes these rows.
create table private.guardian_consents (
  baby_id uuid not null references public.babies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  authority text not null check (authority in ('guardian','authorized_adult')),
  statement_version text not null check (statement_version = 'consent-v1'),
  source text not null check (source in ('child_created','existing_child')),
  consented_at timestamptz not null default statement_timestamp(),
  primary key (baby_id, user_id)
);
alter table private.guardian_consents enable row level security;
revoke all on private.guardian_consents from public, anon, authenticated, service_role;

-- Only adults who may add children (owner or parent of a household holding the child) can consent.
create function private.may_consent_for(p_baby uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists(
    select 1 from public.baby_households b
    join public.household_members m on m.household_id = b.household_id
    where b.baby_id = p_baby and m.user_id = auth.uid() and m.role in ('owner','parent'));
$$;
revoke all on function private.may_consent_for(uuid) from public, anon, authenticated, service_role;

-- New creation paths with consent. The five-argument versions stay for build 53 and older web
-- clients; children created there have no consent record and are offered the prompt below.
create function public.create_household_with_baby(
  household_name text, baby_name text, baby_birth_date date, adult_confirmed boolean, authority text,
  guardian_consent boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or adult_confirmed is distinct from true or guardian_consent is distinct from true
     or authority is null or authority not in ('guardian','authorized_adult') then
    raise insufficient_privilege;
  end if;
  result := private.create_household_with_baby(household_name, baby_name, baby_birth_date);
  insert into private.guardian_authority(baby_id, user_id, authority, statement_version)
    values ((result->>'baby_id')::uuid, auth.uid(), authority, 'authority-v1');
  insert into private.guardian_consents(baby_id, user_id, authority, statement_version, source)
    values ((result->>'baby_id')::uuid, auth.uid(), authority, 'consent-v1', 'child_created');
  return result;
end $$;

create function public.create_baby_for_household(
  target_household_id uuid, baby_name text, baby_birth_date date, adult_confirmed boolean, authority text,
  guardian_consent boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or adult_confirmed is distinct from true or guardian_consent is distinct from true
     or authority is null or authority not in ('guardian','authorized_adult')
     or not private.has_household_role(target_household_id, array['owner','parent']) then
    raise insufficient_privilege;
  end if;
  result := private.create_baby_for_household(target_household_id, baby_name, baby_birth_date);
  insert into private.guardian_authority(baby_id, user_id, authority, statement_version)
    values ((result->>'id')::uuid, auth.uid(), authority, 'authority-v1');
  insert into private.guardian_consents(baby_id, user_id, authority, statement_version, source)
    values ((result->>'id')::uuid, auth.uid(), authority, 'consent-v1', 'child_created');
  return result;
end $$;

-- Consent for a child created before consent existed. Idempotent; never changes the log or access.
create function public.give_guardian_consent(p_baby_id uuid, p_adult_confirmed boolean, p_authority text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_adult_confirmed is distinct from true or p_authority is null
     or p_authority not in ('guardian','authorized_adult') or not private.may_consent_for(p_baby_id) then
    raise insufficient_privilege;
  end if;
  insert into private.guardian_authority(baby_id, user_id, authority, statement_version)
    values (p_baby_id, auth.uid(), p_authority, 'authority-v1') on conflict (baby_id, user_id) do nothing;
  insert into private.guardian_consents(baby_id, user_id, authority, statement_version, source)
    values (p_baby_id, auth.uid(), p_authority, 'consent-v1', 'existing_child') on conflict (baby_id, user_id) do nothing;
  return true;
end $$;

-- Children the caller may consent for that have no consent from anyone yet.
create function public.children_needing_consent() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct b.baby_id from public.baby_households b
  join public.household_members m on m.household_id = b.household_id
  where m.user_id = auth.uid() and m.role in ('owner','parent')
    and not exists(select 1 from private.guardian_consents c where c.baby_id = b.baby_id);
$$;

revoke all on function public.create_household_with_baby(text,text,date,boolean,text,boolean) from public, anon, service_role;
revoke all on function public.create_baby_for_household(uuid,text,date,boolean,text,boolean) from public, anon, service_role;
revoke all on function public.give_guardian_consent(uuid,boolean,text) from public, anon, service_role;
revoke all on function public.children_needing_consent() from public, anon, service_role;
grant execute on function public.create_household_with_baby(text,text,date,boolean,text,boolean) to authenticated;
grant execute on function public.create_baby_for_household(uuid,text,date,boolean,text,boolean) to authenticated;
grant execute on function public.give_guardian_consent(uuid,boolean,text) to authenticated;
grant execute on function public.children_needing_consent() to authenticated;

commit;
