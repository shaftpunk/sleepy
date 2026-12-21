begin;
create table public.notification_languages (
  user_id uuid primary key references auth.users(id) on delete cascade,
  language text not null check (language in ('no','en','da','sv','fi','de','es','fr','it','pl'))
);
alter table public.notification_languages enable row level security;
revoke all on public.notification_languages from public, anon, authenticated;
grant select, insert, update on public.notification_languages to authenticated;
grant select on public.notification_languages to service_role;
create policy own_notification_language on public.notification_languages
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
commit;
