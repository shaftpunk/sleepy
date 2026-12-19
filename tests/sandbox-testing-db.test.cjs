const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {householdDatabase,uuid,asUser}=require('./helpers/household-database.cjs');
const enabled=!!process.env.SLEEPY_TEST_PGLITE;
// A owns test household H (V viewer, C caregiver). B owns ordinary production household J.
const [A,B,V,C,H,J,BABY,BABY_J]=Array.from({length:8},(_,i)=>uuid(i+301));
const project='projFixture',app='appFixture',HOUR=3600000;
const migrations=['20261113090000_revenuecat_verified_funding','20261218120000_privacy_launch_safeguards','20261219100000_plus_gate',
  '20261219110000_client_compatibility','20261220100000_household_plus_enforcement','20261221100000_sandbox_test_households'];
async function setup(){
  const db=await householdDatabase();
  for(const id of [A,B,V,C])await db.query('insert into auth.users(id) values($1)',[id]);
  for(const [id,owner] of [[H,A],[J,B]])await db.query("insert into households(id,name,created_by_user_id) values($1,'Fixture',$2)",[id,owner]);
  for(const [h,u,role] of [[H,A,'owner'],[H,V,'viewer'],[H,C,'caregiver'],[J,B,'owner']])await db.query('insert into household_members(household_id,user_id,role) values($1,$2,$3)',[h,u,role]);
  for(const [baby,h,owner] of [[BABY,H,A],[BABY_J,J,B]]){await db.query("insert into babies(id,name,created_by_user_id) values($1,'Baby',$2)",[baby,owner]);await db.query('insert into baby_households values($1,$2,now())',[baby,h]);}
  await db.exec(`create table sleep_sound_events(baby_id uuid,ended_at timestamptz); create table prediction_observations(captured_at timestamptz);
    alter table sleep_sound_events enable row level security; create policy fixture on sleep_sound_events for select to authenticated using(true);
    grant select on sleep_sound_events to authenticated;`);
  for(const name of migrations)await db.exec(fs.readFileSync('supabase/migrations/'+name+'.sql','utf8'));
  return db;
}
const admin=async(db,sql,params)=>{await db.exec('reset role');return db.query(sql,params);};
async function purchase(db,{user=A,household=H,baby=BABY,id='subSandbox',environment='sandbox',ends=24*HOUR,access=true,intent=true}={}){
  await db.exec('reset role');
  const i=intent?(await db.query("select revenuecat_prepare($1,$2,$3,$4,$5,'sleepy_plus_monthly',$6,$7) r",[user,project,app,household,baby,[],uuid(900+Math.floor(Math.random()*90000))])).rows[0].r:null;
  const job=(await db.query('select revenuecat_begin($1,$2,$3) r',[user,project,app])).rows[0].r;
  const source={id,chain:id,purchaseAt:new Date(Date.now()+1000).toISOString(),product:'sleepy_plus_monthly',environment,startsAt:new Date(Date.now()-60000).toISOString(),
    endsAt:new Date(Date.now()+ends).toISOString(),access,status:access?'active':'expired',renewal:'will_renew',pending:false,transaction:'tx-'+id,correlation:'tx-'+id};
  return (await db.query('select revenuecat_apply($1,$2,$3,$4,$5,$6,$7) r',[user,project,app,job.revision,JSON.stringify([source]),i?.intentId??null,'tx-'+id])).rows[0].r;
}
async function resolve(db,user=A,household=H){await asUser(db,user);const r=(await db.query('select resolve_household_entitlements($1) r',[household])).rows[0].r;await db.exec('reset role');return r;}
const available=async(db,household=H)=>(await admin(db,'select private.plus_available($1) a',[household])).rows[0].a;
const enforce=(db,household=H)=>admin(db,`insert into private.plus_enforcement_overrides(household_id,reason) values($1,'acceptance')`,[household]);
const allow=(db,household=H,hours=2)=>admin(db,`insert into private.sandbox_test_households(household_id,reason,approval_reference,expires_at)
  values($1,'TestFlight sandbox purchase acceptance','release-53',now()+make_interval(hours=>$2))`,[household,hours]);
const audit=async(db,action)=>(await admin(db,'select count(*)::int n from private.revenuecat_audit where action=$1',[action])).rows[0].n;

