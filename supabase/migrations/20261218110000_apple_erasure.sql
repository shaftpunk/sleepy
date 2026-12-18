begin;
create table private.apple_erasure_proofs (
  request_id uuid primary key references private.account_erasure_requests(request_id)
    on delete cascade on update cascade,
  revoked_at timestamptz not null default now()
);
alter table private.apple_erasure_proofs enable row level security;
revoke all on private.apple_erasure_proofs from public,anon,authenticated,service_role;

create function public.record_apple_erasure(p_subject uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare ticket uuid;
begin
  if not exists(select from auth.identities where user_id=p_subject and provider='apple')
    then raise insufficient_privilege; end if;
  insert into private.account_erasure_requests as pending(user_id) values(p_subject)
    on conflict(user_id) do update set requested_at=now()
    returning request_id into ticket;
  insert into private.apple_erasure_proofs(request_id) values(ticket)
    on conflict(request_id) do update set revoked_at=now();
  return ticket;
end $$;
revoke all on function public.record_apple_erasure(uuid) from public,anon,authenticated;
grant execute on function public.record_apple_erasure(uuid) to service_role;

alter function private.complete_account_erasure(uuid,uuid,uuid[],uuid[],jsonb)
  rename to complete_reviewed_erasure;
create function private.complete_account_erasure(
  subject uuid, ticket uuid, sole_households uuid[], exclusive_babies uuid[], successors jsonb
) returns void language plpgsql security invoker set search_path='' as $$
begin
  if current_user <> 'postgres' or auth.uid() is not null then raise insufficient_privilege; end if;
  perform 1 from private.account_erasure_requests where request_id=ticket and user_id=subject for update;
  if not found then raise exception 'No matching pending request'; end if;
  perform 1 from auth.users where id=subject for update;
  if exists(select from auth.identities where user_id=subject and provider='apple')
    and not exists(select from private.apple_erasure_proofs p
      join private.account_erasure_requests r using(request_id)
      where r.user_id=subject and r.request_id=ticket and p.revoked_at>now()-interval '30 days'
        and not exists(select from auth.identities i where i.user_id=subject and i.provider='apple'
          and i.last_sign_in_at>p.revoked_at))
    then raise exception 'Recent Apple revocation required'; end if;
  perform private.complete_reviewed_erasure(subject,ticket,sole_households,exclusive_babies,successors);
end $$;
revoke all on function private.complete_account_erasure(uuid,uuid,uuid[],uuid[],jsonb)
  from public,anon,authenticated,service_role;
commit;
