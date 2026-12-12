const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { householdDatabase, uuid, asUser } = require('./helpers/household-database.cjs');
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
test('settling RPC on captured authorization baseline alongside shadow', {skip:!engine}, async()=>{
 const db=await householdDatabase()
 try {
 await fixture(db)
 await db.exec('alter table sleep add column sleep_type text, add column created_by_user_id uuid, add column updated_by_user_id uuid, add column updated_at timestamptz default now()')
 for(const file of ['20261212090000_prediction_observations','20261212100000_settling_attempts'])
   await db.exec(fs.readFileSync('supabase/migrations/'+file+'.sql','utf8'))
 let actor=owner
 async function login(id){actor=id;await asUser(db,id)}
 const action=(id,op,at,rev=id,expected=id,b=baby)=>db.query(
 'select settle($1,$2,$3,$4,$5,$6,$7)',[b,uuid(id),op,'2025-01-02T'+at+':00Z',uuid(rev),uuid(expected),actor])
 const rows=async()=> (await db.query('select * from settling_attempts order by started_at')).rows
 await login(owner)
 await assert.rejects(action(11,'start','12:15',11,11,otherBaby))
 await assert.rejects(db.exec('delete from settling_attempts'))
 await db.query("insert into sleep(id,baby_id,starttime,endtime) values($1,$2,'2025-01-02 10:00Z','2025-01-02 11:00Z')",[uuid(42),baby])
 await action(11,'start','12:15')
 await action(11,'start','12:15')
 await assert.rejects(action(12,'start','12:18'))
 await assert.rejects(action(11,'cancel','12:10',21))
 await action(11,'cancel','12:30',21)
 await assert.rejects(action(11,'finish','12:32',22))
 await assert.rejects(action(12,'start','12:29'))
 await action(12,'start','12:40')
 await action(12,'edit','12:45',22)
 await login(caregiver)
 await assert.rejects(action(12,'finish','12:52',23))
 await assert.rejects(action(12,'finish','12:44',23,22))
 const race=await Promise.allSettled([action(12,'finish','12:52',23,22),action(12,'finish','12:53',24,22),action(12,'cancel','12:53',25,22)])
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
 await action(12,'finish','12:52',23,22)
 assert.deepEqual((await rows()).map(a=>[a.status,(a.ended_at-a.started_at)/60000]),[['interrupted',15],['success',7]])
 assert.equal((await db.query('select * from sleep where endtime is null')).rows.length,1)
 await assert.rejects(action(13,'start','13:00'))
 const report=fs.readFileSync('experiments/onset/settling.sql','utf8').replace(":'baby_id'","'"+baby+"'").replaceAll("now()","timestamptz '2025-01-03'")
 const results=(await db.query(report)).rows
 assert.equal(results.length,4)
 assert.equal(Number(results[0].multiple_attempts),1)
 assert.equal(Number(results[0].mean_active),22)
 assert.equal(Number(results[0].mean_elapsed),37)
 assert.equal(Number(results[0].typical_minutes),7)
 await login(outsider)
 assert.equal((await rows()).length,0)
 await login(viewer)
 await assert.rejects(action(13,'start','13:00'))
 await db.exec("reset role; update sleep set starttime='2025-01-02 12:55Z' where endtime is null")
 assert.equal((await rows())[1].ended_at.getUTCMinutes(),55)
 await db.exec("delete from sleep")
 assert.equal((await rows())[1].status,'invalid')
 await login(parent)
 await action(13,'start','13:00')
 await db.query("insert into sleep(id,baby_id,starttime) values($1,$2,now())",[uuid(41),baby])
 assert.equal((await rows())[2].status,'invalid')
 await db.exec("reset role; delete from sleep")
 await login(owner)
 await action(14,'start','13:15')
 await action(14,'finish','13:20',35)
 await db.exec("reset role; update sleep set deleted_at=now()")
 assert.equal((await rows())[3].status,'invalid')
 assert.equal((await rows())[3].sleep_id,null)
 await db.exec("delete from sleep")
 await login(parent)
 await action(15,'start','13:30')
 await action(15,'finish','13:35',36)
 await db.exec("reset role; update sleep set starttime='2025-01-02T13:29:00Z'")
 assert.equal((await rows())[4].status,'invalid')
 }finally{await db.close()}
})

test('settling alone supports legacy registration before install and after rollback', {skip:!engine},async()=>{
 const db=await householdDatabase()
 try {
   await fixture(db)
   await db.exec('alter table sleep add column sleep_type text, add column created_by_user_id uuid, add column updated_by_user_id uuid')
   const register=id=>db.query("insert into sleep(id,baby_id,starttime,endtime) values($1,$2,now()-interval '1 hour',now())",[uuid(id),baby])
   await register(71)
   await db.exec(fs.readFileSync('supabase/migrations/20261212100000_settling_attempts.sql','utf8'))
   await register(72)
   await db.exec(fs.readFileSync('experiments/onset/rollback-settling.sql','utf8'))
   await register(73)
   assert.equal((await db.query('select * from sleep')).rows.length,3)
   await asUser(db,owner)
   await assert.rejects(db.query('select * from settling_attempts'),/permission/)
 } finally { await db.close() }
})