test('sandbox testing is off by default and needs explicit, expiring, audited approval plus household enforcement', {skip:!enabled},async()=>{const db=await setup();try{
  assert.equal((await purchase(db)).householdId,H,'verified sandbox purchase binds to the intended household');
  let r=await resolve(db);assert.equal(r.tier,'free');assert.equal(r.sandbox_test,false);assert.equal(r.enforced,false);
  await enforce(db);r=await resolve(db);assert.equal(r.tier,'free','sandbox never grants Plus without approval');assert.equal(await available(db),false);
  // Approval is refused without enforcement, without reason/reference/expiry, or beyond 30 days.
  await assert.rejects(allow(db,J),{code:'23514'});
  for(const sql of [`insert into private.sandbox_test_households(household_id,reason,approval_reference,expires_at) values('${H}','','r',now()+interval '1 hour')`,
    `insert into private.sandbox_test_households(household_id,reason,approval_reference,expires_at) values('${H}','x','',now()+interval '1 hour')`,
    `insert into private.sandbox_test_households(household_id,reason,approval_reference) values('${H}','x','r')`,
    `insert into private.sandbox_test_households(household_id,reason,approval_reference,expires_at) values('${H}','x','r',now()+interval '31 days')`,
    `insert into private.sandbox_test_households(household_id,reason,approval_reference,expires_at) values('${H}','x','r','infinity')`])
    await assert.rejects(admin(db,sql));
  // No client or service-role access to the allowlist or its helper; clients cannot record conflicts.
  for(const role of [[A,'authenticated'],[null,'service_role']]){
    await asUser(db,...role);
    for(const sql of ['select * from private.sandbox_test_households',`insert into private.sandbox_test_households(household_id,reason,approval_reference,expires_at) values('${H}','x','r',now()+interval '1 hour')`,
      'delete from private.sandbox_test_households',`select private.sandbox_test_until('${H}')`,
      ...(role[1]==='authenticated'?[`select revenuecat_conflict_event('e','h',array['${A}'::uuid])`]:[])])
      await assert.rejects(db.query(sql),{code:'42501'});
    await db.exec('reset role');
  }
  await allow(db);assert.equal(await audit(db,'sandbox_test_enabled'),1);
  r=await resolve(db);const allowEnd=new Date((await admin(db,'select expires_at from private.sandbox_test_households')).rows[0].expires_at).getTime();
  assert.equal(r.tier,'plus');assert.equal(r.sandbox_test,true,'labelled as sandbox test access, not a paid subscription');
  assert.equal(Date.parse(r.valid_until),allowEnd,'bounded by the approval, not the 24 h subscription');
  assert.ok(Date.parse(r.recheck_at)<=allowEnd);assert.equal(await available(db),true,'server Plus features follow the same rule');
  assert.equal((await resolve(db,V)).tier,'plus','household members share it');
  await asUser(db,B);await assert.rejects(db.query('select resolve_household_entitlements($1)',[H]),{code:'42501'});await db.exec('reset role');
  // Evidence stays sandbox and is never rewritten as production.
  assert.deepEqual((await admin(db,'select environment,count(*)::int n from private.entitlement_funding_sources group by 1')).rows,[{environment:'sandbox',n:1}]);
  assert.deepEqual((await admin(db,'select environment from private.revenuecat_subscription_chains')).rows,[{environment:'sandbox'}]);
}finally{await db.close();}});

test('ordinary households and production purchases are unaffected; production wins over sandbox labelling', {skip:!enabled},async()=>{const db=await setup();try{
  await purchase(db,{user:B,household:J,baby:BABY_J,id:'subSandboxJ'});await enforce(db,J);
  assert.equal((await resolve(db,B,J)).tier,'free','sandbox purchase in a non-approved household never grants Plus');
  await enforce(db);await allow(db);assert.equal((await resolve(db,B,J)).tier,'free','approval is household scoped');
  await purchase(db,{user:B,household:J,baby:BABY_J,id:'subProdJ',environment:'production',ends:72*HOUR,intent:false});
  // Unbound production chain: bind explicitly with the existing audited transfer.
  const chain=(await admin(db,"select id from private.revenuecat_subscription_chains where original_transaction_id='subProdJ'")).rows[0].id;
  await admin(db,'select revenuecat_transfer($1,$2,$3,$4,$5)',[B,project,app,chain,J]);
  let r=await resolve(db,B,J);assert.equal(r.tier,'plus');assert.equal(r.sandbox_test,false);assert.ok(Date.parse(r.valid_until)>Date.now()+70*HOUR);
  await admin(db,`insert into private.sandbox_test_households(household_id,reason,approval_reference,expires_at) values($1,'mixed','release-53',now()+interval '1 hour')`,[J]);
  r=await resolve(db,B,J);assert.equal(r.tier,'plus');assert.equal(r.sandbox_test,false,'real paid access is never labelled sandbox');assert.ok(Date.parse(r.valid_until)>Date.now()+70*HOUR);
  await admin(db,'delete from private.sandbox_test_households');assert.equal((await resolve(db,B,J)).tier,'plus','removing sandbox approval never touches production funding');
  assert.equal((await admin(db,"select count(*)::int n from private.entitlement_funding_sources where environment='production' and status='active'")).rows[0].n,1);
}finally{await db.close();}});

