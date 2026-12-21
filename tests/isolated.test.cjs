const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const {householdDatabase,asUser,uuid} = require('./helpers/household-database.cjs')
test('test builds fail closed and exclude production variables',async()=>{
  const {isolated,testBackend,testConfig}=await import('../scripts/test-backend.mts')
  const env={SLEEPY_TEST_REF:'a'.repeat(20),SLEEPY_TEST_PUBLISHABLE_KEY:'sb_publishable_'+'x'.repeat(20)}
  assert.ok(isolated('production',{VERCEL_ENV:'preview'}))
  assert.ok(isolated('native',{GITHUB_ACTIONS:'true',GITHUB_REF:'refs/heads/feat/restore-premium-analysis'}))
  assert.ok(!isolated('native',{GITHUB_ACTIONS:'true',GITHUB_REF:'refs/heads/rc/4dc3e3d'}))
  const release={GITHUB_ACTIONS:'true',GITHUB_REF:'refs/heads/rc/build-58',GITHUB_EVENT_NAME:'workflow_dispatch',
    GITHUB_WORKFLOW_REF:'shaftpunk/sleepy/.github/workflows/ios-release.yml@refs/heads/rc/build-58'}
  assert.equal(isolated('native',release),false)
  for(const override of [{GITHUB_REF:'refs/heads/rc/build-59'},{GITHUB_EVENT_NAME:'push'},
    {GITHUB_WORKFLOW_REF:''},{SLEEPY_TARGET:'test'},{VERCEL_ENV:'preview'},env])
    assert.ok(isolated('native',{...release,...override}))
  for(const ref of ['refs/heads/rc/x','refs/heads/rc/4dc3e3d/extra','refs/heads/rcx/4dc3e3d','refs/tags/rc/4dc3e3d'])
    assert.ok(isolated('native',{GITHUB_ACTIONS:'true',GITHUB_REF:ref}))
  assert.ok(isolated('isolated',{}))
  assert.ok(!isolated('production',{VERCEL_ENV:'production'}))
  const yes=async()=>Response.json("sleepy-isolated-v2")
  for(const bad of [{},{...env,VERCEL_ENV:'production'},{...env,SLEEPY_TEST_REF:'invalid.url'},{...env,SLEEPY_TEST_PUBLISHABLE_KEY:'sb_secret_invalid'}])
    await assert.rejects(testBackend(bad,yes))
  await assert.rejects(testBackend(env,async()=>Response.json(false)))
  const cfg=testConfig(await testBackend(env,yes))
  assert.equal(cfg.envDir,false)
  assert.equal(Object.keys(cfg.define).length,2)
  assert.ok(!'VITE_PREDICTION_SHADOW'.startsWith(cfg.envPrefix))
})
test('synthetic test-only fixture exercises household roles and refuses reuse',{skip:!process.env.SLEEPY_TEST_PGLITE},async()=>{
  const db=await householdDatabase()
  try{
    await db.exec('alter table sleep add column sleep_type text, add column durationminutes integer, add column created_by_user_id uuid, add column updated_by_user_id uuid, add column updated_at timestamptz default now()')
    for(const f of fs.readdirSync('supabase/migrations').sort().filter(f=>/sound_events|diaper_changes|prediction_observations|settling_attempts|prediction_multi_household|sleep_breaks|revenuecat_verified/.test(f)))
      await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'))
    for(const [i,user] of ['a','b','care','view'].entries())
      await db.query('insert into auth.users(id,email) values($1,$2)',[uuid(i+1),'sleepy-'+user+'@example.com'])
    await db.exec("create function public.fake_webhook() returns trigger language plpgsql as $$ begin raise exception 'no outbound requests'; end $$; create trigger sleep_notify_event after insert on sleep for each row execute function public.fake_webhook()")
    const sql=fs.readFileSync('scripts/isolated-fixture.sql','utf8')
    await db.exec(sql)
    await assert.rejects(db.exec(sql),/Expected empty/)
    await db.exec('rollback')
    const marker=async()=> (await db.query('select sleepy_test_marker() m')).rows[0].m
    await asUser(db,null,'anon')
    assert.equal(await marker(),'sleepy-isolated-v2')
    await db.exec('reset role; alter table sleep enable trigger sleep_notify_event')
    await asUser(db,null,'anon')
    assert.equal(await marker(),null)
    await db.exec('reset role; alter table sleep disable trigger sleep_notify_event')
    for(const id of [1,2,3,4]){
      await asUser(db,uuid(id))
      const count=async table=>(await db.query('select * from '+table)).rows.length
      assert.equal(await count('sleep'),id===2?1:66)
      assert.equal(await count('babies'),id===2?1:2)
      for(const t of ['short_wakes','settling_attempts','sleep_sound_events','diaper_changes'])
        assert.equal(await count(t),id===2?0:1)
    }
  }finally{await db.close()}
})
