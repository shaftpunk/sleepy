begin;
-- RLS does not constrain TRUNCATE. Client roles need row operations only.
revoke truncate, references, trigger on public.profiles, public.households,
  public.household_members, public.baby_households, public.babies, public.feed,
  public.sleep, public.push_subscriptions, public.notification_settings
  from public, anon, authenticated;
revoke all on public.notification_settings, public.push_subscriptions from public,anon;
revoke insert, update, delete, truncate, references, trigger on public.short_wakes
  from public,anon,authenticated;
-- Restrictive guards also constrain existing permissive legacy policies.
alter table public.push_subscriptions enable row level security;
alter table public.notification_settings enable row level security;
-- Existing legacy rows are untouched. Reject new orphan rows even with a
-- still-valid access token after account erasure.
alter table public.push_subscriptions add constraint push_account_fk
  foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.notification_settings add constraint settings_account_fk
  foreign key (user_id) references auth.users(id) on delete cascade not valid;
create policy require_push_owner on public.push_subscriptions as restrictive
  for all to public using (user_id = auth.uid())
  with check (user_id = auth.uid());
create policy require_setting_membership on public.notification_settings as restrictive
  for all to public using (user_id = auth.uid() and private.can_access_baby(baby_id))
  with check (user_id = auth.uid() and private.can_access_baby(baby_id));

-- A service client bypasses RLS. Re-evaluate membership even for old preferences.
create function public.feeding_reminder_member(p_user uuid, p_baby uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (select from public.household_members m
    join public.baby_households b using(household_id)
    where m.user_id=p_user and b.baby_id=p_baby)
$$;
revoke all on function public.feeding_reminder_member(uuid,uuid) from public,anon,authenticated;
grant execute on function public.feeding_reminder_member(uuid,uuid) to service_role;
commit;
