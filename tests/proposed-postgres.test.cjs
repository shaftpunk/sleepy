/* Tests of the PROPOSED (unapplied) SQL in supabase/proposed/ on a real,
   local, throw-away PostgreSQL server: real concurrent connections, row locks,
   transaction rollback and multi-device writes, which the in-memory PGlite
   tests (tests/proposed-db.test.cjs) cannot exercise.
   Every database is created from the real migrations, filled with synthetic
   data only, and deleted with the server at the end.
   Skipped unless SLEEPY_TEST_POSTGRES points to a folder whose node_modules
   contains `embedded-postgres` and `pg` (see supabase/proposed/README.md). */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { uuid, asUser } = require('./helpers/household-database.cjs');
const { database, owner, parent, outsider, baby, otherBaby } = require('./helpers/proposed-database.cjs');

const dir = process.env.SLEEPY_TEST_POSTGRES;
const skip = !dir;
let server, port, admin, dataDir, Client, databases = 0;

before(async () => {
  if (skip) return;
  ({ Client } = require(path.join(dir, 'node_modules', 'pg')));
  const { default: EmbeddedPostgres } = await import(pathToFileURL(path.join(dir, 'node_modules', 'embedded-postgres', 'dist', 'index.js')).href);
  port = 56000 + Math.floor(Math.random() * 2000);
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sleepy-pg-'));
  server = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password: 'local-test-only', port, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {} });
  await server.initialise();
  await server.start();
  admin = new Client({ host: 'localhost', port, user: 'postgres', password: 'local-test-only', database: 'postgres' });
  await admin.connect();
});

