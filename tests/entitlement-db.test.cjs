const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { householdDatabase, baseline, uuid, asUser } = require('./helpers/household-database.cjs');
const engine = process.env.SLEEPY_TEST_PGLITE;
const [owner, parent, caregiver, viewer, outsider, household, otherHousehold, baby, otherBaby] = Array.from({length:9},(_,i)=>uuid(i+1));
async function fixture(db) {
  for (const id of [owner,parent,caregiver,viewer,outsider]) await db.query('insert into auth.users(id) values($1)',[id]);
  await db.query('insert into households(id,name,created_by_user_id) values($1,\'Family\',$3),($2,\'Other\',$4)',[household,otherHousehold,owner,outsider]);
  for(const [h,user,role] of [[household,owner,'owner'],[household,parent,'parent'],[household,caregiver,'caregiver'],[household,viewer,'viewer'],[otherHousehold,outsider,'owner']]) {
    await db.query('insert into household_members(household_id,user_id,role) values($1,$2,$3)',[h,user,role]);
  }
  await db.query('insert into babies(id,name,created_by_user_id) values($1,\'Baby\',$3),($2,\'Other baby\',$4)',[baby,otherBaby,owner,outsider]);
  await db.query('insert into baby_households(baby_id,household_id) values($1,$2),($3,$4)',[baby,household,otherBaby,otherHousehold]);
}
const resolve = async(db,h=household)=>(await db.query('select public.resolve_household_entitlements($1) as result',[h])).rows[0].result;
async function grant(db,{ h=household, source='beta', from='-1 day', until='1 day', status='active', environment='production' }={}) {
  await db.exec('reset role');
  return (await db.query(`insert into private.household_access_grants(household_id,source,environment,status,valid_from,valid_until,issued_by,provenance)
    values($1,$2,$3,$4,statement_timestamp()+$5::interval,case when $6::text is null then null else statement_timestamp()+$6::interval end,'test', '{"reason":"isolated test only"}') returning id`,[h,source,environment,status,from,until])).rows[0].id;
}
let sequence=0;
async function funding(db,{ h=household,purchaser=owner,from='-1 day',until='1 day',environment='production',status='active',transaction='transaction-'+(++sequence) }={}) {
  await db.exec('reset role');
  return (await db.query(`insert into private.entitlement_funding_sources(purchaser_user_id,funded_household_id,provider,external_customer_id,external_transaction_id,product_id,environment,status,valid_from,verified_access_until,verified_at,provenance)
    values($1,$2,'test-provider','test-customer',$3,'test-product',$4,$5,statement_timestamp()+$6::interval,statement_timestamp()+$7::interval,statement_timestamp(), '{}') returning id`,[purchaser,h,transaction,environment,status,from,until])).rows[0].id;
}

test('captured family baseline installs unchanged and Phase 1 does not issue any grants', {skip:!engine}, async()=>{
  const db=await householdDatabase();try{
    const rows=(await db.query('select count(*)::int as n from private.household_access_grants union all select count(*)::int from private.entitlement_funding_sources')).rows;
    assert.deepEqual(rows,[{n:0},{n:0}]);
    const registry=(await db.query('select private.entitlement_feature_definitions() as definitions')).rows[0].definitions;
    assert.deepEqual(registry,require('../src/entitlements/features.json'));
    for(const fn of baseline.functions){
      const types=fn.arguments ? fn.arguments.split(',').map(arg=>arg.trim().split(/\s+/).slice(1).join(' ')).join(',') : '';
      const def=(await db.query('select pg_get_functiondef($1::regprocedure) as definition',[`${fn.schema}.${fn.name}(${types})`])).rows[0].definition;
      assert.equal(def.replace(/\r/g,''),fn.definition.replace(/\r/g,''));
    }
  }finally{await db.close();}
});

test('resolver verifies caller membership and isolates household sources/private billing', {skip:!engine}, async()=>{
  const db=await householdDatabase();try{await fixture(db);await grant(db);
    await asUser(db,null,'anon');await assert.rejects(resolve(db),{code:'42501'});
    await asUser(db,outsider);await assert.rejects(resolve(db),{code:'42501'});
    assert.equal((await resolve(db,otherHousehold)).tier,'free');
    await asUser(db,parent);await assert.rejects(resolve(db,otherHousehold),{code:'42501'});
    const result=await resolve(db);assert.equal(result.tier,'plus');assert.equal(result.verification_state,'verified');
    assert.deepEqual(Object.keys(result).sort(),['household_id','tier','is_plus','features','verification_state','verified_at','valid_until','recheck_at','policy_version'].sort());
    for(const table of ['household_access_grants','entitlement_funding_sources']){
      for(const sql of [`select * from private.${table}`,`update private.${table} set status='active'`,`delete from private.${table}`,`insert into private.${table} default values`]) {
        await assert.rejects(db.query(sql),{code:'42501'});
      }
    }
  }finally{await db.close();}
});

