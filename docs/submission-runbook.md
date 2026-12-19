# Sleepy 1.0 submission and release runbook

Every SQL block below writes to production. **Run only after explicit approval of that step.** Each block aborts unless its guard matches exactly one synthetic target.

## A. Review account (owner, about 10 minutes)

1. On your iPhone with build 54 (TestFlight), sign out and choose to create an account with **email**. Use a new address you control that is not your personal one (for example a new alias). Choose a password used nowhere else.
2. Confirm the email if asked, then sign in.
3. Create family **Demo family**. Child: **Emma**, date of birth **15.08.2026**. Complete all three confirmations.
4. Sign out. Tell Claude when done (do not send the password; it goes only into App Store Connect).

## B. Synthetic demo data (Claude, after approval)

Adds 14 days of entries for Emma in Demo family only. Completed sleeps only, so no notifications are sent.

```sql
begin;
create temp table demo on commit drop as
  select h.id household_id, m.user_id, bh.baby_id
  from public.households h
  join public.household_members m on m.household_id = h.id and m.role = 'owner'
  join public.baby_households bh on bh.household_id = h.id
  join public.babies b on b.id = bh.baby_id and b.name = 'Emma'
  where h.name = 'Demo family' and h.created_at > now() - interval '7 days';
do $$ begin
  if (select count(*) from demo) <> 1
     or (select count(*) from public.household_members where household_id = (select household_id from demo)) <> 1
     or exists (select 1 from public.sleep where baby_id = (select baby_id from demo))
  then raise exception 'Guard failed: expected exactly one new single-member Demo family with an empty log'; end if;
end $$;
select set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true) from demo;
with days as (select d, ((d * 7) % 20) j, (date_trunc('day', now() at time zone 'Europe/Oslo') - make_interval(days => d)) as base from generate_series(1, 14) d),
s(start_h, start_m, mins) as (values (9,0,75),(12,45,90),(16,30,40),(19,30,660))
insert into public.sleep (baby_id, sleep_type, starttime, endtime, durationminutes, created_by_user_id, updated_by_user_id)
select demo.baby_id, 'sleep',
  ((days.base + make_interval(hours => s.start_h, mins => s.start_m + days.j)) at time zone 'Europe/Oslo'),
  ((days.base + make_interval(hours => s.start_h, mins => s.start_m + days.j + s.mins - days.j / 2)) at time zone 'Europe/Oslo'),
  s.mins - days.j / 2, demo.user_id, demo.user_id
from demo, days, s;
with days as (select d, ((d * 11) % 25) j, (date_trunc('day', now() at time zone 'Europe/Oslo') - make_interval(days => d)) as base from generate_series(1, 14) d),
f(h, m, t, side, ml) as (values (6,45,'bottle',null,150),(10,30,'breast','left',null),(14,30,'bottle',null,150),(18,45,'breast','right',null))
insert into public.feed (baby_id, feedtype, side, amountml, starttime, created_by_user_id, updated_by_user_id)
select demo.baby_id, f.t, f.side, f.ml, ((days.base + make_interval(hours => f.h, mins => f.m + days.j)) at time zone 'Europe/Oslo'), demo.user_id, demo.user_id
from demo, days, f;
with days as (select d, ((d * 5) % 30) j, (date_trunc('day', now() at time zone 'Europe/Oslo') - make_interval(days => d)) as base from generate_series(1, 14) d),
c(h, t) as (values (7,'wet'),(11,'dirty'),(15,'wet'),(19,'both'))
insert into public.diaper_changes (baby_id, type, changed_at, created_by)
select demo.baby_id, c.t, ((days.base + make_interval(hours => c.h, mins => days.j)) at time zone 'Europe/Oslo'), demo.user_id
from demo, days, c;
select (select count(*) from public.sleep where baby_id = (select baby_id from demo)) sleeps,
       (select count(*) from public.feed where baby_id = (select baby_id from demo)) feeds,
       (select count(*) from public.diaper_changes where baby_id = (select baby_id from demo)) diapers;
commit;
```

Expected: 56 sleeps, 56 feeds, 56 diaper changes.

## C. Reviewer subscription setup (Claude, after approval, just before Submit)

While global enforcement is off, every household has Plus for free and the reviewer would see no purchase. This makes **only Demo family** behave as paid: the purchase buttons show, and the reviewer's sandbox purchase unlocks Plus. Valid for 30 days (database maximum). If review is still open after day 25, renew with the same block.