after(async () => {
  if (skip) return;
  await admin.end();
  await server.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const wrap = client => ({ raw: client, exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params), close: () => client.end() });

// A fresh database from the real migrations (+ proposals); returns a factory for more connections.
async function fresh(withProposed) {
  const name = `sleepy_test_${++databases}`;
  await admin.query(`create database ${name}`);
  const connect = async () => {
    const client = new Client({ host: 'localhost', port, user: 'postgres', password: 'local-test-only', database: name });
    await client.connect();
    return wrap(client);
  };
  const db = await database(withProposed, await connect());
  return { db, connect };
}

// Synthetic history: 5 sleeps a day with a confirmed 10-minute break per day.
async function seedHistory(db, child, days, end = '2026-06-01T00:00:00Z') {
  await db.query(`insert into public.sleep(id,baby_id,starttime,endtime)
    select md5($1::text||'-'||d||'-'||o.k)::uuid, $1::uuid, $3::timestamptz - make_interval(days=>d) + o.s, $3::timestamptz - make_interval(days=>d) + o.e
    from generate_series(1,$2::int) d,
    (values (0,interval '0 min',interval '60 min'),(1,interval '70 min',interval '120 min'),(2,interval '300 min',interval '390 min'),
            (3,interval '600 min',interval '660 min'),(4,interval '1140 min',interval '1430 min')) o(k,s,e)`, [child, days, end]);
  await db.query(`insert into public.sleep_breaks(sleep_id,previous_id,baby_id,continued,revision)
    select md5($1::text||'-'||d||'-1')::uuid, md5($1::text||'-'||d||'-0')::uuid, $1::uuid, d%2=0, gen_random_uuid()
    from generate_series(1,$2::int) d`, [child, days]);
}
const day = (child, d, k) => `md5('${child}-${d}-${k}')::uuid`;
const breaks = async db => (await db.query('select sleep_id,previous_id,baby_id,continued from sleep_breaks order by sleep_id')).rows;
const INVALID = `select b.sleep_id from public.sleep_breaks b where not exists(select from public.short_wakes w
  where w.sleep_id=b.sleep_id and w.previous_id=b.previous_id and w.baby_id=b.baby_id)`;

for (const version of ['today', 'proposed']) {
  test(`${version}: a rolled-back transaction restores sleeps and breaks exactly`, { skip }, async () => {
    const { db } = await fresh(version === 'proposed');
    await seedHistory(db, baby, 3);
    const before = { breaks: await breaks(db), sleeps: (await db.query('select * from sleep order by id')).rows };
    for (const statement of [
      `update sleep set starttime=starttime+interval '30 min' where id=${day(baby, 2, 1)}`,     // gap too long
      `insert into sleep(id,baby_id,starttime,endtime) select '${uuid(901)}', baby_id, endtime+interval '2 min', endtime+interval '5 min' from sleep where id=${day(baby, 2, 0)}`, // row in between
      `update sleep set deleted_at=now() where id=${day(baby, 2, 0)}`,
      `delete from sleep where id=${day(baby, 3, 1)}`,
    ]) {
      await db.exec('begin');
      await db.exec(statement);
      assert.ok((await breaks(db)).length < before.breaks.length, 'the trigger removed a break inside the transaction');
      await db.exec('rollback');
      assert.deepEqual(await breaks(db), before.breaks);
      assert.deepEqual((await db.query('select * from sleep order by id')).rows, before.sleeps);
    }
    // A statement that fails after the trigger ran rolls everything back too.
    await db.exec('begin');
    await db.exec(`update sleep set endtime=endtime+interval '15 min' where id=${day(baby, 1, 0)}`);
    await assert.rejects(db.exec('select 1/0'));
    await db.exec('rollback');
    assert.deepEqual(await breaks(db), before.breaks);
    await db.close();
  });
}

test('historical edits and corrections leave identical breaks today and proposed', { skip }, async () => {
  const today = (await fresh(false)).db, next = (await fresh(true)).db;
  for (const db of [today, next]) { await seedHistory(db, baby, 400); await seedHistory(db, otherBaby, 30); }
  const steps = [
    ['forgotten sleep inserted inside a confirmed pair, 300 days ago', `insert into sleep(id,baby_id,starttime,endtime) select '${uuid(902)}', baby_id, endtime+interval '3 min', endtime+interval '6 min' from sleep where id=${day(baby, 300, 0)}`, -1],
    ['earlier sleep extended, gap still short', `update sleep set endtime=endtime+interval '5 min' where id=${day(baby, 250, 0)}`, 0],
    ['earlier sleep shortened, gap 25 min', `update sleep set endtime=endtime-interval '15 min' where id=${day(baby, 200, 0)}`, -1],
    ['later sleep corrected to start before the wake', `update sleep set starttime=starttime-interval '20 min' where id=${day(baby, 150, 1)}`, -1],
    ['earlier sleep soft-deleted', `update sleep set deleted_at=now() where id=${day(baby, 120, 0)}`, -1],
    ['earlier sleep restored (the old answer is not resurrected)', `update sleep set deleted_at=null where id=${day(baby, 120, 0)}`, 0],
    ['later sleep moved to another baby', `update sleep set baby_id='${otherBaby}' where id=${day(baby, 100, 1)}`, -1],
    ['earlier sleep hard-deleted (cascade)', `delete from sleep where id=${day(baby, 90, 0)}`, -1],
    ['a whole old day shifted by 7 minutes (one multi-row statement)', `update sleep set starttime=starttime+interval '7 min', endtime=endtime+interval '7 min' where baby_id='${baby}' and starttime >= '2026-06-01'::timestamptz - interval '60 days' and starttime < '2026-06-01'::timestamptz - interval '59 days'`, 0],
    ['unrelated note-like edit', `update sleep set sleep_type='nap' where id=${day(baby, 10, 3)}`, 0],
  ];
  for (const [label, sql, delta] of steps) {
    const before = (await breaks(next)).length;
    await today.exec(sql); await next.exec(sql);
    assert.deepEqual(await breaks(next), await breaks(today), label);
    assert.equal((await breaks(next)).length - before, delta, label);
    assert.deepEqual((await next.query(INVALID)).rows, [], label + ': every remaining break is valid');
  }
  await Promise.all([today.close(), next.close()]);
});

test('jointly invalidating edits from two devices: known race, hidden, removed by prune_invalid_breaks', { skip }, async () => {
  const result = {};
  for (const version of ['today', 'proposed']) {
    const { db, connect } = await fresh(version === 'proposed');
    await seedHistory(db, baby, 2);
    const [a, b] = [await connect(), await connect()];
    await asUser(a, owner); await asUser(b, parent);
    // Gap is 10 min. Each edit alone keeps it below 20 min; together it is 22 min.
    await a.exec('begin'); await a.exec(`update sleep set endtime=endtime-interval '6 min' where id=${day(baby, 1, 0)}`);
    await b.exec('begin'); await b.exec(`update sleep set starttime=starttime+interval '6 min' where id=${day(baby, 1, 1)}`);
    await a.exec('commit'); await b.exec('commit');
    const stale = (await db.query(INVALID)).rows.length;
    await asUser(a, owner);
    const shown = (await a.query('select count(*)::int c from short_wakes where sleep_id=' + day(baby, 1, 1) + ' and continued is not null')).rows[0].c;
    await a.exec('reset role');
    await db.exec(`insert into sleep(id,baby_id,starttime,endtime) values('${uuid(903)}','${baby}','2026-06-01T05:00Z','2026-06-01T06:00Z')`);
    const afterNextWrite = (await db.query(INVALID)).rows.length;
    let afterPrune = afterNextWrite;
    if (version === 'proposed') {
      await db.exec('set role service_role');
      assert.equal((await db.query('select prune_invalid_breaks() n')).rows[0].n, afterNextWrite);
      await db.exec('reset role');
      afterPrune = (await db.query(INVALID)).rows.length;
    }
    result[version] = { stale, shown, afterNextWrite, afterPrune };
    await Promise.all([a.close(), b.close(), db.close()]);
  }
  assert.deepEqual(result.today, { stale: 1, shown: 0, afterNextWrite: 0, afterPrune: 0 });
  assert.deepEqual(result.proposed, { stale: 1, shown: 0, afterNextWrite: 1, afterPrune: 0 });
});

for (const version of ['today', 'proposed']) {
  test(`${version}: six devices writing concurrently lose and duplicate nothing`, { skip }, async () => {
    const { db, connect } = await fresh(version === 'proposed');
    await seedHistory(db, baby, 20); await seedHistory(db, otherBaby, 20);
    const seeded = (await db.query('select count(*)::int c from sleep')).rows[0].c;
    const otherBefore = (await db.query('select * from sleep where baby_id=$1 order by id', [otherBaby])).rows;
    const otherBreaks = (await db.query('select * from sleep_breaks where baby_id=$1 order by sleep_id', [otherBaby])).rows;
    const devices = await Promise.all(Array.from({ length: 6 }, connect));
    const inserted = [], unexpected = [], counts = { confirmed: 0, expectedRejections: 0 };
    let seed = 41; // same operation mix for both versions; the interleaving is up to the server
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    await Promise.all(devices.map(async (device, i) => {
      const user = i % 2 ? parent : owner;
      await asUser(device, user);
      for (let step = 0; step < 60; step++) {
        const r = random();
        try {
          if (r < 0.3) {
            const id = uuid(100000 + i * 1000 + step), start = Date.parse('2026-05-20T00:00:00Z') + Math.floor(random() * 10 * 1440) * 60000;
            await device.query('insert into sleep(id,baby_id,starttime,endtime) values($1,$2,$3,$4)', [id, baby, new Date(start).toISOString(), new Date(start + (10 + Math.floor(random() * 80)) * 60000).toISOString()]);
            inserted.push(id);
          } else if (r < 0.75) {
            const { rows: [row] } = await device.query("select id from sleep where baby_id=$1 and starttime > '2026-05-10' order by md5(id::text||$2) limit 1", [baby, String(step * 7 + i)]);
            const kind = Math.floor(random() * 3), minutes = Math.floor((random() - 0.5) * 30);
            if (kind === 0) await device.query('update sleep set starttime=starttime+make_interval(mins=>$2) where id=$1', [row.id, minutes]);
            else if (kind === 1) await device.query('update sleep set endtime=endtime+make_interval(mins=>$2) where id=$1', [row.id, minutes]);
            else await device.query('update sleep set deleted_at=case when deleted_at is null then now() else null end where id=$1', [row.id]);
          } else {
            const { rows: gaps } = await device.query("select sleep_id,previous_id,revision from short_wakes where baby_id=$1 and onset > '2026-05-10'", [baby]);
            if (!gaps.length) continue;
            const gap = gaps[Math.floor(random() * gaps.length)];
            await device.query('select confirm_break($1,$2,$3,$4,$5,$6,$7)', [baby, gap.sleep_id, gap.previous_id, random() < 0.5, gap.revision, uuid(500000 + i * 1000 + step), user]);
            counts.confirmed++;
          }
        } catch (error) {
          if (/stale gap|changed/.test(error.message)) counts.expectedRejections++;
          else unexpected.push(`${error.code} ${error.message}`);
        }
      }
      await device.exec('reset role');
    }));
    assert.deepEqual(unexpected, [], 'no deadlocks, permission errors or constraint violations');
    assert.ok(counts.confirmed > 10 && inserted.length > 50, JSON.stringify({ ...counts, inserted: inserted.length }));
    const total = (await db.query('select count(*)::int c, count(distinct id)::int d from sleep')).rows[0];
    assert.deepEqual(total, { c: seeded + inserted.length, d: seeded + inserted.length }, 'every insert is present exactly once');
    const present = (await db.query('select count(*)::int c from sleep where id = any($1::uuid[])', [inserted])).rows[0].c;
    assert.equal(present, inserted.length);
    assert.deepEqual((await db.query('select * from sleep where baby_id=$1 order by id', [otherBaby])).rows, otherBefore, 'another family is untouched');
    assert.deepEqual((await db.query('select * from sleep_breaks where baby_id=$1 order by sleep_id', [otherBaby])).rows, otherBreaks, "another family's breaks are untouched");
    // What users see is always consistent: every answer shown belongs to a valid gap (the view guarantees it).
    const { rows: [{ c: dangling }] } = await db.query("select count(*)::int c from short_wakes w where w.continued is not null and not exists(select from sleep_breaks b where b.sleep_id=w.sleep_id and b.previous_id=w.previous_id)");
    assert.equal(dangling, 0);
    if (version === 'proposed') {
      await db.exec('set role service_role'); await db.query('select prune_invalid_breaks()'); await db.exec('reset role');
      assert.deepEqual((await db.query(INVALID)).rows, [], 'after pruning, every break is valid');
    }
    await Promise.all([...devices.map(d => d.close()), db.close()]);
  });
}

test('recent_short_wakes and sleep_breaks keep household isolation on PostgreSQL 17', { skip }, async () => {
  const { db } = await fresh(true);
  await seedHistory(db, baby, 30); await seedHistory(db, otherBaby, 30);
  const since = '2026-05-25T00:00:00Z', cols = 'sleep_id,previous_id,onset,continued';
  for (const [user, own, foreign] of [[owner, baby, otherBaby], [parent, baby, otherBaby], [outsider, otherBaby, baby]]) {
    await asUser(db, user);
    const view = (await db.query(`select ${cols} from short_wakes where baby_id=$1 and onset>=$2 order by sleep_id`, [own, since])).rows;
    assert.ok(view.length > 0);
    assert.deepEqual((await db.query(`select ${cols} from recent_short_wakes($1,$2) order by sleep_id`, [own, since])).rows, view);
    assert.deepEqual((await db.query(`select ${cols} from recent_short_wakes($1,$2)`, [foreign, since])).rows, [], 'no rows of another family');
    assert.equal((await db.query('select count(*)::int c from sleep_breaks where baby_id=$1', [foreign])).rows[0].c, 0);
    await assert.rejects(db.query('select prune_invalid_breaks()'), 'app users cannot prune');
  }
  await asUser(db, null, 'anon');
  await assert.rejects(db.query('select * from recent_short_wakes($1,$2)', [baby, since]));
  await db.exec('reset role');
  await db.close();
});

test('claim_feeding_reminders: eight overlapping scheduler runs claim every due reminder exactly once', { skip }, async () => {
  const { db, connect } = await fresh(true);
  const babies = 50, perBaby = 4;
  await db.query(`insert into babies(id,name,created_by_user_id) select md5('b'||g)::uuid, 'Baby', $1 from generate_series(1,$2::int) g`, [owner, babies]);
  await db.query(`insert into baby_households(baby_id,household_id) select md5('b'||g)::uuid, (select household_id from household_members where user_id=$1 limit 1) from generate_series(1,$2::int) g`, [owner, babies]);
  await db.query(`insert into feed(id,baby_id,starttime,endtime) select md5('f'||g)::uuid, md5('b'||g)::uuid, now()-interval '3 hours', now()-interval '170 minutes' from generate_series(1,$1::int) g`, [babies]);
  await db.query(`insert into notification_settings(id,baby_id,user_id,feeding_reminder_enabled,feeding_reminder_minutes)
    select md5('s'||g||'-'||u)::uuid, md5('b'||g)::uuid, (array[$1,$2]::uuid[])[1+u%2], true, 60 from generate_series(1,$3::int) g, generate_series(1,$4::int) u`, [owner, parent, babies, perBaby]);
  // perBaby settings per baby alternate between two members; duplicates of the same (baby,user) are separate settings, as in production.
  const runs = await Promise.all(Array.from({ length: 8 }, connect));
  for (const run of runs) await run.exec('set role service_role');
  const claimed = (await Promise.all(runs.map(run => run.query('select setting_id,feed_id,token from claim_feeding_reminders(now(), 1000)')))).flatMap(r => r.rows);
  const keys = claimed.map(r => r.setting_id + r.feed_id);
  assert.equal(keys.length, babies * perBaby, 'every due reminder is claimed');
  assert.equal(new Set(keys).size, keys.length, 'by exactly one run');
  // Half the runs deliver, the other half fail to deliver; the failures are retried exactly once.
  await Promise.all(claimed.map((r, i) => runs[i % 8].query('select complete_feeding_reminder($1,$2,$3,$4)', [r.setting_id, r.feed_id, r.token, i % 2 === 0])));
  const retried = (await Promise.all(runs.map(run => run.query('select setting_id from claim_feeding_reminders(now(), 1000)')))).flatMap(r => r.rows);
  assert.equal(retried.length, claimed.length / 2);
  assert.equal(new Set(retried.map(r => r.setting_id)).size, retried.length);
  await Promise.all([...runs.map(r => r.close()), db.close()]);
});

test('every migration and rollback runs while four devices keep writing: no deadlock, no failed or lost write', { skip }, async () => {
  const { db, connect } = await fresh(false);
  await seedHistory(db, baby, 120); await seedHistory(db, otherBaby, 120);
  // SLEEPY_PROPOSED_DIR: run against a modified copy (used to check that this test detects the old lock order).
  const fileSql = name => fs.readFileSync(`${process.env.SLEEPY_PROPOSED_DIR || 'supabase/proposed'}/${name}.sql`, 'utf8');
  const steps = ['20261223090000_performance_indexes', '20261223091000_incremental_break_invalidation', '20261223092000_recent_short_wakes', '20261223093000_due_feeding_reminders'];
  const plan = [...steps.map(name => fileSql(name)), ...[...steps].reverse().map(name => fileSql(name + '.rollback')), fileSql(steps[0]), fileSql(steps[0] + '.rollback')];
  const concurrently = [...fileSql(steps[0]).matchAll(/^--\s+(create index concurrently .*;)$/gm)].map(m => m[1]);
  assert.equal(concurrently.length, 7);
  plan.push(...concurrently, ...['sleep_baby_start_live_idx', 'feed_baby_start_live_idx', 'sleep_breaks_previous_id_idx', 'sleep_breaks_baby_id_idx',
    'household_members_user_id_idx', 'push_subscriptions_user_id_idx', 'notification_settings_enabled_idx'].map(name => `drop index concurrently if exists public.${name}`));
  const devices = await Promise.all(Array.from({ length: 4 }, connect));
  let running = true, writes = 0;
  const failures = [], written = [];
  const workers = devices.map(async (device, i) => {
    await asUser(device, i % 2 ? parent : owner);
    for (let n = 0; running; n++) {
      const id = uuid(200000 + i * 100000 + n), start = Date.parse('2026-05-25T00:00:00Z') + ((i * 7919 + n * 104729) % (6 * 1440)) * 60000;
      try {
        await device.query('insert into sleep(id,baby_id,starttime,endtime) values($1,$2,$3,$4)', [id, baby, new Date(start).toISOString(), new Date(start + 30 * 60000).toISOString()]);
        written.push(id);
        await device.query("update sleep set endtime=endtime+interval '2 min' where id=$1", [id]);
        if (n % 3 === 0) await device.query("update sleep set deleted_at=now() where id=$1", [id]);
        writes++;
      } catch (error) { failures.push(`${error.code} ${error.message}`); }
    }
    await device.exec('reset role');
  });
  const migrationRetries = [];
  try {
  for (const sql of plan) {
    for (let attempt = 1; ; attempt++) {
      try { await db.exec(sql); break; }
      catch (error) {
        // lock_timeout (55P03) is the designed outcome under contention: run it again.
        if (error.code !== '55P03' || attempt === 10) throw error;
        await db.exec('rollback').catch(() => {});
        migrationRetries.push(attempt);
      }
    }
    await new Promise(r => setTimeout(r, 50));
  }
  } finally {
    running = false; // also when a migration fails, so the writers stop
    await Promise.all(workers);
  }
  assert.deepEqual(failures, [], 'no device write failed (no deadlock, no lock timeout on the app side)');
  assert.ok(writes > 50, `writes kept flowing during the migrations (${writes})`);
  const present = (await db.query('select count(*)::int c from sleep where id = any($1::uuid[])', [written])).rows[0].c;
  assert.equal(present, written.length, 'no write was lost');
  assert.equal((await db.query("select count(*)::int c from pg_index i join pg_class c on c.oid=i.indexrelid where not i.indisvalid")).rows[0].c, 0, 'no invalid index left behind');
  await Promise.all([...devices.map(d => d.close()), db.close()]);
});

test('SLEEPY_PRODUCTION_DIAGNOSTICS.sql is read-only, runs with or without optional extensions and returns no row data', { skip }, async () => {
  const script = fs.readFileSync('SLEEPY_PRODUCTION_DIAGNOSTICS.sql', 'utf8');
  const sensitive = [owner, parent, outsider, baby, otherBaby, 'Synthetic-Baby-Name', 'SECRET-IN-CRON-COMMAND', 'hunter2-password'];
  for (const withExtensions of [false, true]) {
    const { db } = await fresh(true);
    await seedHistory(db, baby, 10);
    await db.query("update babies set name='Synthetic-Baby-Name'");
    if (withExtensions) {
      // Stand-ins with the real column names of pg_stat_statements 1.10+ and pg_cron.
      await db.exec(`create schema if not exists extensions;
        create view extensions.pg_stat_statements as select * from (values
          (10::bigint, 5000::float8, 500::float8, 900::float8, 10::bigint, 7::bigint, 0::bigint, 'select * from public.sleep where baby_id = $1 and starttime >= $2'),
          (3::bigint, 20::float8, 6.6::float8, 9::float8, 0::bigint, 0::bigint, 0::bigint, 'alter role app password ''hunter2-password'''),
          (2::bigint, 10::float8, 5::float8, 6::float8, 1::bigint, 0::bigint, 0::bigint, 'select set_config($1, ''bearer abc'', true)'),
          (90::bigint, 900::float8, 10::float8, 30::float8, 90::bigint, 0::bigint, 0::bigint, 'delete from public.sleep_breaks b where (b.baby_id=new.baby_id)'))
          q(calls, total_exec_time, mean_exec_time, max_exec_time, rows, shared_blks_read, temp_blks_written, query);
        create view extensions.pg_stat_statements_info as select now() - interval '3 days' as stats_reset;
        create schema cron;
        create table cron.job(jobid bigint, jobname text, schedule text, active boolean, command text);
        create table cron.job_run_details(jobid bigint, status text, start_time timestamptz, end_time timestamptz, return_message text);
        insert into cron.job values (1, 'feeding-reminders', '*/5 * * * *', true, 'select net.http_post(''https://x/functions/v1/check-feeding-reminders'', headers => ''{"Authorization":"Bearer SECRET-IN-CRON-COMMAND"}'')');
        insert into cron.job_run_details values (1,'succeeded',now()-interval '20 min',now()-interval '19 min','SECRET-IN-CRON-COMMAND'),
          (1,'failed',now()-interval '15 min',now()-interval '9 min','boom'),(1,'succeeded',now()-interval '10 min',now()-interval '9 min 30 s','');`);
    }
    await db.exec('begin transaction read only');
    const { rows } = await db.query(script);
    await db.exec('commit');
    const text = JSON.stringify(rows);
    for (const value of sensitive) assert.ok(!text.includes(value), `output must not contain ${value.slice(0, 12)}…`);
    const sections = new Set(rows.map(r => r.section));
    for (const s of ['00 context', '01 indexes', '02 index usage', '03 tables', '04 statements (top 25 by total time)', '05 statement frequency (top 15 by calls)',
      '06 total statement time', '07 connections', '08 locks', '10 scheduled jobs', '11 break trigger', '12 realtime', '12 reminders'])
      assert.ok(sections.has(s), s);
    const find = (section, item) => rows.find(r => r.section === section && (!item || r.item.startsWith(item)))?.details;
    assert.equal(find('11 break trigger', 'function private.invalidate_breaks').version, 'proposed (20261223091000_incremental_break_invalidation)');
    if (withExtensions) {
      const top = find('04 statements (top 25 by total time)');
      assert.deepEqual(top.map(s => s.calls), [10, 90], 'secret-looking statements are dropped');
      assert.equal(find('06 total statement time').break_trigger_and_short_wakes_ms, 900);
      const [job] = find('10 scheduled jobs');
      assert.deepEqual({ name: job.jobname, reminders: job.calls_feeding_reminders, runs: job.runs_7d, failed: job.failed_7d, overlap: job.overlapping_runs_7d },
        { name: 'feeding-reminders', reminders: true, runs: 3, failed: 1, overlap: 1 });
      assert.ok(find('00 context', 'statistics period').pg_stat_statements_reset);
    } else {
      assert.deepEqual(find('04 statements (top 25 by total time)'), { status: 'pg_stat_statements not installed' });
      assert.deepEqual(find('10 scheduled jobs'), { status: 'pg_cron not installed' });
    }
    await db.close();
  }
});
