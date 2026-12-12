const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {randomUUID:id}=require('node:crypto')
const sql=fs.readFileSync('supabase/migrations/20261212090000_prediction_observations.sql','utf8')
const engine=process.env.SLEEPY_TEST_PGLITE||path.join(require('node:os').tmpdir(),'sleepy-shadow-pg/node_modules/@electric-sql/pglite')
test('pilot authorization, immutable observations, revisions and read-only scoring',{skip:!fs.existsSync(engine)},async()=>{
 const {PGlite}=require(engine)
 const db=new PGlite()
 const [h,b,u,s,next,other,second]=Array.from({length:7},()=>id())
 const run=q=>db.exec(q)
 const one=async q=>(await db.query(q)).rows[0]
 try{
 await run(`create role anon; create role authenticated; create schema auth; create schema private;
 create function auth.uid() returns uuid language sql as $$select current_setting('app.uid')::uuid$$;
 create table households(id uuid primary key);create table babies(id uuid primary key);
 create table household_members(household_id uuid,user_id uuid,role text);
 create table baby_households(baby_id uuid,household_id uuid);
 create table sleep(id uuid primary key,baby_id uuid,starttime timestamptz,endtime timestamptz,deleted_at timestamptz,updated_at timestamptz default now());
 create function private.has_baby_role(uuid,text[]) returns boolean language sql as $$
 select exists(select from baby_households join household_members using(household_id) where baby_id=$1 and user_id=auth.uid() and role=any($2))$$;
 grant usage on schema auth,private to authenticated;grant select on all tables in schema public to authenticated;
 insert into households values ('${h}');insert into babies values ('${b}');
 insert into household_members values ('${h}','${u}','parent'),('${h}','${second}','caregiver');
 insert into baby_households values ('${b}','${h}');
 insert into sleep values ('${s}','${b}',current_date,current_date+interval '1 hour',null);
 set app.uid='${u}';`)
 await run(sql)
 const insert=`insert into prediction_observations(household_id,baby_id,source_sleep_id,source_start,wake_at,captured_at,
 checkpoint,timezone,previous_minutes,availability,production_version,experimental_version,production_at)
 values('${h}','${b}','${s}',current_date,current_date+interval '1 hour',current_date+interval '61 minutes',
 0,'Europe/Oslo',60,'ready','a','f',current_date+interval '2 hours')`
 await run('set role authenticated')
 await assert.rejects(run(insert),/row-level security/)
 await run(`reset role; insert into prediction_pilot(household_id,enabled) values('${h}',true);set role authenticated`)
 const both=await Promise.allSettled([run(insert),run(insert)])
 assert.equal(both.filter(x=>x.status==='fulfilled').length,1)
 await run(`set app.uid='${second}'`)
 await assert.rejects(run(insert),/duplicate/)
 await assert.rejects(run('update prediction_observations set production_at=null'),/permission/)
 await assert.rejects(run('delete from prediction_observations'),/permission/)
 const status=async()=> (await one(`select outcome_status from prediction_outcomes where baby_id='${b}'`))?.outcome_status
 await run('reset role');
 await run(fs.readFileSync('supabase/migrations/20261212110000_prediction_multi_household.sql','utf8'));
 await run('set role authenticated');
 assert.equal(await status(),'pending')
 const [h2,b2,u2,s2,h3]=Array.from({length:5},()=>id())
 await run(`reset role;insert into households values('${h2}'),('${h3}');
 insert into babies values('${b2}');
 insert into household_members values('${h2}','${u2}','parent'),('${h2}','${u}','caregiver');
 insert into baby_households values('${b2}','${h2}');
 insert into sleep values('${s2}','${b2}',current_date,current_date+interval '1 hour',null);
 insert into prediction_pilot(household_id,enabled) values('${h2}',true);set role authenticated`)
 await run(`set app.uid='${u}'`)
 assert.equal((await one('select count(*) n from prediction_pilot')).n,2)
 await assert.rejects(run(`insert into prediction_pilot(household_id,enabled) values('${h3}',true)`),/permission/)
 const insert2=insert.replaceAll(h,h2).replaceAll(b,b2).replaceAll(s,s2)
 await run(`set app.uid='${u2}'`);await run(insert2)
 assert.equal((await one('select count(*) n from prediction_observations')).n,1)
 await assert.rejects(run(insert.replaceAll(h,h2)),/row-level security/)
 await assert.rejects(run(insert),/row-level security/)
 await run(`reset role;update prediction_pilot set enabled=false where household_id='${h2}';set role authenticated`)
 assert.equal((await one('select count(*) n from prediction_observations')).n,0)
 await run(`reset role;update prediction_pilot set enabled=true where household_id='${h2}';set role authenticated`)
 assert.equal((await one('select count(*) n from prediction_observations')).n,1)
 await run(`set app.uid='${second}'`)
 assert.equal((await one('select count(*) n from prediction_observations')).n,1)

 await run(`set app.uid='${other}'`)
 assert.equal(await status(),undefined)
 await assert.rejects(run(insert),/row-level security/)
 await run(`reset role;set app.uid='${u}';insert into sleep values('${next}','${b}',current_date+interval '63 minutes',null,null);set role authenticated`)
 assert.equal(await status(),'resolved')
 const query=fs.readFileSync('experiments/onset/prospective.sql','utf8').replace(":'baby_id'","'"+b+"'")
 const scored=(await db.query(query)).rows.find(r=>r.model==='production')
 assert.equal(Number(scored.mae),57)
 const edit=async set=>run(`reset role;update sleep set ${set};set role authenticated`)
 await edit(`starttime=current_date+interval '60 minutes' where id='${next}'`)
 assert.equal(await status(),'captured_too_late')
 await edit(`starttime=current_date+interval '58 minutes' where id='${next}'`)
 assert.equal(await status(),'overlap')
 await edit(`deleted_at=now(),starttime=current_date+interval '63 minutes' where id='${next}'`)
 assert.equal(await status(),'outcome_deleted')
 await edit(`endtime=current_date+interval '55 minutes' where id='${s}'`)
 assert.equal(await status(),'source_edited')
 await edit(`deleted_at=now() where id='${s}'`)
 assert.equal(await status(),'source_deleted')
 await run(`reset role;delete from sleep where id='${s}'`)
 assert.equal((await one('select count(*) n from prediction_observations')).n,1)
 }finally{await db.close()}
})
