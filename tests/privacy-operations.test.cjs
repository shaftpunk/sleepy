const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { householdDatabase, asUser, uuid } = require('./helpers/household-database.cjs');

test('privacy safeguards limit authority, rights requests and retention to their intended roles',
  { skip: !process.env.SLEEPY_TEST_PGLITE }, async () => {
    const db = await householdDatabase();
    const owner = uuid(512);
    const other = uuid(513);
    const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
    try {
      await db.exec(`
        create table public.sleep_sound_events(ended_at timestamptz);
        create table public.prediction_observations(captured_at timestamptz);
        grant insert on public.babies to authenticated;
        insert into auth.users(id) values ('${owner}'),('${other}');
      `);
      await db.exec(fs.readFileSync('supabase/migrations/20261218120000_privacy_launch_safeguards.sql', 'utf8'));
      await db.exec(fs.readFileSync('supabase/migrations/20261219120000_legacy_creation_notice.sql', 'utf8'));
      await asUser(db, owner);
      await assert.rejects(scalar("select create_household_with_baby(household_name=>'Legacy',baby_name=>'Child',baby_birth_date=>null)"),
        e => /Update Sleepy to add a child/.test(e.message));
      await assert.rejects(scalar("select create_baby_for_household(target_household_id=>gen_random_uuid(),baby_name=>'Child',baby_birth_date=>null)"),
        e => /Update Sleepy/.test(e.message));
      await asUser(db, null, 'postgres');
      assert.equal(await scalar('select count(*)::int from public.babies'), 0);
      assert.equal(await scalar('select count(*)::int from private.guardian_authority'), 0);
      await asUser(db, owner);
      const create = "select create_household_with_baby('Fixture','Child',null,$1,$2)";
      await assert.rejects(scalar(create, [false,'guardian']));
      await assert.rejects(scalar(create, [true,null]));
      assert.equal(await scalar("select has_table_privilege('babies','insert')"), false);
      const result = await scalar(create, [true,'guardian']);
      assert.ok(result.baby_id);
      assert.equal(await scalar("select has_function_privilege('private.create_baby_for_household(uuid,text,date)','execute')"), false);
      await asUser(db, other);
      await assert.rejects(scalar("select create_baby_for_household($1,'Child',null,true,'guardian')",[result.household_id]));
      await assert.rejects(scalar("select submit_privacy_request($1,'access')",[owner]));
      await assert.rejects(scalar("select submit_privacy_request($1,'invalid')",[other]));
      const ticket = await scalar("select submit_privacy_request($1,'access')",[other]);
      assert.equal(await scalar("select submit_privacy_request($1,'access')",[other]),ticket);
      await assert.rejects(db.query('select * from private.privacy_requests'));
      await assert.rejects(db.query('select * from private.run_privacy_retention(true)'));
      await asUser(db,null,'anon');
      await assert.rejects(scalar("select submit_privacy_request($1,'access')",[other]));
      await asUser(db,null,'postgres');
      assert.equal(await scalar('select count(*)::int from private.guardian_authority'),1);
      await db.exec(`
        insert into public.sleep_sound_events values (now()-interval '91 days'),(now());
        insert into public.prediction_observations values (now()-interval '91 days');
        insert into private.privacy_retention_holds values ('prediction_observations',now()-interval '1 day');
        update private.privacy_requests set received_at=now()-interval '14 months',closed_at=now()-interval '13 months';
      `);
      const summary = async apply => Object.fromEntries((await db.query(
        'select * from private.run_privacy_retention($1)',[apply])).rows.map(x=>[x.category,Number(x.affected)]));
      assert.deepEqual(await summary(false),{invitations:0,sound_events:1,prediction_observations:0,rights_cases:1});
      assert.equal(await scalar('select count(*)::int from public.sleep_sound_events'),2);
      assert.deepEqual(await summary(true),{invitations:0,sound_events:1,prediction_observations:0,rights_cases:1});
      assert.equal(await scalar('select count(*)::int from public.sleep_sound_events'),1);
      assert.equal(await scalar('select count(*)::int from public.prediction_observations'),1);
      await db.exec(`
        alter table feed add column deleted_at timestamptz;
        alter table sleep_sound_events add column sleep_id uuid references sleep on delete cascade;
        alter table prediction_observations add column source_sleep_id uuid references sleep on delete cascade;
        create table sleep_breaks(sleep_id uuid,previous_id uuid);
        create table settling_attempts(sleep_id uuid,source_id uuid);
        create table notification_settings(last_feeding_notification_for uuid);
        create table push_subscriptions(updated_at timestamptz);
        create table native_push_tokens(installation_id uuid primary key,last_seen_at timestamptz);
        create table live_activity_tokens(installation_id uuid references native_push_tokens on delete cascade,
          sleep_id uuid references sleep on delete cascade,expires_at timestamptz);
        insert into sleep(id,baby_id,deleted_at) values ('${uuid(514)}','${result.baby_id}',now()-interval '31 days');
        update prediction_observations set source_sleep_id='${uuid(514)}';
        insert into feed values (gen_random_uuid(),'${result.baby_id}',now()-interval '31 days'),
          (gen_random_uuid(),'${result.baby_id}',now()-interval '29 days');
        insert into push_subscriptions values(now()-interval '91 days'),(now());
        insert into native_push_tokens values ('${uuid(515)}',now()-interval '91 days');
        insert into live_activity_tokens values ('${uuid(515)}','${uuid(514)}',now()-interval '1 day');
      `);
      await db.exec(fs.readFileSync('supabase/migrations/20261218130000_privacy_retention_completion.sql','utf8'));
      await db.exec("insert into private.privacy_retention_holds values ('expired_live_activity',now())");
      const applyDevices = () => db.query('select * from private.run_privacy_retention(true,true)');
      assert.equal((await summary(false)).soft_deleted_feed,1);
      assert.equal(await scalar('select count(*)::int from feed'),2);
      await summary(true);
      assert.equal(await scalar('select count(*)::int from push_subscriptions'),2);
      await applyDevices();
      for (const table of ['sleep','feed','push_subscriptions','live_activity_tokens','native_push_tokens'])
        assert.equal(await scalar('select count(*)::int from '+table),1);
      await db.exec("delete from private.privacy_retention_holds where category='expired_live_activity'");
      await applyDevices();
      assert.equal((await summary(false)).soft_deleted_sleep,0);
      await db.exec("delete from private.privacy_retention_holds where category='prediction_observations'");
      await applyDevices();
      for (const table of ['sleep','live_activity_tokens','native_push_tokens'])
        assert.equal(await scalar('select count(*)::int from '+table),0);
      assert.equal(await scalar('select count(*)::int from private.privacy_retention_audit'),36);
    } finally { await db.close(); }
  });