test('Free, future, expired, revoked, sandbox and overlapping grants resolve by current qualifying source', {skip:!engine}, async()=>{
  const db=await householdDatabase();try{await fixture(db);await asUser(db,owner);
    assert.equal((await resolve(db)).tier,'free');
    for(const options of [{from:'-2 days',until:'-1 day'},{from:'1 day',until:'2 days'},{status:'revoked'},{environment:'sandbox'}]){
      await grant(db,options);await asUser(db,owner);assert.equal((await resolve(db)).tier,'free');
    }
    await grant(db,{source:'promotion',until:'2 days'});await asUser(db,viewer);
    let r=await resolve(db);assert.equal(r.is_plus,true);assert.ok(r.valid_until);
    await grant(db,{source:'lifetime',until:null});await asUser(db,viewer);r=await resolve(db);assert.equal(r.tier,'plus');assert.equal(r.valid_until,null);
  }finally{await db.close();}
});

test('multiple funding chains, membership removal, single assignment and private mutations are safe', {skip:!engine}, async()=>{
  const db=await householdDatabase();try{await fixture(db);
    await funding(db,{from:'-2 days',until:'-1 day'});await funding(db,{purchaser:outsider});await funding(db,{environment:'sandbox'});
    await asUser(db,parent);assert.equal((await resolve(db)).tier,'free');
    const first=await funding(db),second=await funding(db,{purchaser:parent,until:'2 days'});
    await asUser(db,viewer);assert.equal((await resolve(db)).tier,'plus');
    await db.exec('reset role');await db.query("update private.entitlement_funding_sources set status='expired' where id=$1",[first]);
    await asUser(db,viewer);assert.equal((await resolve(db)).tier,'plus');
    await db.exec('reset role');await db.query('delete from household_members where household_id=$1 and user_id=$2',[household,parent]);
    await asUser(db,viewer);assert.equal((await resolve(db)).tier,'free');
    await db.exec('reset role');await db.query('update private.entitlement_funding_sources set funded_household_id=$2,purchaser_user_id=$3 where id=$1',[second,otherHousehold,outsider]);
    await asUser(db,outsider);assert.equal((await resolve(db,otherHousehold)).tier,'plus');
    await asUser(db,viewer);assert.equal((await resolve(db)).tier,'free');
    await db.exec('reset role');await assert.rejects(funding(db,{transaction:'duplicate'}).then(()=>funding(db,{transaction:'duplicate'})),{code:'23505'});
  }finally{await db.close();}
});

test('grants and funding combine without one expired source cancelling another active source', {skip:!engine}, async()=>{
  const db=await householdDatabase();try{await fixture(db);
    const activeFunding=await funding(db);await grant(db,{from:'-2 days',until:'-1 day'});
    await asUser(db,viewer);assert.equal((await resolve(db)).tier,'plus');
    const activeGrant=await grant(db,{source:'promotion'});
    await db.query("update private.entitlement_funding_sources set status='expired' where id=$1",[activeFunding]);
    await asUser(db,viewer);assert.equal((await resolve(db)).tier,'plus');
    await db.exec('reset role');await db.query("update private.household_access_grants set status='revoked' where id=$1",[activeGrant]);
    await asUser(db,viewer);assert.equal((await resolve(db)).tier,'free');
    assert.equal((await db.query('select count(*)::int as n from household_members where household_id=$1',[household])).rows[0].n,4);
  }finally{await db.close();}
});

test('Plus never changes viewer/writer roles or authorizes another household baby', {skip:!engine}, async()=>{
  const db=await householdDatabase();try{await fixture(db);await grant(db);
    await asUser(db,viewer);assert.equal((await resolve(db)).tier,'plus');
    assert.equal((await db.query("select private.has_baby_role($1,array['owner','parent','caregiver']) as allowed",[baby])).rows[0].allowed,false);
    await assert.rejects(db.query('insert into sleep(id,baby_id) values($1,$2)',[uuid(30),baby]),{code:'42501'});
    await asUser(db,caregiver);await db.query('insert into sleep(id,baby_id) values($1,$2)',[uuid(31),baby]);
    await assert.rejects(db.query('insert into sleep(id,baby_id) values($1,$2)',[uuid(32),otherBaby]),{code:'42501'});
    await asUser(db,viewer);assert.equal((await db.query('update sleep set endtime=now() returning id')).rows.length,0);
  }finally{await db.close();}
});

