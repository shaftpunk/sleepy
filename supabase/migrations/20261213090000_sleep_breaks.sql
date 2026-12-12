begin;
create table public.sleep_breaks(
 sleep_id uuid primary key references public.sleep on delete cascade,
 previous_id uuid not null references public.sleep on delete cascade,
 baby_id uuid not null references public.babies on delete cascade,
 continued boolean not null, revision uuid not null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check (sleep_id<>previous_id)
);
alter table public.sleep_breaks enable row level security;
revoke all on public.sleep_breaks from public,anon,authenticated;
grant select on public.sleep_breaks to authenticated;
create policy read_breaks on public.sleep_breaks for select to authenticated using
(private.has_baby_role(baby_id,array['owner','parent','caregiver','viewer']));

create view public.short_wakes with(security_invoker=true) as
with ordered as (
 select baby_id,id sleep_id,starttime onset,endtime,
 lag(id) over w previous_id,lag(endtime) over w wake,lag(starttime) over w began
 from public.sleep where deleted_at is null window w as(partition by baby_id order by starttime,id)
)
select o.*,b.continued,b.revision from ordered o left join public.sleep_breaks b using(baby_id,sleep_id,previous_id)
where onset>=wake and onset<wake+interval '20 minutes' and began<wake;
revoke all on public.short_wakes from public,anon;
grant select on public.short_wakes to authenticated;

create function public.confirm_break(child uuid,current_id uuid,prior_id uuid,answer boolean,expected uuid,token uuid,actor uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare old_revision uuid;
begin
 if actor is distinct from auth.uid() or not coalesce(private.has_baby_role(child,array['owner','parent','caregiver']),false)
 then raise insufficient_privilege; end if;
 perform 1 from public.sleep where baby_id=child and id in(current_id,prior_id) order by id for update;
 if not exists(select from public.sleep where id=current_id and baby_id=child) then return false; end if;
 if not exists(select from public.short_wakes where baby_id=child and sleep_id=current_id and previous_id=prior_id)
 then raise exception 'stale gap'; end if;
 select revision into old_revision from public.sleep_breaks where sleep_id=current_id;
 if old_revision=token then return true; end if;
 if old_revision is distinct from expected then raise exception 'changed'; end if;
 insert into public.sleep_breaks(sleep_id,previous_id,baby_id,continued,revision)
 values(current_id,prior_id,child,answer,token)
 on conflict(sleep_id) do update set continued=excluded.continued,revision=excluded.revision,updated_at=now();
 return true;
end $$;
revoke all on function public.confirm_break from public,anon;
grant execute on function public.confirm_break to authenticated;

create function private.invalidate_breaks() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.sleep_breaks b where (b.baby_id=new.baby_id or b.sleep_id=new.id or b.previous_id=new.id)
 and not exists(select from public.short_wakes w where w.sleep_id=b.sleep_id and w.previous_id=b.previous_id and w.baby_id=b.baby_id);
 return new;
end $$;
create trigger validate_breaks after insert or update of baby_id,starttime,endtime,deleted_at on public.sleep
 for each row execute function private.invalidate_breaks();
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime') then
 alter publication supabase_realtime add table public.sleep_breaks;
 end if;
end $$;
commit;
