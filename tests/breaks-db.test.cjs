const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {
  householdDatabase,
  uuid,
  asUser,
} = require("./helpers/household-database.cjs");
const engine = process.env.SLEEPY_TEST_PGLITE;
const [
  owner,
  parent,
  caregiver,
  viewer,
  outsider,
  household,
  otherHousehold,
  baby,
  otherBaby,
] = Array.from({ length: 9 }, (_, i) => uuid(i + 1));
async function fixture(db) {
  for (const id of [owner, parent, caregiver, viewer, outsider])
    await db.query("insert into auth.users(id) values($1)", [id]);
  await db.query(
    "insert into households(id,name,created_by_user_id) values($1,'Family',$3),($2,'Other',$4)",
    [household, otherHousehold, owner, outsider],
  );
  for (const [h, user, role] of [
    [household, owner, "owner"],
    [household, parent, "parent"],
    [household, caregiver, "caregiver"],
    [household, viewer, "viewer"],
    [otherHousehold, outsider, "owner"],
  ]) {
    await db.query(
      "insert into household_members(household_id,user_id,role) values($1,$2,$3)",
      [h, user, role],
    );
  }
  await db.query(
    "insert into babies(id,name,created_by_user_id) values($1,'Baby',$3),($2,'Other baby',$4)",
    [baby, otherBaby, owner, outsider],
  );
  await db.query(
    "insert into baby_households(baby_id,household_id) values($1,$2),($3,$4)",
    [baby, household, otherBaby, otherHousehold],
  );
}
test(
  "classification, revisions, dashboard access and paired facts",
  { skip: !engine },
  async () => {
    const db = await householdDatabase();
    try {
      await fixture(db);
      await db.exec(
        "alter table sleep add column sleep_type text, add column created_by_user_id uuid, add column updated_by_user_id uuid, add column updated_at timestamptz default now()",
      );
      for (const file of [
        "20261212090000_prediction_observations",
        "20261212100000_settling_attempts",
        "20261212110000_prediction_multi_household",
        "20261213090000_sleep_breaks",
        "20261213100000_prediction_admin",
      ])
        await db.exec(
          fs.readFileSync("supabase/migrations/" + file + ".sql", "utf8"),
        );
      await db.exec(`insert into private.prediction_admins values('${outsider}');
 insert into prediction_pilot(household_id,enabled) values('${household}',true);
 insert into sleep(id,baby_id,starttime,endtime) values
 ('${uuid(40)}','${baby}','2026-03-29 00:20Z','2026-03-29 00:55Z'),
 ('${uuid(41)}','${baby}','2026-03-29 01:03Z','2026-03-29 01:35Z');
 insert into prediction_observations(household_id,baby_id,source_sleep_id,source_start,wake_at,captured_at,checkpoint,timezone,previous_minutes,availability,production_version,experimental_version,production_at)
 values('${household}','${baby}','${uuid(40)}','2026-03-29 00:20Z','2026-03-29 00:55Z','2026-03-29 00:55Z',0,'Europe/Oslo',35,'ready','a','b','2026-03-29 01:13Z')`);
      const confirm = (actor, answer, token, expected = null) =>
        db.query("select confirm_break($1,$2,$3,$4,$5,$6,$7)", [
          baby,
          uuid(41),
          uuid(40),
          answer,
          expected,
          uuid(token),
          actor,
        ]);
      const report = async () =>
        (await db.query("select prediction_report() r")).rows[0].r.rows;
      await asUser(db, owner);
      await assert.rejects(report);
      await assert.rejects(db.query("select * from private.prediction_admins"));
      await confirm(owner, true, 60);
      await confirm(owner, true, 60);
      await asUser(db, parent);
      await assert.rejects(confirm(parent, false, 61));
      await confirm(parent, false, 62, uuid(60));
      await asUser(db, outsider);
      await assert.rejects(confirm(outsider, true, 63, uuid(62)));
      assert.equal(
        (await db.query("select * from sleep_breaks")).rows.length,
        0,
      );
      const [row] = await report();
      assert.equal(row.p, 10);
      assert.equal(row.r, null);
      assert.equal(row.gap, 8);
      assert.equal(row.continued, false);
      assert.equal(row.distinct_error, 10);
      await db.exec(`reset role;insert into sleep(id,baby_id,starttime,endtime) values
 ('${uuid(42)}','${baby}','2026-03-29 02:13Z','2026-03-29 02:35Z')`);
      await asUser(db, parent);
      await confirm(parent, true, 64, uuid(62));
      await asUser(db, outsider);
      const [changed] = await report();
      assert.equal(changed.p, 10);
      assert.equal(changed.distinct_error, -60);
      assert.equal(changed.first_break, true);
      await db.exec(
        `reset role;update sleep set deleted_at=now() where id='${uuid(41)}'`,
      );
      assert.equal(
        (await db.query("select * from sleep_breaks")).rows.length,
        0,
      );
      await db.exec(`update sleep set deleted_at=null where id='${uuid(41)}'`);
      await asUser(db, parent);
      await confirm(parent, true, 65);
      await asUser(db, outsider);
      await db.exec(
        `reset role;update sleep set starttime='2026-03-29 01:15Z' where id='${uuid(41)}';update prediction_pilot set enabled=false`,
      );
      assert.equal(
        (await db.query("select * from sleep_breaks")).rows.length,
        0,
      );
      assert.deepEqual(await report(), []);
    } finally {
      await db.close();
    }
  },
);