test('existing Free household creation, owner invitations, acceptance and add-child behavior remain intact', {skip:!engine}, async()=>{
  const db=await householdDatabase();try{await fixture(db);await asUser(db,owner);
    const created=(await db.query("select create_household_with_baby('New technical household','New baby',null) as result")).rows[0].result;
    assert.equal((await resolve(db,created.household_id)).tier,'free');
    const invite=(await db.query("select create_household_invitation($1,'caregiver',24) as result",[household])).rows[0].result;
    assert.equal(invite.token.length,64);
    await asUser(db,parent);await assert.rejects(db.query("select create_household_invitation($1,'parent',24)",[household]));
    const child=(await db.query("select create_baby_for_household($1,'Sibling',null) as result",[household])).rows[0].result;assert.equal(child.name,'Sibling');
    await asUser(db,outsider);await db.query('select accept_household_invitation($1)',[invite.token]);
    assert.equal((await resolve(db)).tier,'free');
    assert.equal((await db.query('select role from household_members where household_id=$1 and user_id=$2',[household,outsider])).rows[0].role,'caregiver');
    await assert.rejects(db.query('select accept_household_invitation($1)',[invite.token]));
    await db.exec('reset role');
    const before=(await db.query('select count(*)::int as n from household_members where household_id=$1',[household])).rows[0].n;
    await grant(db,{from:'-2 days',until:'-1 day'});
    assert.equal((await db.query('select count(*)::int as n from household_members where household_id=$1',[household])).rows[0].n,before);
  }finally{await db.close();}
});

test('baseline guard detects authorization drift without rewriting policies or RPCs', {skip:!engine}, async()=>{
  const db=await householdDatabase();try{
    await db.exec('drop policy babies_select_member on babies');
    await assert.rejects(db.exec(fs.readFileSync('supabase/migrations/20261112090000_household_authorization_baseline.sql','utf8')),/baseline policy drift/);
  }finally{await db.close();}
});

test('paid gate protects new shares, redemption, linked sound and server scopes without deleting data', {skip:!engine}, async()=>{
 const db=await householdDatabase()
 try {
  await fixture(db)
  await db.exec(`create table sleep_sound_events(baby_id uuid);
    alter table sleep_sound_events enable row level security;
    create policy fixture on sleep_sound_events for select to authenticated using(true);
    grant select on sleep_sound_events to authenticated;
    insert into sleep_sound_events values('${baby}'),('${otherBaby}')`)
  await db.exec(fs.readFileSync('supabase/migrations/20261219100000_plus_gate.sql','utf8'))
  const invite=async()=> (await db.query("select create_household_invitation($1,'caregiver',24) v",[household])).rows[0].v.token
  const sound=async()=> (await db.query('select * from sleep_sound_events')).rows.length
  const scope=()=> db.query('select plus_child_scopes($1,$2) s',[owner,baby])
  await asUser(db,owner)
  const token=await invite()
  assert.equal(await sound(),1)
  await assert.rejects(scope(),{code:'42501'})
  await assert.rejects(db.exec('update private.plus_gate set enabled=true'),{code:'42501'})
  await asUser(db,null,'postgres')
  await db.exec('update private.plus_gate set enabled=true')
  await grant(db,{environment:'sandbox'})
  await funding(db,{environment:'sandbox'})
  await asUser(db,owner)
  await assert.rejects(invite(),{code:'42501'})
  assert.equal(await sound(),0)
  await asUser(db,outsider)
  await assert.rejects(db.query('select accept_household_invitation($1)',[token]),{code:'42501'})
  await funding(db)
  await asUser(db,owner)
  assert.ok(await invite())
  await asUser(db,outsider)
  await db.query('select accept_household_invitation($1)',[token])
  assert.equal(await sound(),1)
  await asUser(db,null,'service_role')
  assert.deepEqual((await scope()).rows[0].s,[household])
  await asUser(db,null,'postgres')
  await db.exec("update private.entitlement_funding_sources set status='revoked'")
  await asUser(db,viewer)
  assert.equal(await sound(),0)
  assert.equal((await resolve(db)).tier,'free')
  await asUser(db,null,'postgres')
  assert.equal(await sound(),2)
  await db.exec('update private.plus_gate set enabled=false')
  await asUser(db,owner)
  assert.equal(await sound(),1)
 } finally {await db.close()}
})

