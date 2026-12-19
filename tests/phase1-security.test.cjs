const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {householdDatabase,asUser,uuid}=require('./helpers/household-database.cjs')
const read=p=>fs.readFileSync(p,'utf8')
const migration=name=>read('supabase/migrations/'+name+'.sql')
test('legacy message content and family identifiers cannot enter lock-screen payloads', async()=>{
  const {validateFamilyMessageRequest}=await import('../supabase/functions/family-message/validation.ts')
  const {privateNotification}=await import('../supabase/functions/_shared/privateNotification.ts')
  const babyId='11111111-1111-4111-8111-111111111111'
  const request={baby_id:babyId,message:'private fixture',title:'private fixture',url:'/private'}
  assert.deepEqual(validateFamilyMessageRequest(request),{babyId})
  assert.equal(validateFamilyMessageRequest({message:'private fixture'}),null)
  for(const kind of ['family','sleep','feeding']){
    const notice=privateNotification(kind,request)
    assert.deepEqual(Object.keys(notice).sort(),['body','title','url'])
    assert.equal(notice.title,'Sleepy')
    assert.ok(['/settings/family','/log','/'].includes(notice.url))
    assert.doesNotMatch(JSON.stringify(notice),/private|11111111/)
  }
})
test('Apple code exchange requires matching identity and nonce before revocation', async()=>{
  const { revokeAppleAuthorization } = await import('../supabase/functions/_shared/appleErasure.ts')
  const input={code:'fixture-code',nonce:'a'.repeat(64),subject:'subject',clientId:'client',secret:'fixture-secret'}
  const nonce=require('node:crypto').createHash('sha256').update(input.nonce).digest('hex')
  for(const scenario of ['success','wrong subject','wrong nonce','expired code','revoke failure']){
    const requests=[]
    const operation=revokeAppleAuthorization(input,{
      async fetch(url,options){
        const path=new URL(url).pathname
        requests.push(path)
        assert.equal(options.redirect,'error')
        if(path==='/auth/token') return scenario==='expired code'
          ? new Response(null,{status:400})
          : Response.json({id_token:'identity',refresh_token:'refresh'})
        assert.equal(options.body.get('token'),'refresh')
        return new Response(null,{status:scenario==='revoke failure'?503:200})
      },
      async verify(){
        return {sub:scenario==='wrong subject'?'other':input.subject,nonce:scenario==='wrong nonce'?'other':nonce}
      }
    })
    if(scenario==='success') await operation
    else await assert.rejects(operation)
    assert.deepEqual(requests,['success','revoke failure'].includes(scenario)?['/auth/token','/auth/revoke']:['/auth/token'])
  }
})
test('legacy push cannot dispatch and reminder denies untrusted requests before privileged work', async()=>{
  const legacy=await import('../supabase/functions/send-push/index.ts')
  assert.equal(legacy.default.fetch().status,410)
  const {reminderAuthorized,allowedPushEndpoint}=await import('../supabase/functions/_shared/reminderAuth.ts')
  const key='a'.repeat(64)
  for(const [method,supplied,secret,expected] of [
    ['POST',key,key,true],['GET',key,key,false],['POST',key,undefined,false],
    ['POST','', '',false],['POST','b'.repeat(64),key,false],['POST','',key,false]
  ]) {
    const req=new Request('https://example.org',{method,headers:{authorization:'Bearer test','x-sleepy-reminder-key':supplied}})
    assert.equal(await reminderAuthorized(req,secret),expected)
  }
  assert.ok(allowedPushEndpoint('https://web.push.apple.com/x'))
  for(const url of ['https://fcm.googleapis.com.invalid','http://fcm.googleapis.com','https://localhost','invalid'])
    assert.equal(allowedPushEndpoint(url),false)
  const s=read('supabase/functions/check-feeding-reminders/index.ts')
  const ts=require('typescript')
  const exports={}
  const reads=[]
  const db={
    from(table){
      reads.push(table)
      assert.equal(table,'notification_settings')
      return {select(){return this},eq(){return this},not(){return this},
        data:[{user_id:'former',baby_id:'baby'}]}
    },
    async rpc(name,params){
      assert.equal(name,'feeding_reminder_member')
      assert.deepEqual({...params},{p_user:'former',p_baby:'baby'})
      reads.push(name)
      return {data:false}
    }
  }
  const dependencies={
    '../_shared/reminderAuth.ts':{reminderAuthorized,allowedPushEndpoint},
    'npm:web-push@3.6.7':{default:{setVapidDetails(){}}},
    'npm:@supabase/supabase-js@2.57.4':{createClient:()=>db},
  }
  require('node:vm').runInNewContext(ts.transpileModule(s,{compilerOptions:{
    esModuleInterop:false,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
  }}).outputText,{console,exports,require:id=>dependencies[id],Response,Deno:{env:{get:()=>key}}})
  const invoke=headers=>exports.default.fetch(new Request('https://example.org',{method:'POST',headers}))
  assert.equal((await invoke({authorization:'Bearer test'})).status,401)
  assert.deepEqual(reads,[])
  assert.equal((await invoke({'x-sleepy-reminder-key':key})).status,200)
  assert.deepEqual(reads,['notification_settings','feeding_reminder_member'])
})
// Existing trigger body, verified against the production whitespace-normalized hash.
const audit=`begin
if auth.uid() is null then raise exception 'Authentication required'; end if;
if tg_op = 'INSERT' then
 new.created_by_user_id := auth.uid();
 new.updated_by_user_id := auth.uid();
 new.deleted_at := null;
 new.deleted_by_user_id := null;
elsif tg_op = 'UPDATE' then
 -- Creator must never change.
 new.created_by_user_id := old.created_by_user_id;
 -- A record cannot be moved to another baby.
 if new.baby_id is distinct from old.baby_id then raise exception 'Changing baby_id is not allowed'; end if;
 new.updated_by_user_id := auth.uid();
 -- Soft delete has just happened.
 if old.deleted_at is null and new.deleted_at is not null then
 new.deleted_by_user_id := auth.uid();
 -- Prevent changing who deleted the record afterwards.
 elsif old.deleted_at is not null then new.deleted_by_user_id := old.deleted_by_user_id;
 else new.deleted_by_user_id := null; end if;
end if;
return new;
end;`
test('isolated household RLS, opt-in, review gates, shared and sole erasure', {skip:!process.env.SLEEPY_TEST_PGLITE},async()=>{
  const db=await householdDatabase()
  const [a,b,c,h,j,x,y]=Array.from({length:7},(_,i)=>uuid(300+i))
  const one=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0]
  try {
    await db.exec(migration('20261113090000_revenuecat_verified_funding'))
    await db.exec(`
      create table notification_settings(user_id uuid,baby_id uuid);
      create table push_subscriptions(user_id uuid);
      create policy legacy on notification_settings for all using(true);
      create policy legacy on push_subscriptions for all using(true);
      grant all on notification_settings,push_subscriptions to authenticated;
      alter table sleep add updated_at timestamptz default now(), add sleep_type text;
      create function public.set_sleepy_audit_fields() returns trigger language plpgsql as $$${audit}$$;
      alter table feed add deleted_at timestamptz;
      insert into auth.users(id) values ('${a}'),('${b}'),('${c}');
      insert into households(id,name,created_by_user_id) values ('${h}','shared','${a}'),('${j}','solo','${a}');
      insert into household_members(household_id,user_id,role) values
        ('${h}','${a}','owner'),('${h}','${b}','parent'),('${h}','${c}','caregiver'),('${j}','${a}','owner');
      insert into babies(id,name,created_by_user_id) values ('${x}','shared','${a}'),('${y}','solo','${a}');
      insert into baby_households(baby_id,household_id) values ('${x}','${h}'),('${x}','${j}'),('${y}','${j}');
      insert into notification_settings values(null,null),('${a}','${x}'),('${b}','${y}'),('${b}','${x}');
      insert into push_subscriptions values(null),('${a}'),('${b}');
    `)
    for (const t of ['sleep','feed']) await db.exec(`
      alter table ${t} add created_by_user_id uuid references auth.users, add updated_by_user_id uuid references auth.users, add deleted_by_user_id uuid references auth.users;
      insert into ${t}(id,baby_id,created_by_user_id,updated_by_user_id) values(gen_random_uuid(),'${x}','${a}','${b}'),(gen_random_uuid(),'${y}','${a}','${a}');
      create trigger audit before insert or update on ${t} for each row execute function public.set_sleepy_audit_fields();`)
    for (const file of fs.readdirSync('supabase/migrations').sort().filter(f =>
      /^(20260908170000|20261121120000|2026121[23])/.test(f))) {
      await db.exec(read('supabase/migrations/'+file))
    }
    await db.exec(`
      insert into sleep_sound_events(sleep_id,baby_id,started_at,ended_at,avg_level,max_level,created_by_user_id)
        select id,baby_id,now(),now(),0.1,0.2,'${a}' from sleep;
      insert into diaper_changes(baby_id,type,created_by) select id,'wet','${a}' from babies;
      insert into settling_attempts(id,baby_id,revision,started_at,caregiver,status,sleep_id,ended_at)
        select gen_random_uuid(),baby_id,gen_random_uuid(),now(),'${a}','success',id,now() from sleep;`)
    await db.exec(migration('20261218090000_notification_isolation'))
    await db.exec(migration('20261218100000_account_erasure'))
    await db.exec('create table auth.identities(user_id uuid references auth.users on delete cascade, provider text, last_sign_in_at timestamptz)')
    await db.exec(migration('20261218110000_apple_erasure'))
    await asUser(db,b)
    assert.equal(await one("select has_table_privilege('notification_settings','TRUNCATE')"),false)
    await assert.rejects(one('select prediction_report()'),/privilege|42501/i)
    for (const t of ['notification_settings','push_subscriptions']) {
      assert.equal(await one('select count(*)::int from '+t),1)
      await assert.rejects(db.exec('insert into '+t+' default values'))
    }
    await assert.rejects(db.query('update notification_settings set baby_id=$1',[y]))
    await assert.rejects(one('select feeding_reminder_member($1,$2)',[b,y]))
    const request='select request_account_erasure($1)'
    await assert.rejects(one(request,[a]))
    await asUser(db,null,'anon')
    await assert.rejects(one(request,[a]))
    await asUser(db,b,'service_role')
    assert.equal(await one('select feeding_reminder_member($1,$2)',[b,y]),false)
    assert.equal(await one('select feeding_reminder_member($1,$2)',[b,x]),true)
    await asUser(db,a)
    const ticket=await one(request,[a])
    assert.equal(await one(request,[a]),ticket)
    const finish=(successor,children=[y],who=a,id=ticket)=>db.query(
      'select private.complete_account_erasure($1,$2,$3,$4,$5)',[who,id,[j],children,JSON.stringify({[h]:successor})])
    await assert.rejects(finish(b))
    await asUser(db,null,'postgres')
    await db.query("insert into auth.identities values($1,'apple',now())",[a])
    await assert.rejects(finish(b),/Apple revocation/)
    await asUser(db,a)
    await assert.rejects(one('select record_apple_erasure($1)',[a]),/permission/)
    await asUser(db,null,'service_role')
    assert.equal(await one('select record_apple_erasure($1)',[a]),ticket)
    await asUser(db,null,'postgres')
    await assert.rejects(finish(c),/successor/)
    await assert.rejects(finish(b,[x,y]),/scope/)
    await assert.rejects(finish(b,[y],a,uuid(444)),/pending/)
    // Force failure at the final auth deletion after the family cleanup.
    await db.exec(`create table retained_reference(owner uuid references auth.users);
      insert into retained_reference values ('${a}');`)
    await assert.rejects(finish(b),/foreign key/)
    assert.equal(await one('select role from household_members where user_id=$1',[b]),'parent')
    assert.equal(await one('select count(*)::int from private.account_erasure_requests'),1)
    await db.exec('drop table retained_reference')
    assert.equal(await one('select count(*)::int from sleep'),2)
    await db.exec(fs.readFileSync('scripts/restore-erasure.sql','utf8'))
    const replay = () => one('select pg_temp.replay_erasure($1,$2,$3,$4,$5)',[a,ticket,[j],[y],JSON.stringify({[h]:b})])
    await assert.rejects(replay(),{code:'42501'})
    await db.exec("set sleepy.restore='offline'")
    assert.equal(await replay(),'replayed')
    assert.equal(await replay(),'absent')
    await assert.rejects(finish(b),/pending/)
    await asUser(db,a)
    await assert.rejects(db.query('insert into push_subscriptions values ($1)',[a]),/foreign key/)
    await asUser(db,null,'postgres')
    assert.equal(await one('select count(*)::int from auth.users'),2)
    assert.equal(await one('select count(*)::int from babies'),1)
    assert.equal(await one('select count(*)::int from households'),1)
    for(const [table,author] of [['diaper_changes','created_by'],['sleep_sound_events','created_by_user_id'],['settling_attempts','caregiver']]) {
      assert.equal(await one('select count(*)::int from '+table),1)
      assert.equal(await one('select '+author+' from '+table),null)
    }
    assert.equal(await one('select role from household_members where user_id=$1',[b]),'owner')
    for (const t of ['sleep','feed']) {
      assert.equal(await one('select count(*)::int from '+t),1)
      assert.equal(await one('select created_by_user_id is null and updated_by_user_id=$1 from '+t,[b]),true)
    }
    await asUser(db,c)
    const caregiver=await one(request,[c])
    await asUser(db,null,'postgres')
    await db.query("select private.complete_account_erasure($1,$2,'{}','{}','{}')",[c,caregiver])
    assert.equal(await one('select count(*)::int from household_members'),1)
    assert.equal(await one('select count(*)::int from sleep'),1)
    await db.exec(`set request.jwt.claim.sub='${b}'`)
    await assert.rejects(db.query('update sleep set baby_id=$1',[y]),/Changing baby_id/)
    await db.query('update sleep set created_by_user_id=$1',[b])
    assert.equal(await one('select created_by_user_id from sleep'),null)
  } finally {await db.close()}
})
