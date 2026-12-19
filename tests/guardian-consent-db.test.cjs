const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {householdDatabase,uuid,asUser}=require('./helpers/household-database.cjs');
// O owns H with legacy child L (no consent). P is a parent, V a viewer in H. X owns unrelated J with child K.
const [O,P,V,X,H,J,L,K]=Array.from({length:8},(_,i)=>uuid(i+701));
const migrations=['20261218120000_privacy_launch_safeguards','20261219120000_legacy_creation_notice','20261222100000_guardian_consent'];

test('guardian consent is explicit, auditable, scoped to adults with access and never changes the log',
  {skip:!process.env.SLEEPY_TEST_PGLITE}, async () => {
    const db=await householdDatabase();
    const one=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]??{})[0];
    try {
      await db.exec(`create table public.sleep_sound_events(ended_at timestamptz);
        create table public.prediction_observations(captured_at timestamptz);`);
      for(const id of [O,P,V,X])await db.query('insert into auth.users(id) values($1)',[id]);
      for(const [h,owner] of [[H,O],[J,X]])await db.query("insert into households(id,name,created_by_user_id) values($1,'Fixture',$2)",[h,owner]);
      for(const [h,u,r] of [[H,O,'owner'],[H,P,'parent'],[H,V,'viewer'],[J,X,'owner']])
        await db.query('insert into household_members(household_id,user_id,role) values($1,$2,$3)',[h,u,r]);
      for(const [b,h,owner] of [[L,H,O],[K,J,X]]){
        await db.query("insert into babies(id,name,created_by_user_id) values($1,'Child',$2)",[b,owner]);
        await db.query('insert into baby_households values($1,$2,now())',[b,h]);
      }
      await db.query('insert into sleep(id,baby_id) values($1,$2)',[uuid(790),L]);
      for(const m of migrations)await db.exec(fs.readFileSync(`supabase/migrations/${m}.sql`,'utf8'));

      // Existing child: listed for owner and parent, not for viewer or outsiders.
      await asUser(db,O);
      assert.deepEqual((await db.query('select children_needing_consent() id')).rows.map(r=>r.id),[L]);
      await asUser(db,V);
      assert.equal((await db.query('select children_needing_consent()')).rows.length,0);
      await assert.rejects(one('select give_guardian_consent($1,true,$2)',[L,'guardian']));
      await asUser(db,X);
      await assert.rejects(one('select give_guardian_consent($1,true,$2)',[L,'guardian']));
      await asUser(db,null,'anon');
      await assert.rejects(one('select children_needing_consent()'));

      // Consent needs every statement; it is idempotent and recorded once per adult.
      await asUser(db,P);
      await assert.rejects(one('select give_guardian_consent($1,false,$2)',[L,'guardian']));
      await assert.rejects(one('select give_guardian_consent($1,true,$2)',[L,'stranger']));
      assert.equal(await one('select give_guardian_consent($1,true,$2)',[L,'guardian']),true);
      assert.equal(await one('select give_guardian_consent($1,true,$2)',[L,'guardian']),true);
      await asUser(db,O);
      assert.equal((await db.query('select children_needing_consent()')).rows.length,0);
      await assert.rejects(db.query('select * from private.guardian_consents'));

      // New children require consent; the build 53 five-argument path still works without a consent record.
      const create="select create_baby_for_household($1,'New',null,true,'guardian',$2)";
      await assert.rejects(one(create,[H,false]));
      await assert.rejects(one(create,[H,null]));
      const created=await one(create,[H,true]);
      const legacy=await one("select create_baby_for_household($1,'Old app',null,true,'guardian')",[H]);
      const home=await one("select create_household_with_baby('Second','Child',null,true,'authorized_adult',true)");
      assert.deepEqual((await db.query('select children_needing_consent() id')).rows.map(r=>r.id),[legacy.id]);

      await db.exec('reset role');
      assert.deepEqual((await db.query(`select baby_id,user_id,authority,statement_version,source from private.guardian_consents order by consented_at,baby_id`)).rows,[
        {baby_id:L,user_id:P,authority:'guardian',statement_version:'consent-v1',source:'existing_child'},
        {baby_id:created.id,user_id:O,authority:'guardian',statement_version:'consent-v1',source:'child_created'},
        {baby_id:home.baby_id,user_id:O,authority:'authorized_adult',statement_version:'consent-v1',source:'child_created'},
      ]);
      // Family data and access are unchanged; erasing a child removes its consent records.
      assert.equal(await one('select count(*)::int from sleep where baby_id=$1',[L]),1);
      assert.equal(await one('select count(*)::int from household_members'),5); // four fixtures plus the owner of the new household
      await db.query('delete from sleep where baby_id=$1',[L]);
      await db.query('delete from baby_households where baby_id=$1',[L]);
      await db.query('delete from babies where id=$1',[L]);
      assert.equal(await one('select count(*)::int from private.guardian_consents where baby_id=$1',[L]),0);
    } finally { await db.close(); }
  });
