/* Benchmark of the PROPOSED SQL on a local, throw-away PostgreSQL 17 server
   with synthetic data at increasing volumes. Not part of the test suite.
     SLEEPY_TEST_POSTGRES=<folder with node_modules/embedded-postgres and pg> node tests/proposed-postgres-bench.cjs [--quick]
   Measures (all local, no network, single machine):
     1. sleep insert/update latency vs. the number of OTHER families' rows
        (today's trigger without/with the proposed indexes, proposed trigger)
     2. interrupted-sleep read vs. the baby's history length, as an app user under RLS
     3. reminder scheduler cost vs. number of enabled reminder settings
     4. migration execution time and how long each blocks a concurrent sleep insert
   Prints a JSON summary. */
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { asUser } = require('./helpers/household-database.cjs');
const { database, owner, baby, outsider } = require('./helpers/proposed-database.cjs');

const quick = process.argv.includes('--quick');
// --migrations-only: seed 3,000 families and measure only section 4.
const migrationsOnly = process.argv.includes('--migrations-only');
const dir = process.env.SLEEPY_TEST_POSTGRES;
if (!dir) { console.error('Set SLEEPY_TEST_POSTGRES'); process.exit(2); }
const { Client } = require(path.join(dir, 'node_modules', 'pg'));
const file = name => fs.readFileSync(`supabase/proposed/${name}.sql`, 'utf8');
const median = xs => { const s = [...xs].sort((a, b) => a - b); return +s[Math.floor(s.length / 2)].toFixed(2); };
const p95 = xs => { const s = [...xs].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.floor(s.length * 0.95))].toFixed(2); };
const time = async fn => { const t = process.hrtime.bigint(); await fn(); return Number(process.hrtime.bigint() - t) / 1e6; };