```sql
begin;
create temp table demo on commit drop as
  select h.id household_id from public.households h
  where h.name = 'Demo family' and h.created_at > now() - interval '45 days'
    and (select count(*) from public.household_members m where m.household_id = h.id) = 1;
do $$ begin if (select count(*) from demo) <> 1 then raise exception 'Guard failed'; end if; end $$;
insert into private.plus_enforcement_overrides (household_id, reason, expires_at)
  select household_id, 'App Review demo household', now() + interval '30 days' from demo
  on conflict (household_id) do update set expires_at = excluded.expires_at, reason = excluded.reason;
insert into private.sandbox_test_households (household_id, reason, approval_reference, expires_at)
  select household_id, 'App Review sandbox purchases', 'Owner approval for App Review', now() + interval '30 days' from demo
  on conflict (household_id) do update set expires_at = now() + interval '30 days', created_at = statement_timestamp();
select (select count(*) from private.plus_enforcement_overrides) overrides,
       (select count(*) from private.sandbox_test_households) sandbox,
       (select enabled from private.plus_gate) gate;
commit;
```

Expected: overrides 1, sandbox 1, gate false.

**Removal (after the app is approved, or on rejection when no resubmission follows):**

```sql
delete from private.sandbox_test_households where household_id = (select id from public.households where name = 'Demo family');
delete from private.plus_enforcement_overrides where household_id = (select id from public.households where name = 'Demo family');
```

## D. Release day (after Apple approval; each step needs approval)

1. **Pre-check (read-only):** gate false; 0 open webhook events; latest backup under 24 hours old.
2. **Existing households:** decide whether current households keep Plus (complimentary grant) or move to Free. For each approved household:

   ```sql
   insert into private.household_access_grants (household_id, source, environment, status, valid_from, valid_until, issued_by, provenance)
   values ('<household uuid>', 'beta', 'production', 'active', now(), now() + interval '6 months', 'owner', '{"reason":"launch thank-you"}');
   ```

3. **Activate enforcement:**

   ```sql
   update private.plus_gate set enabled = true where singleton returning enabled;
   ```

4. **Verify:** a Free household shows the purchase buttons and loses Plus features; granted households keep Plus; Demo family unchanged.
5. **Release** version 1.0 manually in App Store Connect.
6. **First real purchase (recommended):** buy monthly yourself in the live app. Check activation within a minute, then cancel in Apple settings. This is the first check of the production (non-sandbox) purchase path.
7. **Rollback (any time):** everyone gets Plus again; no data is lost.

   ```sql
   update private.plus_gate set enabled = false where singleton returning enabled;
   ```

8. Remove the review household setup (C, removal).

## E. Backup restore drill (owner starts, Claude verifies; can run during review)

1. Supabase dashboard → project → Database → Backups → newest daily backup → **Restore to a new project** (not "Restore" on the existing project). Name it `sleepy-restore-drill`, same region, smallest compute. This creates a temporary copy of real data and costs a small amount while it exists.
2. When it is ready, give Claude the new project ref (not keys).
3. Claude compares read-only counts (households, children, memberships, sleeps, feeds, migrations) against production at backup time.
4. Delete the drill project the same day (Settings → General → Delete project). Record the result in the privacy workstream (decision 8).

## F. RevenueCat dashboard check (owner, 5 minutes, before Submit)

Verified from production: the webhook receives and processes sandbox purchase, renewal, cancellation, expiration and transfer events (none open). Webhook and maintenance functions are active.

Confirm in the RevenueCat dashboard:
1. Project → Apps: the iOS app uses bundle ID `no.strandeconsulting.sleepy` and has a valid **In-App Purchase key** (App Store Connect API) uploaded.
2. Products: `sleepy_plus_monthly` and `sleepy_plus_yearly` both exist and are attached to entitlement **plus**.
3. Offerings: **default** is the current offering with `$rc_monthly` → monthly and `$rc_annual` → yearly.
4. Integrations → Webhooks: one webhook to the Supabase `revenuecat-webhook` function, with an authorization header set, for both production and sandbox events.
5. App Store Connect → Subscriptions: both products in group "Sleepy Plus", status **Ready to Submit**, with a price for Norway and a review screenshot.
