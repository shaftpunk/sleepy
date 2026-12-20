/* Builds the schema the proposed SQL (supabase/proposed/) needs, from the real
   migrations, on PGlite (default) or on a given real PostgreSQL client.
   Synthetic data only. */
const fs = require('node:fs');
const { householdDatabase, uuid } = require('./household-database.cjs');

const [owner, parent, outsider, household, otherHousehold, baby, otherBaby] = Array.from({ length: 7 }, (_, i) => uuid(i + 1));
const proposed = name => fs.readFileSync('supabase/proposed/' + name + '.sql', 'utf8');

async function database(withProposed, client) {
  const db = await householdDatabase(client);
  for (const id of [owner, parent, outsider]) await db.query('insert into auth.users(id) values($1)', [id]);
  await db.query("insert into households(id,name,created_by_user_id) values($1,'Family',$3),($2,'Other',$4)", [household, otherHousehold, owner, outsider]);
  for (const [h, user, role] of [[household, owner, 'owner'], [household, parent, 'parent'], [otherHousehold, outsider, 'owner']])
    await db.query('insert into household_members(household_id,user_id,role) values($1,$2,$3)', [h, user, role]);
  await db.query("insert into babies(id,name,created_by_user_id) values($1,'Baby',$3),($2,'Other baby',$4)", [baby, otherBaby, owner, outsider]);
  await db.query('insert into baby_households(baby_id,household_id) values($1,$2),($3,$4)', [baby, household, otherBaby, otherHousehold]);
  await db.exec(`alter table sleep add column sleep_type text, add column created_by_user_id uuid, add column updated_by_user_id uuid, add column updated_at timestamptz default now();
    alter table feed add column starttime timestamptz, add column endtime timestamptz, add column deleted_at timestamptz;
    create table public.notification_settings(id uuid primary key, baby_id uuid, user_id uuid, feeding_reminder_enabled boolean not null default false,
      feeding_reminder_minutes integer, last_feeding_notification_for uuid, updated_at timestamptz default now());
    create table public.push_subscriptions(id uuid primary key, user_id uuid, endpoint text, p256dh text, auth text);`);
  await db.exec(fs.readFileSync('supabase/migrations/20261213090000_sleep_breaks.sql', 'utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20261218090000_notification_isolation.sql', 'utf8').replace(/revoke insert, update, delete, truncate, references, trigger on public\.short_wakes[^;]*;/, ''));
  if (withProposed) for (const name of ['20261223090000_performance_indexes', '20261223091000_incremental_break_invalidation', '20261223092000_recent_short_wakes', '20261223093000_due_feeding_reminders'])
    await db.exec(proposed(name));
  return db;
}

module.exports = { database, proposed, owner, parent, outsider, household, otherHousehold, baby, otherBaby };
