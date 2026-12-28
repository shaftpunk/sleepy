begin;
alter table public.notification_languages add column event_previews boolean not null default false;
create function public.claim_notification_previews(p_users uuid[],p_event text)
returns table(recipient uuid,locale text,devices jsonb,browsers jsonb,event_previews boolean)
language sql security invoker set search_path='' as $$
  select r.*, coalesce(l.event_previews,false)
  from public.claim_notification_routes(p_users,p_event) r
  left join public.notification_languages l on l.user_id=r.recipient
$$;
revoke all on function public.claim_notification_previews(uuid[],text) from public,anon,authenticated;
grant execute on function public.claim_notification_previews(uuid[],text) to service_role;
commit;
