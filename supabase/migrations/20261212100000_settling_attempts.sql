begin;
create table public.settling_attempts (
 id uuid primary key,
 baby_id uuid not null references public.babies(id) on delete cascade,
 caregiver uuid references auth.users(id) on delete set null,
 source_id uuid references public.sleep(id) on delete set null,
 sleep_id uuid unique references public.sleep(id) on delete set null,
 started_at timestamptz not null,
 ended_at timestamptz,
 status text not null default 'active',
 revision uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (isfinite(started_at) and (ended_at is null or (isfinite(ended_at) and ended_at>=started_at))),
 check ((status='active' and ended_at is null and sleep_id is null)
     or (status='interrupted' and ended_at is not null and sleep_id is null)
     or (status='success' and ended_at is not null and sleep_id is not null)
     or (status='invalid' and sleep_id is null and ended_at is null))
);
create unique index settling_one_active on public.settling_attempts(baby_id) where status='active';
create index settling_history on public.settling_attempts(baby_id,started_at desc);
create index settling_latest on public.settling_attempts(baby_id,created_at desc);
create index settling_source on public.settling_attempts(source_id);
alter table public.settling_attempts enable row level security;
revoke all on public.settling_attempts from public,anon,authenticated;
grant select on public.settling_attempts to authenticated;
create policy settling_read on public.settling_attempts for select to authenticated
 using(private.has_baby_role(baby_id,array['owner','parent','caregiver','viewer']));

-- Serialize legacy inserts with completion. A direct registration is never
-- evidence that a caregiver confirmed the outcome of a settling attempt.
create function private.settling_sleep_change() returns trigger language plpgsql
 security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
   update public.settling_attempts set status='invalid',sleep_id=null,ended_at=null,updated_at=now()
    where sleep_id=old.id;
   return old;
 end if;
 if tg_op='UPDATE' then
   if new.baby_id is distinct from old.baby_id or new.deleted_at is not null or new.starttime is distinct from old.starttime then
     update public.settling_attempts set status='invalid',sleep_id=null,ended_at=null,updated_at=now()
       where sleep_id=old.id and (new.deleted_at is not null or new.baby_id is distinct from old.baby_id
         or new.starttime is null or new.starttime<started_at);
     update public.settling_attempts set ended_at=new.starttime,updated_at=now() where sleep_id=old.id;
   end if;
   if new.baby_id is distinct from old.baby_id or new.deleted_at is not null then
     update public.settling_attempts set source_id=null where source_id=old.id;
   end if;
 end if;
 if new.deleted_at is null and new.endtime is null then
   perform pg_advisory_xact_lock(hashtextextended(new.baby_id::text,17));
   if tg_op='INSERT' and exists(select from public.sleep where baby_id=new.baby_id and endtime is null and deleted_at is null) then
     raise exception 'already sleeping';
   end if;
 end if;
 if new.deleted_at is null then
   update public.settling_attempts set status='invalid',ended_at=null,updated_at=now()
    where baby_id=new.baby_id and status='active' and (new.endtime is null or new.endtime>started_at);
 end if;
 return new;
end $$;
create trigger settling_sleep_change before insert or update of starttime,endtime,deleted_at,baby_id or delete
 on public.sleep for each row execute function private.settling_sleep_change();

create function public.settle(p_baby uuid,p_id uuid,p_action text,p_at timestamptz,
 p_revision uuid,p_expected uuid,p_owner uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare a public.settling_attempts; prior uuid;
begin
 if auth.uid() is null or auth.uid() is distinct from p_owner or
    private.has_baby_role(p_baby,array['owner','parent','caregiver']) is not true then
   raise insufficient_privilege;
 end if;
 if p_revision is null or p_id is null then raise exception 'missing identity'; end if;
 if p_at is null or not isfinite(p_at) or p_at>clock_timestamp()+interval '1 minute' then raise exception 'invalid time'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_baby::text,17));
 select * into a from public.settling_attempts where id=p_id and baby_id=p_baby for update;
 if found and (a.revision=p_revision or (p_action='start' and a.caregiver=p_owner)) then return; end if;
 if p_action='start' then
   if a.id is not null or p_revision<>p_id then raise exception 'duplicate'; end if;
 elsif a.status is distinct from 'active' or a.revision is distinct from p_expected then
   raise exception 'stale attempt';
 end if;
 if p_action in ('start','edit') then
   if exists(select from public.sleep where baby_id=p_baby and deleted_at is null and (endtime is null or endtime>p_at))
     or exists(select from public.settling_attempts where baby_id=p_baby and id<>p_id and ended_at>p_at)
     then raise exception 'overlap'; end if;
   select id into prior from public.sleep where baby_id=p_baby and deleted_at is null and endtime<=p_at order by endtime desc,id limit 1;
   if p_action='start' then
     insert into public.settling_attempts(id,baby_id,caregiver,source_id,started_at,revision)
      values(p_id,p_baby,p_owner,prior,p_at,p_revision);
   else
     update public.settling_attempts set started_at=p_at,source_id=prior,revision=p_revision,updated_at=now() where id=p_id;
   end if;
 elsif p_action='cancel' then
   update public.settling_attempts set ended_at=p_at,status='interrupted',revision=p_revision,updated_at=now() where id=p_id;
 elsif p_action='finish' then
   if p_at<a.started_at or exists(select from public.sleep where baby_id=p_baby and deleted_at is null
      and (endtime is null or endtime>a.started_at)) then raise exception 'overlap'; end if;
   -- Leave the active set before firing the legacy insert trigger.
   update public.settling_attempts set status='invalid' where id=p_id;
   insert into public.sleep(id,baby_id,sleep_type,starttime,created_by_user_id,updated_by_user_id)
    values(p_id,p_baby,'sleep',p_at,p_owner,p_owner);
   update public.settling_attempts set ended_at=p_at,status='success',sleep_id=p_id,revision=p_revision,updated_at=now() where id=p_id;
 else raise exception 'unknown action';
 end if;
end $$;
revoke all on function public.settle(uuid,uuid,text,timestamptz,uuid,uuid,uuid) from public,anon;
grant execute on function public.settle(uuid,uuid,text,timestamptz,uuid,uuid,uuid) to authenticated;
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime') then
   alter publication supabase_realtime add table public.settling_attempts;
 end if;
end $$;
commit;