test('independent client minima deny legacy protected operations without granting Plus or blocking rights', {skip:!engine}, async()=>{
 const db=await householdDatabase()
 try {
  await fixture(db)
  await db.exec(`create table sleep_sound_events(baby_id uuid,ended_at timestamptz);
    create table prediction_observations(captured_at timestamptz);
    alter table sleep_sound_events enable row level security;
    create policy fixture on sleep_sound_events for select to authenticated using(true);
    grant select on sleep_sound_events to authenticated;
    insert into sleep_sound_events values('${baby}',now())`)
  for(const name of ['20261218120000_privacy_launch_safeguards','20261219100000_plus_gate','20261219110000_client_compatibility']){
   await db.exec(fs.readFileSync('supabase/migrations/'+name+'.sql','utf8'))
  }
  const invite=()=>db.query("select create_household_invitation($1,'viewer',24)",[household])
  const sound=async()=> (await db.query('select * from sleep_sound_events')).rows.length
  const scope=async client=>(await db.query('select supported_plus_scopes($1,$2,$3) s',[owner,baby,client])).rows[0].s
  const headers=client=>db.query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-client-info':client})])
  await asUser(db,null,'anon')
  assert.deepEqual((await db.query('select sleepy_compatibility() p')).rows[0].p,{min_ios:0,min_web:0,app_id:null})
  await asUser(db,owner)
  await invite()
  assert.equal(await sound(),1)
  await assert.rejects(db.exec('update private.client_compatibility set min_web=1'),{code:'42501'})
  await assert.rejects(scope('sleepy-web/1'),{code:'42501'})
  await asUser(db,null,'postgres')
  await assert.rejects(db.exec('update private.client_compatibility set min_ios=51'),{code:'23514'})
  await db.exec("update private.client_compatibility set min_web=2,min_ios=51,app_id='1234567890'; update private.plus_gate set enabled=true")
  await headers('sleepy-ios/999')
  await asUser(db,owner)
  await assert.rejects(invite(),{code:'42501'})
  assert.equal(await sound(),0)
  await grant(db)
  for(const [client,allow] of [['',false],['supabase-js/2',false],['sleepy-ios/50',false],['sleepy-web/1',false],['sleepy-web/2',true],['sleepy-ios/51',true],['sleepy-ios/52',true],['sleepy-ios/52x',false]]){
    await asUser(db,null,'service_role')
    assert.deepEqual(await scope(client),allow?[household]:[])
    assert.deepEqual((await db.query('select plus_child_scopes($1,$2) s',[owner,baby])).rows[0].s,[])
    await headers(client)
    await asUser(db,owner)
    if(allow) await invite()
    else await assert.rejects(invite(),{code:'42501'})
    assert.equal(await sound(),Number(allow))
    await db.query("select submit_privacy_request($1,'access')",[owner])
    await db.query('select * from sleep')
  }
  await asUser(db,null,'postgres')
  await db.exec('update private.client_compatibility set min_ios=0,min_web=0')
  await asUser(db,owner)
  await invite()
  assert.equal(await sound(),1)
 } finally {await db.close()}
})

