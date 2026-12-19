-- Load only into a disconnected restored database. No permanent objects.
-- Supply authenticated ledger entries in completion order as bound parameters.
create function pg_temp.replay_erasure(
  subject uuid, ticket uuid, sole_households uuid[], exclusive_babies uuid[], successors jsonb
) returns text language plpgsql security invoker set search_path='' as $$
begin
  if current_user <> 'postgres' or auth.uid() is not null
     or current_setting('sleepy.restore',true) is distinct from 'offline'
     or subject is null or ticket is null then raise insufficient_privilege; end if;
  if not exists(select from auth.users where id=subject) then
    if exists(select from public.households where id=any(sole_households))
       or exists(select from public.babies where id=any(exclusive_babies)) then
      raise exception 'Incomplete restore cleanup';
    end if;
    return 'absent';
  end if;
  -- Missing, expired or superseded requests and proofs require operator review.
  perform private.complete_account_erasure(subject,ticket,sole_households,exclusive_babies,successors);
  return 'replayed';
end $$;
