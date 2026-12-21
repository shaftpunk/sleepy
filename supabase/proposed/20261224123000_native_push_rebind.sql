-- Requires notification_delivery. Preserve the function signature, owner and ACL.
begin;
create or replace function public.set_native_push_registration(
  p_installation_id uuid, p_installation_key text, p_revision bigint,
  p_device_token text default null, p_enabled boolean default false
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  key_hash text;
  existing public.native_push_tokens;
  previous public.native_push_tokens;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  if p_installation_key is null or p_installation_key !~ '^[a-f0-9]{64}$'
    or p_revision is null or p_revision <= 0 or p_enabled is null then
    raise exception 'Invalid registration';
  end if;
  if p_enabled and (p_device_token is null or p_device_token !~ '^[a-fA-F0-9]+$'
    or char_length(p_device_token) not between 32 and 512) then
    raise exception 'Invalid device token';
  end if;
  key_hash := encode(sha256(convert_to(p_installation_key, 'UTF8')), 'hex');
  -- Serialize creation as well as updates of the same installation.
  perform pg_advisory_xact_lock(hashtextextended(p_installation_id::text, 0));
  -- Serialize competing requests for an address, lock both rows in stable order.
  if p_enabled then
    perform pg_advisory_xact_lock(hashtextextended(lower(p_device_token), 61));
    perform 1 from public.native_push_tokens
      where installation_id=p_installation_id or
        (topic='no.strandeconsulting.sleepy' and environment='production' and device_token=lower(p_device_token))
      order by installation_id for update;
  end if;
  select * into existing from public.native_push_tokens where installation_id = p_installation_id for update;
  if found then
    if existing.installation_key_hash <> key_hash then raise exception 'Invalid installation credential'; end if;
    if p_revision <= existing.revision then return false; end if;
  end if;
  if p_enabled then
    select * into previous from public.native_push_tokens
      where topic='no.strandeconsulting.sleepy' and environment='production'
        and device_token=lower(p_device_token) and installation_id<>p_installation_id for update;
    if found then
      -- A token alone never authorizes a transfer across accounts.
      if previous.user_id is distinct from uid or not previous.enabled then
        raise exception 'Registration unavailable';
      end if;
      -- Retire the superseded identity permanently, including delayed writes.
      update public.native_push_tokens set enabled=false, device_token=null, user_id=null,
        revision=9223372036854775807, updated_at=now()
        where installation_id=previous.installation_id;
      delete from private.notification_links where native_id=previous.installation_id;
    end if;
  end if;
  insert into public.native_push_tokens (
    installation_id, installation_key_hash, user_id, device_token, revision, enabled
  ) values (
    p_installation_id, key_hash, case when p_enabled then uid else null end,
    case when p_enabled then lower(p_device_token) else null end, p_revision, p_enabled
  ) on conflict (installation_id) do update set
    user_id = excluded.user_id, device_token = excluded.device_token,
    revision = excluded.revision, enabled = excluded.enabled,
    updated_at = now(), last_seen_at = now();
  if previous.installation_id is not null then
    update private.notification_pairs set native_id=p_installation_id
      where native_id=previous.installation_id and owner_id=uid;
  end if;
  return true;
end;
$$;
commit;