test('renewal, restore, expiry, revocation, approval expiry and removal end sandbox access promptly', {skip:!enabled},async()=>{const db=await setup();try{
  await purchase(db);await enforce(db);await allow(db);assert.equal((await resolve(db)).tier,'plus');
  // Renewal: a later subscription end is still capped by the approval.
  await purchase(db,{ends:30*24*HOUR,intent:false});let r=await resolve(db);assert.ok(Date.parse(r.valid_until)<=Date.now()+2*HOUR+1000);
  // Restore (no intent) keeps the bound chain and access.
  await purchase(db,{intent:false});assert.equal((await resolve(db)).tier,'plus');
  // Subscription expiry and revocation.
  await purchase(db,{intent:false,access:false});assert.equal((await resolve(db)).tier,'free');
  await purchase(db,{intent:false});assert.equal((await resolve(db)).tier,'plus');
  await purchase(db,{intent:false,access:false,ends:-30000});assert.equal((await resolve(db)).tier,'free');assert.equal(await available(db),false);
  await purchase(db,{intent:false});assert.equal((await resolve(db)).tier,'plus');
  // Approval expiry.
  await admin(db,"update private.sandbox_test_households set created_at=now()-interval '2 hours',expires_at=now()-interval '1 minute'");
  r=await resolve(db);assert.equal(r.tier,'free');assert.equal(r.sandbox_test,false);assert.equal(await available(db),false);
  // Removal takes effect on the next resolution.
  await admin(db,"update private.sandbox_test_households set created_at=now(),expires_at=now()+interval '1 hour'");assert.equal((await resolve(db)).tier,'plus');
  await admin(db,'delete from private.sandbox_test_households');assert.equal((await resolve(db)).tier,'free');assert.equal(await audit(db,'sandbox_test_disabled'),1);
  // Removing the household enforcement override also ends it (and returns to compatibility).
  await allow(db);assert.equal((await resolve(db)).tier,'plus');
  await admin(db,'delete from private.plus_enforcement_overrides');r=await resolve(db);assert.equal(r.tier,'free');assert.equal(r.enforced,false);assert.equal(r.sandbox_test,false);
  // An expiring override bounds access too.
  await admin(db,`insert into private.plus_enforcement_overrides(household_id,reason,expires_at) values($1,'short',now()+interval '20 minutes')`,[H]);
  r=await resolve(db);assert.equal(r.tier,'plus');assert.ok(Date.parse(r.valid_until)<=Date.now()+20*60000+1000);
  assert.equal((await admin(db,"select count(*)::int n from private.entitlement_funding_sources where environment<>'sandbox'")).rows[0].n,0);
}finally{await db.close();}});

test('ownership protection and household isolation are unchanged', {skip:!enabled},async()=>{const db=await setup();try{
  await purchase(db);await enforce(db);await allow(db);
  // Another member presenting the same sandbox chain is rejected with the typed conflict message.
  await assert.rejects(purchase(db,{user:C,intent:false}),error=>error.code==='42501'&&error.message==='Subscription ownership conflict');
  // An approved, enforced household cannot use another household's sandbox funding.
  await enforce(db,J);await admin(db,`insert into private.sandbox_test_households(household_id,reason,approval_reference,expires_at) values($1,'x','r',now()+interval '1 hour')`,[J]);
  assert.equal((await resolve(db,B,J)).tier,'free');
  // Purchaser removal stops qualification.
  await admin(db,'delete from household_members where household_id=$1 and user_id=$2',[H,A]);assert.equal((await resolve(db,V)).tier,'free');
}finally{await db.close();}});

test('webhook ownership conflict is terminal, audited and deduplicated; failures stay retryable', {skip:!enabled},async()=>{const db=await setup();try{
  const accept=async(id,hash='hash')=>(await admin(db,"select revenuecat_accept_event($1,$2,$3,'sandbox','TRANSFER',now(),$4,$5) r",[id,project,app,[A,B],hash])).rows[0].r;
  const status=async id=>(await admin(db,'select status from private.revenuecat_webhook_inbox where event_id=$1',[id])).rows[0].status;
  const work=async()=>(await admin(db,'select revenuecat_maintenance_work($1,$2) w',[project,app])).rows[0].w.events.map(e=>e.id);
  assert.equal(await accept('evt'),true);await admin(db,"select revenuecat_finish_event('evt','hash',false)");assert.equal(await status('evt'),'failed');
  assert.deepEqual(await work(),['evt'],'transient failure is retried');
  // A user outside the event cannot be recorded as conflicting.
  await admin(db,"select revenuecat_conflict_event('evt','hash',array[$1::uuid])",[C]);assert.equal(await status('evt'),'failed');
  await assert.rejects(admin(db,"select revenuecat_conflict_event('evt','hash',array[]::uuid[])"));
  assert.equal(await accept('evt'),true);await admin(db,"select revenuecat_conflict_event('evt','hash',array[$1::uuid])",[B]);
  assert.equal(await status('evt'),'conflict');assert.deepEqual(await work(),[],'conflicts are not retried');
  const rows=(await admin(db,"select actor_user_id,detail from private.revenuecat_audit where action='webhook_ownership_conflict'")).rows;
  assert.deepEqual(rows,[{actor_user_id:B,detail:{event_id:'evt'}}]);
  assert.equal(await accept('evt'),false,'duplicate delivery is acknowledged without reprocessing');
  await admin(db,"select revenuecat_finish_event('evt','hash',false)");assert.equal(await status('evt'),'conflict','a later failure cannot reopen it');
  await assert.rejects(accept('evt','other'),{code:'42501'});
}finally{await db.close();}});
