/* Differential tests for the PROPOSED (unapplied) SQL in supabase/proposed/.
   Each test builds two isolated in-memory databases (PGlite) from the real
   migrations: one as today, one with the proposed files applied, runs the same
   randomized, synthetic operations on both and requires identical results.
   Skipped unless SLEEPY_TEST_PGLITE points to a PGlite build. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { uuid, asUser } = require('./helpers/household-database.cjs');
const engine = process.env.SLEEPY_TEST_PGLITE;

const { database, proposed, owner, parent, outsider, household, otherHousehold, baby, otherBaby } = require('./helpers/proposed-database.cjs');

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
const breaks = async db => (await db.query('select sleep_id,previous_id,baby_id,continued from sleep_breaks order by sleep_id')).rows;

for (const seed of [3, 11, 29, 101]) {
  test(`proposed break invalidation keeps exactly the same breaks as today's trigger (seed ${seed})`, { skip: !engine }, async () => {
    const [today, next] = await Promise.all([database(false), database(true)]);
    const random = rng(seed), both = async (sql, params) => { await today.query(sql, params); await next.query(sql, params); };
    const base = Date.parse('2026-03-01T00:00:00Z');
    let n = 0;
    const ids = () => Array.from({ length: n }, (_, i) => uuid(1000 + i + 1));
    const pick = () => ids()[Math.floor(random() * n)];
    const minute = 60000, at = ms => new Date(ms).toISOString();
    for (let step = 0; step < 220; step++) {
      const r = random();
      if (r < 0.32 || n < 4) { // insert close to a recent sleep so short wakes are common
        const start = base + Math.floor(random() * 3 * 24 * 60) * minute;
        const len = 5 + Math.floor(random() * 50);
        await both('insert into sleep(id,baby_id,starttime,endtime) values($1,$2,$3,$4)',
          [uuid(1000 + (++n)), random() < 0.85 ? baby : otherBaby, at(start), random() < 0.05 ? null : at(start + len * minute)]);
        // a follow-up sleep a few minutes after it, often forming a short wake
        if (random() < 0.6) await both('insert into sleep(id,baby_id,starttime,endtime) values($1,$2,$3,$4)',
          [uuid(1000 + (++n)), baby, at(start + (len + Math.floor(random() * 25)) * minute), at(start + (len + 40) * minute)]);
      } else if (r < 0.52) { // confirm a currently valid gap (what confirm_break stores)
        const { rows } = await today.query('select baby_id,sleep_id,previous_id from short_wakes order by sleep_id');
        if (rows.length) {
          const gap = rows[Math.floor(random() * rows.length)];
          await both('insert into sleep_breaks(sleep_id,previous_id,baby_id,continued,revision) values($1,$2,$3,$4,gen_random_uuid()) on conflict(sleep_id) do nothing',
            [gap.sleep_id, gap.previous_id, gap.baby_id, random() < 0.5]);
        }
      } else if (r < 0.64) { await both('update sleep set starttime=starttime+make_interval(mins=>$2) where id=$1', [pick(), Math.floor((random() - 0.5) * 40)]); }
      else if (r < 0.74) { await both('update sleep set endtime=coalesce(endtime,starttime)+make_interval(mins=>$2) where id=$1', [pick(), Math.floor((random() - 0.3) * 30)]); }
      else if (r < 0.82) { await both('update sleep set deleted_at=case when deleted_at is null then now() else null end where id=$1', [pick()]); }
      else if (r < 0.87) { await both('update sleep set baby_id=case when baby_id=$2 then $3::uuid else $2::uuid end where id=$1', [pick(), baby, otherBaby]); }
      else if (r < 0.92) { await both('delete from sleep where id=$1', [pick()]); }
      else if (r < 0.96) { // multi-row statement: shift a whole day
        const from = at(base + Math.floor(random() * 3) * 24 * 60 * minute);
        await both("update sleep set starttime=starttime+interval '7 minutes', endtime=endtime+interval '7 minutes' where baby_id=$1 and starttime>=$2 and starttime<$2::timestamptz+interval '1 day'", [baby, from]);
      } else { await both('update sleep set note_dummy=1 where false'.replace('note_dummy=1', 'sleep_type=sleep_type') + ' or id=$1', [pick()]); }
      assert.deepEqual(await breaks(next), await breaks(today), `step ${step}`);
    }
    // Invariant of both: every remaining break is a currently valid gap.
    const { rows: invalid } = await next.query('select b.sleep_id from sleep_breaks b where not exists(select from short_wakes w where w.sleep_id=b.sleep_id and w.previous_id=b.previous_id and w.baby_id=b.baby_id)');
    assert.deepEqual(invalid, []);
    assert.ok((await breaks(next)).length > 0, 'the run exercised existing breaks');
    await Promise.all([today.close(), next.close()]);
  });
}

test('recent_short_wakes returns exactly the short_wakes rows since a time, under the caller\'s RLS', { skip: !engine }, async () => {
  const db = await database(true), random = rng(77), minute = 60000, at = ms => new Date(ms).toISOString();
  const base = Date.parse('2026-01-01T00:00:00Z');
  let n = 0;
  for (const child of [baby, otherBaby]) for (let i = 0; i < 400; i++) {
    const start = base + i * 180 * minute + Math.floor(random() * 30) * minute, len = 10 + Math.floor(random() * 60);
    await db.query('insert into sleep(id,baby_id,starttime,endtime,deleted_at) values($1,$2,$3,$4,$5)',
      [uuid(5000 + (++n)), child, at(start), at(start + len * minute), random() < 0.05 ? at(start) : null]);
    if (random() < 0.4) await db.query('insert into sleep(id,baby_id,starttime,endtime) values($1,$2,$3,$4)',
      [uuid(5000 + (++n)), child, at(start + (len + Math.floor(random() * 22)) * minute), at(start + (len + 50) * minute)]);
  }
  const { rows: gaps } = await db.query('select baby_id,sleep_id,previous_id from short_wakes where baby_id=$1', [baby]);
  for (const gap of gaps.filter((_, i) => i % 3 === 0))
    await db.query('insert into sleep_breaks(sleep_id,previous_id,baby_id,continued,revision) values($1,$2,$3,true,gen_random_uuid())', [gap.sleep_id, gap.previous_id, gap.baby_id]);
  const cols = 'baby_id,sleep_id,onset,endtime,previous_id,wake,began,continued,revision';
  for (const user of [owner, parent, outsider]) {
    await asUser(db, user);
    for (const since of ['2025-12-01T00:00Z', '2026-01-20T13:00Z', '2026-02-10T00:00Z', '2027-01-01T00:00Z']) for (const child of [baby, otherBaby]) {
      const view = (await db.query(`select ${cols} from short_wakes where baby_id=$1 and onset>=$2 order by sleep_id`, [child, since])).rows;
      const fn = (await db.query(`select ${cols} from recent_short_wakes($1,$2) order by sleep_id`, [child, since])).rows;
      assert.deepEqual(fn, view, `${user === outsider ? 'outsider' : 'member'} ${since}`);
      if (user === outsider && child === baby) assert.equal(fn.length, 0, 'no rows of another family');
    }
  }
  await asUser(db, null, 'anon');
  await assert.rejects(db.query('select * from recent_short_wakes($1,$2)', [baby, '2026-01-01']), 'anon cannot call it');
  await db.exec('reset role');
  await db.close();
});

test('due_feeding_reminders selects exactly what the per-setting loop would send, service_role only', { skip: !engine }, async () => {
  const db = await database(true), minute = 60000, now = Date.parse('2026-06-01T12:00:00Z'), at = ms => new Date(ms).toISOString();
  const s = i => uuid(7000 + i), f = i => uuid(8000 + i);
  await db.query(`insert into feed(id,baby_id,starttime,endtime,deleted_at) values
    ($1,$5,$7,$8,null), ($2,$5,$9,null,null), ($3,$6,$10,$11,null), ($4,$6,$12,null,$12)`,
  [f(1), f(2), f(3), f(4), baby, otherBaby, at(now - 300 * minute), at(now - 280 * minute), at(now - 200 * minute), at(now - 100 * minute), at(now - 90 * minute), at(now - 10 * minute)]);
  // latest live feed: baby -> f(2) started 200 min ago (no end); otherBaby -> f(3) ended 90 min ago (f(4) is deleted)
  const settings = [
    [1, baby, owner, true, 180, null],      // due (200 >= 180)
    [2, baby, parent, true, 240, null],     // not yet (200 < 240)
    [3, baby, owner, true, 60, f(2)],       // already notified for this feed
    [4, baby, outsider, true, 60, null],    // not a member of the baby's household
    [5, otherBaby, outsider, true, 60, null], // due (90 >= 60)
    [6, otherBaby, outsider, false, 60, null], // disabled
    [7, baby, parent, true, null, f(1)],    // null minutes behaves as 0 -> due (older feed notified)
  ];
  for (const [i, child, user, enabled, mins, last] of settings)
    await db.query('insert into notification_settings(id,baby_id,user_id,feeding_reminder_enabled,feeding_reminder_minutes,last_feeding_notification_for) values($1,$2,$3,$4,$5,$6)', [s(i), child, user, enabled, mins, last]);
  await db.exec('set role service_role');
  const due = (await db.query('select setting_id,feed_id from due_feeding_reminders($1) order by setting_id', [at(now)])).rows;
  assert.deepEqual(due, [{ setting_id: s(1), feed_id: f(2) }, { setting_id: s(5), feed_id: f(3) }, { setting_id: s(7), feed_id: f(2) }]);
  // The current function's rule, evaluated per setting, agrees.
  await db.exec('reset role');
  const loop = [];
  for (const [i, child, user, enabled, mins, last] of settings) {
    if (!enabled) continue;
    if (!(await db.query('select feeding_reminder_member($1,$2) m', [user, child])).rows[0].m) continue;
    const [latest] = (await db.query('select id,starttime,endtime from feed where baby_id=$1 and deleted_at is null order by starttime desc limit 1', [child])).rows;
    if (!latest || latest.id === last) continue;
    const elapsed = (now - new Date(latest.endtime ?? latest.starttime).getTime()) / minute;
    if (elapsed < mins) continue;
    loop.push({ setting_id: s(i), feed_id: latest.id });
  }
  assert.deepEqual(due, loop.sort((a, b) => a.setting_id < b.setting_id ? -1 : 1));
  await asUser(db, owner);
  await assert.rejects(db.query('select * from due_feeding_reminders()'), 'not callable by app users');
  await db.exec('reset role');
  await db.close();
});

test('claim_feeding_reminders: overlapping or retried runs never get the same reminder twice', { skip: !engine }, async () => {
  const db = await database(true), minute = 60000, now = Date.parse('2026-06-01T12:00:00Z'), at = ms => new Date(ms).toISOString();
  const s1 = uuid(7101), s2 = uuid(7102), f1 = uuid(8101), f2 = uuid(8102);
  await db.query('insert into feed(id,baby_id,starttime,endtime) values($1,$2,$3,$4)', [f1, baby, at(now - 200 * minute), at(now - 190 * minute)]);
  await db.query('insert into notification_settings(id,baby_id,user_id,feeding_reminder_enabled,feeding_reminder_minutes) values($1,$3,$4,true,60),($2,$3,$5,true,60)', [s1, s2, baby, owner, parent]);
  await db.exec('set role service_role');
  const claim = async (ms, lease = '15 minutes') => (await db.query('select setting_id,feed_id,token from claim_feeding_reminders($1, 1000, $2::interval) order by setting_id', [at(ms), lease])).rows;
  const complete = async (r, delivered) => (await db.query('select complete_feeding_reminder($1,$2,$3,$4) ok', [r.setting_id, r.feed_id, r.token, delivered])).rows[0].ok;

  const first = await claim(now);
  assert.deepEqual(first.map(r => [r.setting_id, r.feed_id]), [[s1, f1], [s2, f1]]);
  assert.deepEqual(await claim(now + 1000), [], 'an overlapping run gets nothing while the claims are live');
  assert.deepEqual(await claim(now + 14 * minute), [], 'a retry inside the lease gets nothing');

  assert.equal(await complete(first[0], true), true);
  assert.equal(await complete(first[0], true), false, 'recording the same delivery twice is refused');
  assert.equal(await complete({ ...first[1], token: uuid(9999) }, true), false, 'a stale token cannot complete');
  assert.equal(await complete(first[1], false), true, 'nothing delivered: the claim is released');
  const retry = await claim(now + 2 * minute);
  assert.deepEqual(retry.map(r => r.setting_id), [s2], 'the released reminder is retried; the delivered one is not');
  assert.equal(await complete(first[1], true), false, 'the released token can no longer complete');

  // A run that died after claiming: nobody gets it until the lease expires, then exactly one run does.
  assert.deepEqual(await claim(now + 3 * minute), []);
  const afterLease = await claim(now + 18 * minute);
  assert.deepEqual(afterLease.map(r => r.setting_id), [s2]);
  assert.notEqual(afterLease[0].token, retry[0].token);
  assert.equal(await complete(retry[0], true), false, 'the expired run cannot record a delivery over the new claim');
  assert.equal(await complete(afterLease[0], true), true);
  assert.deepEqual(await claim(now + 60 * minute), [], 'both delivered: nothing more until a new feed');

  // A new feed is a new reminder.
  await db.exec('reset role');
  await db.query('insert into feed(id,baby_id,starttime,endtime) values($1,$2,$3,$4)', [f2, baby, at(now + 61 * minute), at(now + 70 * minute)]);
  await db.exec('set role service_role');
  assert.deepEqual((await claim(now + 140 * minute)).map(r => [r.setting_id, r.feed_id]), [[s1, f2], [s2, f2]]);
  await db.exec('reset role');
  const settings = (await db.query('select id,last_feeding_notification_for from notification_settings order by id')).rows;
  assert.deepEqual(settings.map(r => r.last_feeding_notification_for), [f1, f1]);

  await asUser(db, owner);
  await assert.rejects(db.query('select * from claim_feeding_reminders()'), 'not callable by app users');
  await assert.rejects(db.query('select complete_feeding_reminder($1,$2,$3,true)', [s1, f2, uuid(1)]), 'not callable by app users');
  await assert.rejects(db.query('select * from private.feeding_reminder_claims'), 'claims are not readable by app users');
  await db.exec('reset role');
  await db.close();
});

test('proposed rollbacks restore today\'s definitions', { skip: !engine }, async () => {
  const db = await database(true);
  for (const name of ['20261223093000_due_feeding_reminders', '20261223092000_recent_short_wakes', '20261223091000_incremental_break_invalidation', '20261223090000_performance_indexes'])
    await db.exec(proposed(name + '.rollback'));
  const fn = (await db.query("select prosrc from pg_proc where proname='invalidate_breaks'")).rows[0].prosrc;
  assert.match(fn, /short_wakes w where w\.sleep_id=b\.sleep_id/);
  assert.equal((await db.query("select count(*)::int c from pg_proc where proname in ('recent_short_wakes','due_feeding_reminders','claim_feeding_reminders','complete_feeding_reminder')")).rows[0].c, 0);
  assert.equal((await db.query("select to_regclass('private.feeding_reminder_claims') r")).rows[0].r, null);
  assert.equal((await db.query("select count(*)::int c from pg_indexes where indexname like '%\\_idx' and indexname in ('sleep_breaks_previous_id_idx','sleep_breaks_baby_id_idx','sleep_baby_start_live_idx','feed_baby_start_live_idx','household_members_user_id_idx','push_subscriptions_user_id_idx','notification_settings_enabled_idx')")).rows[0].c, 0);
  await db.close();
});
