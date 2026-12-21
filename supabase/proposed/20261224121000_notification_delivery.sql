-- After notification_languages. No scheduler. Only existing eligible recipients
-- are passed by the service. Never expose the service RPC through client grants.
begin;
create table private.notification_pairs (
  owner_id uuid not null references auth.users(id) on delete cascade,
  web_hash bytea not null,
  native_id uuid not null references public.native_push_tokens(installation_id) on delete cascade,
  primary key(owner_id, web_hash)
);
create table private.notification_links (
  native_id uuid primary key references public.native_push_tokens(installation_id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  code uuid not null unique, expires timestamptz not null
);
create table private.notification_claims (
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_hash bytea not null, attempts smallint not null default 1, retry_after timestamptz, claimed timestamptz not null default now(),
  primary key(owner_id,event_hash)
);
create index notification_claim_age on private.notification_claims(claimed);
revoke all on private.notification_pairs, private.notification_links, private.notification_claims from public,anon,authenticated;

create function public.notification_link(p_installation_id uuid,p_installation_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c uuid:=gen_random_uuid();
begin
  if not exists(select from public.native_push_tokens where user_id=u and enabled
    and installation_id=p_installation_id and installation_key_hash=encode(sha256(convert_to(p_installation_key,'UTF8')),'hex'))
    then raise exception 'Registration unavailable'; end if;
  insert into private.notification_links values(p_installation_id,u,c,now()+interval '5 minutes')
    on conflict(native_id) do update set owner_id=u,code=c,expires=excluded.expires;
  return c;
end $$;

create function public.notification_pair(p_endpoint text,p_code uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); n uuid; h bytea:=sha256(convert_to(p_endpoint,'UTF8'));
begin
  if not exists(select from public.push_subscriptions where user_id=u and endpoint=p_endpoint)
    then return false; end if;
  if p_code is null then
    delete from private.notification_pairs where owner_id=u and web_hash=h;
    return true;
  end if;
  delete from private.notification_links where owner_id=u and code=p_code and expires>now()
    returning native_id into n;
  if n is null then return false; end if;
  insert into private.notification_pairs values(u,h,n)
    on conflict(owner_id,web_hash) do update set native_id=n;
  return true;
end $$;

-- Remove stale bindings on removal, rotation or account transfer.
create function private.forget_notification_pair() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and new.user_id is not distinct from old.user_id
     and new.endpoint is not distinct from old.endpoint then return null; end if;
  delete from private.notification_pairs where owner_id=old.user_id and web_hash=sha256(convert_to(old.endpoint,'UTF8'));
  return null;
end $$;
create trigger forget_notification_pair after delete or update of endpoint,user_id on public.push_subscriptions
for each row when (old.user_id is not null) execute function private.forget_notification_pair();

-- One atomic reservation per recipient/event covers all their devices, even
-- across concurrent workers. No automatic replay after uncertain transport.
create function public.claim_notification_routes(p_users uuid[],p_event text)
returns table(recipient uuid,locale text,devices jsonb,browsers jsonb)
language plpgsql security definer set search_path='' as $$
begin
  if length(p_event) not between 1 and 240 then raise exception 'Invalid event'; end if;
  delete from private.notification_claims where ctid in
    (select ctid from private.notification_claims where claimed<now()-interval '30 days' order by claimed limit 64);
  return query
  with targets as materialized (
    select u, coalesce(l.language,'en') lang,
      (select jsonb_agg(jsonb_build_object('installation_id',n.installation_id,'revision',n.revision,'device_token',n.device_token))
       from public.native_push_tokens n where n.user_id=u and n.enabled and n.environment='production'
         and n.topic='no.strandeconsulting.sleepy') ios,
      (select jsonb_agg(jsonb_build_object('id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,'paired',p.native_id))
       from public.push_subscriptions s left join private.notification_pairs p on p.owner_id=s.user_id
         and p.web_hash=sha256(convert_to(s.endpoint,'UTF8')) where s.user_id=u) web
    from (select distinct unnest(p_users) u) a left join public.notification_languages l on l.user_id=u
  ), won as (
    insert into private.notification_claims(owner_id,event_hash)
    select u,sha256(convert_to(p_event,'UTF8')) from targets where ios is not null or web is not null
    order by u on conflict(owner_id,event_hash) do update
      set attempts=notification_claims.attempts+1, retry_after=null, claimed=now()
      where notification_claims.attempts<3 and notification_claims.retry_after<=now()
    returning owner_id
  )
  select t.u,t.lang,coalesce(t.ios,'[]'::jsonb),coalesce(t.web,'[]'::jsonb)
    from targets t join won w on w.owner_id=t.u;
end $$;
-- Only a definite rejection on every attempted route can open a retry.
-- The existing minute tick supplies retries. No new worker or timer.
create function public.retry_rejected_reminder(p_user uuid,p_event text)
returns void language sql security definer set search_path='' as $$
  update private.notification_claims set retry_after=now()+
    case attempts when 1 then interval '1 minute' else interval '5 minutes' end
    where owner_id=p_user and event_hash=sha256(convert_to(p_event,'UTF8'))
      and p_event like 'feeding:%' and attempts<3 and retry_after is null;
$$;
revoke all on function public.retry_rejected_reminder(uuid,text) from public,anon,authenticated;
grant execute on function public.retry_rejected_reminder(uuid,text) to service_role;
revoke all on function public.notification_link(uuid,text), public.notification_pair(text,uuid),
  public.claim_notification_routes(uuid[],text) from public,anon,authenticated;
grant execute on function public.notification_link(uuid,text), public.notification_pair(text,uuid) to authenticated;
grant execute on function public.claim_notification_routes(uuid[],text) to service_role;
commit;
