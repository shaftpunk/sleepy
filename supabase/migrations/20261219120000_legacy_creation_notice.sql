begin;

-- Transitional notice for clients built before the guardian authority statement.
-- Their three-argument calls create nothing and return a readable update message
-- instead of "function not found". No authority statement is inferred.
create function public.create_household_with_baby(
  household_name text, baby_name text, baby_birth_date date
) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Oppdater Sleepy for å legge til et barn. Update Sleepy to add a child.'
    using errcode = 'P0001', hint = 'update_required';
end $$;

create function public.create_baby_for_household(
  target_household_id uuid, baby_name text, baby_birth_date date
) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Oppdater Sleepy for å legge til et barn. Update Sleepy to add a child.'
    using errcode = 'P0001', hint = 'update_required';
end $$;

revoke all on function public.create_household_with_baby(text,text,date) from public,anon,service_role;
revoke all on function public.create_baby_for_household(uuid,text,date) from public,anon,service_role;
grant execute on function public.create_household_with_baby(text,text,date) to authenticated;
grant execute on function public.create_baby_for_household(uuid,text,date) to authenticated;

commit;