test('household-scoped enforcement restricts only that household, honours admin grants and rolls back independently', {skip:!engine}, async()=>{
 const db=await householdDatabase()
 try {
  await fixture(db)
  await db.exec(`create table sleep_sound_events(baby_id uuid,ended_at timestamptz);
    create table prediction_observations(captured_at timestamptz);
    alter table sleep_sound_events enable row level security;
    create policy fixture on sleep_sound_events for select to authenticated using(true);
    grant select on sleep_sound_events to authenticated;
    insert into sleep_sound_events values('${baby}',now()),('${otherBaby}',now())`)
  for(const name of ['20261218120000_privacy_launch_safeguards','20261219100000_plus_gate','20261219110000_client_compatibility','20261220100000_household_plus_enforcement'])
   await db.exec(fs.readFileSync('supabase/migrations/'+name+'.sql','utf8'))
  const invite=()=>db.query("select create_household_invitation($1,'viewer',24)",[household])
  const sound=async()=> (await db.query('select * from sleep_sound_events')).rows.length
  const as=async(user,role)=>asUser(db,user,role)
  const admin=sql=>as(null,'postgres').then(()=>db.exec(sql))
  const scopes=async()=>{await as(null,'service_role');return (await db.query('select supported_plus_scopes($1,$2,$3) s',[owner,baby,'sleepy-web/1'])).rows[0].s}
  // 1. Global off, no override: unchanged unrestricted compatibility.
  await as(owner);let r=await resolve(db)
  assert.equal(r.enforced,false);assert.equal(r.tier,'free');assert.equal(r.policy_version,1)
  assert.deepEqual(Object.keys(r).sort(),['household_id','tier','is_plus','features','verification_state','verified_at','valid_until','recheck_at','policy_version','enforced'].sort())
  await invite();assert.equal(await sound(),1);assert.deepEqual(await scopes(),[household])
  // Ordinary users can neither see nor write overrides, nor evaluate another household.
  for(const user of [owner,outsider]){
   await as(user)
   for(const sql of ['select * from private.plus_enforcement_overrides',"insert into private.plus_enforcement_overrides(household_id,reason) values('"+household+"','x')",'delete from private.plus_enforcement_overrides',"select private.plus_enforced('"+household+"')"])
    await assert.rejects(db.query(sql),{code:'42501'})
  }
  await as(null,'service_role');await assert.rejects(db.query('select * from private.plus_enforcement_overrides'),{code:'42501'})
  // 2. Global off, household enforced: Free restrictions for that household only.
  await admin(`insert into private.plus_enforcement_overrides(household_id,reason,expires_at) values('${household}','acceptance test',now()+interval '2 hours')`)
  await as(viewer);r=await resolve(db);assert.equal(r.enforced,true);assert.equal(r.tier,'free')
  assert.ok(Date.parse(r.recheck_at)<=Date.parse(r.verified_at)+300000)
  await as(owner);await assert.rejects(invite(),{code:'42501'});assert.equal(await sound(),0);assert.deepEqual(await scopes(),[])
  await as(outsider);r=await resolve(db,otherHousehold);assert.equal(r.enforced,false,'other households unaffected');assert.equal(await sound(),1)
  await db.query('select * from sleep');await db.query("select submit_privacy_request($1,'access')",[outsider])
  await as(owner);await db.query('select * from sleep');await db.query("select submit_privacy_request($1,'access')",[owner])
  // 3. Enforced household with a temporary admin grant: Plus available; sandbox never counts.
  await funding(db,{environment:'sandbox'});await grant(db,{environment:'sandbox'})
  await as(owner);assert.equal((await resolve(db)).tier,'free');await assert.rejects(invite(),{code:'42501'})
  const id=await grant(db,{source:'admin',from:'-1 minute',until:'1 hour'})
  await as(viewer);r=await resolve(db);assert.equal(r.tier,'plus');assert.equal(r.enforced,true);assert.ok(r.valid_until)
  await as(owner);const token=(await invite()).rows[0].create_household_invitation.token;assert.equal(await sound(),1);assert.deepEqual(await scopes(),[household])
  // A Free account may join the funded household while it is enforced.
  await as(outsider);await db.query('select accept_household_invitation($1)',[token]);assert.equal((await resolve(db)).tier,'plus')
  // Revocation and expiry return the household to Free without deleting data.
  await admin(`update private.household_access_grants set status='revoked' where id='${id}'`)
  await as(owner);assert.equal((await resolve(db)).tier,'free');assert.equal(await sound(),0)
  await as(outsider);assert.equal((await resolve(db)).tier,'free','existing membership survives the lapse');await db.query('select * from sleep')
  await grant(db,{source:'admin',from:'-2 hours',until:'-1 hour'})
  await as(owner);assert.equal((await resolve(db)).tier,'free');await assert.rejects(invite(),{code:'42501'})
  await as(null,'postgres');assert.equal(await sound(),2)
  // 4. Independent rollback: global on keeps everyone enforced; removing the override does not lift the gate.
  await admin('update private.plus_gate set enabled=true')
  await as(outsider);assert.equal((await resolve(db,otherHousehold)).enforced,true);assert.equal(await sound(),0)
  await admin(`delete from private.plus_enforcement_overrides where household_id='${household}'`)
  await as(owner);assert.equal((await resolve(db)).enforced,true,'override cannot bypass global enforcement');assert.equal(await sound(),0)
  await admin(`insert into private.plus_enforcement_overrides(household_id,reason) values('${household}','re-added')`)
  await admin('update private.plus_gate set enabled=false')
  await as(owner);assert.equal((await resolve(db)).enforced,true,'global rollback keeps the scoped override');
  await as(outsider);assert.equal((await resolve(db,otherHousehold)).enforced,false)
  // Expired override and deleted override both return to compatibility.
  await admin(`update private.plus_enforcement_overrides set created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where household_id='${household}'`)
  await as(owner);assert.equal((await resolve(db)).enforced,false);await invite();assert.equal(await sound(),1)
  await admin('delete from private.plus_enforcement_overrides')
  await as(owner);assert.equal((await resolve(db)).enforced,false)
  // A missing gate row fails closed for everyone.
  await admin('delete from private.plus_gate')
  await as(outsider);assert.equal((await resolve(db,otherHousehold)).enforced,true)
 } finally {await db.close()}
})
