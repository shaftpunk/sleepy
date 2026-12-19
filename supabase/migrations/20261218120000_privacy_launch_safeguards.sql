begin;

-- Record an authority statement, separately from any future consent decision.
create table private.guardian_authority (
  baby_id uuid not null references public.babies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  authority text not null check (authority in ('guardian','authorized_adult')),
  statement_version text not null check (statement_version='authority-v1'),
  attested_at timestamptz not null default now(),
  primary key (baby_id,user_id)
);
alter table private.guardian_authority enable row level security;
revoke all on private.guardian_authority from public,anon,authenticated,service_role;

alter function public.create_household_with_baby(text,text,date)
  set schema private;
alter function public.create_baby_for_household(uuid,text,date)
  set schema private;
revoke all on function private.create_household_with_baby(text,text,date) from public,anon,authenticated,service_role;
revoke all on function private.create_baby_for_household(uuid,text,date) from public,anon,authenticated,service_role;
-- All client child creation must pass through the reviewed wrapper.
revoke insert on public.babies from public,anon,authenticated;

create function public.create_household_with_baby(
  household_name text, baby_name text, baby_birth_date date, adult_confirmed boolean, authority text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null or adult_confirmed is distinct from true
     or authority is null or authority not in ('guardian','authorized_adult') then
    raise insufficient_privilege;
  end if;
  result:=private.create_household_with_baby(household_name,baby_name,baby_birth_date);
  insert into private.guardian_authority(baby_id,user_id,authority,statement_version)
    values ((result->>'baby_id')::uuid,auth.uid(),authority,'authority-v1');
  return result;
end $$;

create function public.create_baby_for_household(
  target_household_id uuid, baby_name text, baby_birth_date date, adult_confirmed boolean, authority text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null or adult_confirmed is distinct from true
     or authority is null or authority not in ('guardian','authorized_adult')
     or not private.has_household_role(target_household_id,array['owner','parent']) then
    raise insufficient_privilege;
  end if;
  result:=private.create_baby_for_household(target_household_id,baby_name,baby_birth_date);
  insert into private.guardian_authority(baby_id,user_id,authority,statement_version)
    values ((result->>'id')::uuid,auth.uid(),authority,'authority-v1');
  return result;
end $$;
revoke all on function public.create_household_with_baby(text,text,date,boolean,text) from public,anon,service_role;
revoke all on function public.create_baby_for_household(uuid,text,date,boolean,text) from public,anon,service_role;
grant execute on function public.create_household_with_baby(text,text,date,boolean,text) to authenticated;
grant execute on function public.create_baby_for_household(uuid,text,date,boolean,text) to authenticated;

-- A minimal rights queue. Case details are exchanged over the verified channel.
create table private.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  subject uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('access','correction','portability','restriction','objection','child_erasure')),
  received_at timestamptz not null default now(),
  closed_at timestamptz,
  check (closed_at is null or closed_at>=received_at)
);
create unique index privacy_one_open_request on private.privacy_requests(subject,kind)
  where closed_at is null;
alter table private.privacy_requests enable row level security;
revoke all on private.privacy_requests from public,anon,authenticated,service_role;

create function public.submit_privacy_request(p_expected_user uuid,p_kind text)
returns uuid language plpgsql security definer set search_path='' as $$
declare ticket uuid;
begin
  if auth.uid() is null or auth.uid() is distinct from p_expected_user then raise insufficient_privilege; end if;
  insert into private.privacy_requests as request(subject,kind) values (auth.uid(),p_kind)
    on conflict(subject,kind) where closed_at is null do update set kind=excluded.kind
    returning id into ticket;
  return ticket;
end $$;
revoke all on function public.submit_privacy_request(uuid,text) from public,anon,service_role;
grant execute on function public.submit_privacy_request(uuid,text) to authenticated;

-- Collection stays closed until the separately reviewed optional processing path is released.
create policy privacy_hold_sound_collection on public.sleep_sound_events as restrictive
  for insert to public with check (false);
create policy privacy_hold_prediction_pilot on public.prediction_observations as restrictive
  for insert to public with check (false);

-- Operator-managed holds deliberately pause a whole category. No new collector or job.
create table private.privacy_retention_holds (
  category text primary key check (category in ('invitations','sound_events','prediction_observations','rights_cases')),
  review_at timestamptz not null
);
alter table private.privacy_retention_holds enable row level security;
revoke all on private.privacy_retention_holds from public,anon,authenticated,service_role;

create function private.run_privacy_retention(p_apply boolean default false)
returns table(category text, affected bigint) language plpgsql security invoker set search_path='' as $$
declare item record;
begin
  if current_user <> 'postgres' or auth.uid() is not null then raise insufficient_privilege; end if;
  for item in select * from (values
    ('invitations','public.household_invitations','least(expires_at,used_at)<now()-interval ''30 days'''),
    ('sound_events','public.sleep_sound_events','ended_at<now()-interval ''90 days'''),
    ('prediction_observations','public.prediction_observations','captured_at<now()-interval ''90 days'''),
    ('rights_cases','private.privacy_requests','closed_at<now()-interval ''12 months''')
  ) as rules(name,relation,predicate)
  loop
    category:=item.name;
    if exists(select from private.privacy_retention_holds h where h.category=item.name) then
      affected:=0;
    elsif p_apply is true then
      execute format('delete from %s where %s',item.relation,item.predicate);
      get diagnostics affected=row_count;
    else
      execute format('select count(*) from %s where %s',item.relation,item.predicate) into affected;
    end if;
    return next;
  end loop;
end $$;
revoke all on function private.run_privacy_retention(boolean) from public,anon,authenticated,service_role;
commit;