async function seed(db, babyIds, days, end = '2026-06-01T00:00:00Z') {
  await db.query(`insert into public.sleep(id,baby_id,starttime,endtime)
    select md5(b::text||'-'||d||'-'||o.k)::uuid, b, $3::timestamptz - make_interval(days=>d) + o.s, $3::timestamptz - make_interval(days=>d) + o.e
    from unnest($1::uuid[]) b, generate_series(1,$2::int) d,
    (values (0,interval '0 min',interval '60 min'),(1,interval '70 min',interval '120 min'),(2,interval '300 min',interval '390 min'),
            (3,interval '600 min',interval '660 min'),(4,interval '1140 min',interval '1430 min')) o(k,s,e)`, [babyIds, days, end]);
  await db.query(`insert into public.sleep_breaks(sleep_id,previous_id,baby_id,continued,revision)
    select md5(b::text||'-'||d||'-1')::uuid, md5(b::text||'-'||d||'-0')::uuid, b, d%2=0, gen_random_uuid()
    from unnest($1::uuid[]) b, generate_series(1,$2::int) d`, [babyIds, days]);
}
const ids = (prefix, from, to) => Array.from({ length: to - from }, (_, i) => require('node:crypto').createHash('md5').update(`${prefix}${from + i}`).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'));

async function writeLatency(db, runs) {
  const insert = [], update = [];
  for (let i = 0; i < runs; i++) {
    const id = ids('w', i, i + 1)[0];
    insert.push(await time(() => db.query(`insert into sleep(id,baby_id,starttime,endtime) values($1,$2,'2026-06-01T03:00Z'::timestamptz + make_interval(mins=>$3), '2026-06-01T03:40Z'::timestamptz + make_interval(mins=>$3))`, [id, baby, i])));
    update.push(await time(() => db.query("update sleep set endtime=endtime+interval '1 min' where id=$1", [id])));
    await db.query('delete from sleep where id=$1', [id]);
  }
  return { insert_median_ms: median(insert), insert_p95_ms: p95(insert), update_median_ms: median(update), update_p95_ms: p95(update) };
}

(async () => {
  const { default: EmbeddedPostgres } = await import(pathToFileURL(path.join(dir, 'node_modules', 'embedded-postgres', 'dist', 'index.js')).href);
  const port = 58000 + Math.floor(Math.random() * 1000);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sleepy-pg-bench-'));
  const server = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password: 'local-test-only', port, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: m => process.env.BENCH_SERVER_LOG && fs.appendFileSync(process.env.BENCH_SERVER_LOG, String(m)), onError: m => process.env.BENCH_SERVER_LOG && fs.appendFileSync(process.env.BENCH_SERVER_LOG, "ERR " + String(m)) });
  await server.initialise(); await server.start();
  const connect = async () => { const c = new Client({ host: 'localhost', port, user: 'postgres', password: 'local-test-only', database: 'bench' }); await c.connect(); return { raw: c, exec: s => c.query(s), query: (s, p) => c.query(s, p), close: () => c.end() }; };
  const out = { environment: { postgres: null, machine: `${os.cpus().length} logical CPUs, ${Math.round(os.totalmem() / 2 ** 30)} GiB`, note: 'local, synthetic, no network latency' } };
  try {
    const bootstrap = new Client({ host: 'localhost', port, user: 'postgres', password: 'local-test-only', database: 'postgres' });
    await bootstrap.connect(); await bootstrap.query('create database bench'); await bootstrap.end();
    const db = await database(false, await connect());
    out.environment.postgres = (await db.query('show server_version')).rows[0].server_version;
    await db.exec('alter table sleep disable trigger validate_breaks');
    await seed(db, [baby], 365);
    await db.exec('alter table sleep enable trigger validate_breaks; analyze');

    const today = file('20261223091000_incremental_break_invalidation.rollback'), proposedTrigger = file('20261223091000_incremental_break_invalidation');
    const indexes = file('20261223090000_performance_indexes'), noIndexes = file('20261223090000_performance_indexes.rollback');
    if (migrationsOnly) {
      const others = ids('other', 0, 3000);
      await db.exec('alter table sleep disable trigger validate_breaks');
      await db.query(`insert into babies(id,name,created_by_user_id) select b,'Baby',$2 from unnest($1::uuid[]) b`, [others, outsider]);
      for (let i = 0; i < others.length; i += 200) await seed(db, others.slice(i, i + 200), 90);
      await db.query(`insert into feed(id,baby_id,starttime,endtime) select md5(b::text||'-f'||k)::uuid, b, now()-make_interval(mins=>30+k*180), now()-make_interval(mins=>20+k*180) from unnest($1::uuid[]) b, generate_series(0,65) k`, [others]);
      await db.exec('alter table sleep enable trigger validate_breaks');
      await db.exec(proposedTrigger); await db.exec('analyze');
    } else {
    // 1. Write latency vs other families.
    out.writes = [];
    let others = 0;
    for (const target of quick ? [10, 300] : [10, 100, 1000, 3000]) {
      const added = ids('other', others, target);
      await db.exec('alter table sleep disable trigger validate_breaks');
      await db.query(`insert into babies(id,name,created_by_user_id) select b,'Baby',$2 from unnest($1::uuid[]) b`, [added, outsider]);
      for (let i = 0; i < added.length; i += 200) await seed(db, added.slice(i, i + 200), 90);
      await db.exec('alter table sleep enable trigger validate_breaks; analyze');
      others = target;
      const sizes = (await db.query('select (select count(*) from sleep)::int sleeps, (select count(*) from sleep_breaks)::int breaks')).rows[0];
      const runs = quick ? 10 : 25;
      const row = { other_babies: target, ...sizes };
      row.today_no_new_indexes = await writeLatency(db, runs);
      await db.exec(indexes); await db.exec('analyze');
      row.today_with_indexes = await writeLatency(db, runs);
      await db.exec(proposedTrigger);
      row.proposed = await writeLatency(db, runs);
      await db.exec(today); await db.exec(noIndexes);
      out.writes.push(row);
      console.error('writes', JSON.stringify(row));
    }

    // 2. Interrupted-sleep read under RLS vs history length.
    await db.exec(indexes); await db.exec(proposedTrigger);
    await db.exec(file('20261223092000_recent_short_wakes'));
    const histories = quick ? [30, 365] : [30, 365, 1095];
    const readers = ids('reader', 0, histories.length);
    const { rows: [{ household_id }] } = await db.query('select household_id from household_members where user_id=$1 limit 1', [owner]);
    await db.query(`insert into babies(id,name,created_by_user_id) select b,'Baby',$2 from unnest($1::uuid[]) b`, [readers, owner]);
    await db.query('insert into baby_households(baby_id,household_id) select b,$2 from unnest($1::uuid[]) b', [readers, household_id]);
    await db.exec('alter table sleep disable trigger validate_breaks');
    for (let i = 0; i < histories.length; i++) await seed(db, [readers[i]], histories[i]);
    await db.exec('alter table sleep enable trigger validate_breaks; analyze');
    out.reads = [];
    const app = await connect(); await asUser(app, owner);
    const since = '2026-05-29T00:00:00Z';
    for (let i = 0; i < histories.length; i++) {
      const sample = async (sql, params) => { const xs = []; for (let r = 0; r < (quick ? 10 : 30); r++) xs.push(await time(() => app.query(sql, params))); return median(xs); };
      const unbounded = await sample('select * from short_wakes where baby_id=$1', [readers[i]]);
      const filtered = await sample('select * from short_wakes where baby_id=$1 and onset>=$2', [readers[i], since]);
      const rpc = await sample('select * from recent_short_wakes($1,$2)', [readers[i], since]);
      const same = JSON.stringify((await app.query('select sleep_id from short_wakes where baby_id=$1 and onset>=$2 order by 1', [readers[i], since])).rows)
        === JSON.stringify((await app.query('select sleep_id from recent_short_wakes($1,$2) order by 1', [readers[i], since])).rows);
      out.reads.push({ history_days: histories[i], view_unbounded_ms: unbounded, view_with_onset_filter_ms: filtered, recent_short_wakes_ms: rpc, identical_rows: same });
      console.error('reads', JSON.stringify(out.reads.at(-1)));
    }
    await app.exec('reset role'); await app.close();

    // 3. Reminder scheduler vs number of enabled settings.
    await db.exec(file('20261223093000_due_feeding_reminders'));
    out.reminders = [];
    const memberBabies = ids('rb', 0, quick ? 2000 : 20000);
    await db.query(`insert into babies(id,name,created_by_user_id) select b,'Baby',$2 from unnest($1::uuid[]) b`, [memberBabies, owner]);
    await db.query('insert into baby_households(baby_id,household_id) select b,$2 from unnest($1::uuid[]) b', [memberBabies, household_id]);
    let settings = 0;
    for (const target of quick ? [1000, 2000] : [1000, 10000, 20000]) {
      const slice = memberBabies.slice(settings, target);
      // Each setting's baby has feeds; 2 % of the settings are due, the rest were fed recently or already notified.
      await db.query(`insert into feed(id,baby_id,starttime,endtime) select md5(b::text||'-f'||k)::uuid, b, now()-make_interval(mins=>30+k*180), now()-make_interval(mins=>20+k*180) from unnest($1::uuid[]) b, generate_series(0,9) k`, [slice]);
      await db.query(`insert into notification_settings(id,baby_id,user_id,feeding_reminder_enabled,feeding_reminder_minutes)
        select md5(b::text||'-s')::uuid, b, $2, true, case when row_number() over () % 50 = 0 then 10 else 180 end from unnest($1::uuid[]) b`, [slice, owner]);
      settings = target;
      await db.exec('analyze');
      await db.exec('set role service_role');
      const due = [];
      for (let r = 0; r < 5; r++) due.push(await time(() => db.query('select count(*) from due_feeding_reminders(now(), 5000)')));
      const dueCount = (await db.query('select count(*)::int c from due_feeding_reminders(now(), 5000)')).rows[0].c;
      await db.exec('reset role');
      // Today's function: one settings read, then for each setting a membership RPC and a latest-feed read.
      const loopSample = Math.min(1000, target);
      const loop = await time(async () => {
        const { rows } = await db.query('select id,baby_id,user_id,feeding_reminder_minutes,last_feeding_notification_for from notification_settings where feeding_reminder_enabled and baby_id is not null and user_id is not null limit $1', [loopSample]);
        for (const s of rows) {
          await db.query('select feeding_reminder_member($1,$2)', [s.user_id, s.baby_id]);
          await db.query('select id,starttime,endtime from feed where baby_id=$1 and deleted_at is null order by starttime desc limit 1', [s.baby_id]);
        }
      });
      out.reminders.push({ enabled_settings: target, due_now: dueCount, proposed_due_query_median_ms: median(due),
        today_loop_db_time_ms_estimated: Math.round(loop * target / loopSample), today_loop_round_trips: 1 + 2 * target,
        note: 'today loop measured on ' + loopSample + ' settings and scaled; DB time only, excluding the network round trip per query' });
      console.error('reminders', JSON.stringify(out.reminders.at(-1)));
    }
    await db.exec('set role service_role');
    out.reminders_claim_ms = median(await Promise.all([0].map(() => time(() => db.query('select count(*) from claim_feeding_reminders(now(), 5000)')))));
    await db.exec('reset role');

    // Leave the proposed trigger installed: a probe insert then costs ~1 ms, so
    // any extra time is lock waiting, not today's trigger scanning all breaks.
    await db.exec(file('20261223093000_due_feeding_reminders.rollback'));
    await db.exec(file('20261223092000_recent_short_wakes.rollback'));
    await db.exec(noIndexes);
    }

    // 4. Migration execution time and blocking of a concurrent sleep insert.
    await db.exec('analyze');
    const writer = await connect();
    let probe = 0;
    const insertSql = "insert into sleep(id,baby_id,starttime,endtime) values($1,$2,'2026-06-02T01:00Z','2026-06-02T02:00Z')";
    // Does a sleep write that arrives while the statement runs have to wait for
    // a lock? The probe runs in a transaction that is rolled back, with a short
    // lock_timeout: 55P03 means it was blocked. Trigger CPU time does not count.
    const blockedWhile = async statement => {
      const started = time(() => db.exec(statement));
      await new Promise(r => setTimeout(r, 30));
      let blocked = false;
      await writer.exec('begin');
      try { await writer.exec("set local lock_timeout = '200ms'"); await writer.query(insertSql, [ids('probe', probe, ++probe)[0], baby]); }
      catch (error) { if (error.code === '55P03') blocked = true; else throw error; }
      finally { await writer.exec('rollback'); }
      const total = await started;
      return { duration_ms: Math.round(total), concurrent_sleep_write_blocked: blocked };
    };
    // How long a sleep write waits (no timeout); proposed trigger installed, so the probe itself is ~1 ms.
    const waitWhile = async statement => {
      const started = time(() => db.exec(statement));
      await new Promise(r => setTimeout(r, 30));
      await writer.exec('begin');
      const waited = await time(() => writer.query(insertSql, [ids('probe', probe, ++probe)[0], baby]));
      await writer.exec('rollback');
      const total = await started;
      return { duration_ms: Math.round(total), concurrent_sleep_write_waited_ms: Math.round(waited) };
    };
    const sizes = (await db.query('select (select count(*) from sleep)::int sleeps, (select count(*) from sleep_breaks)::int breaks, (select count(*) from feed)::int feeds')).rows[0];
    out.migrations = { table_sizes: sizes };
    out.migrations.indexes_in_transaction = await waitWhile(indexes);
    await db.exec(noIndexes);
    const concurrently = [...indexes.matchAll(/^--\s+(create index concurrently .*;)$/gm)].map(m => m[1]);
    const each = [];
    for (const statement of concurrently) each.push({ statement: statement.replace(/ on public.*$/, ''), ...(await blockedWhile(statement)) });
    out.migrations.indexes_concurrently = each;
    out.migrations.trigger_rollback_to_today = await blockedWhile(today);
    out.migrations.trigger = await blockedWhile(proposedTrigger);
    out.migrations.recent_short_wakes = await blockedWhile(file('20261223092000_recent_short_wakes'));
    out.migrations.reminders = await blockedWhile(file('20261223093000_due_feeding_reminders'));
    await db.exec('set role service_role');
    out.migrations.prune_invalid_breaks_full_scan_ms = Math.round(await time(() => db.query('select prune_invalid_breaks(5000)')));
    await db.exec('reset role');
    out.migrations.rollbacks = {};
    for (const name of ['20261223093000_due_feeding_reminders', '20261223092000_recent_short_wakes', '20261223091000_incremental_break_invalidation', '20261223090000_performance_indexes'])
      out.migrations.rollbacks[name] = await blockedWhile(file(name + '.rollback'));
    await writer.close(); await db.close();
  } finally {
    await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(JSON.stringify(out, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
