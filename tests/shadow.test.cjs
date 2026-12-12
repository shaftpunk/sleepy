const {test}=require('node:test'), assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
process.env.TZ='Europe/Oslo'
const cache={},storage={},listeners={},sent=[]
let baby='test', online=false, fail=false
let enrollmentBaby, enrolled=true
const localStorage={getItem:k=>storage[k],setItem:(k,v)=>storage[k]=v,removeItem:k=>delete storage[k]}
const db={auth:{onAuthStateChange:fn=>{listeners.auth=fn},getSession:async()=>({data:{session:{user:{id:'parent'}}}})},
 from(table){
  let filter=[]
  const chain={select:()=>chain,eq:(column,value)=>{if(column==='baby_id') enrollmentBaby=value;return chain},then:resolve=>resolve({data:enrolled?[{household_id:enrollmentBaby==='second'?'second-pilot':'pilot'}]:[]}),in:(_,ids)=>{filter=ids;return chain},order:()=>chain,limit:()=>chain,lt:()=>chain,lte:()=>chain,gt:()=>chain,not:()=>chain,
   maybeSingle:async()=>({data:['pilot','second-pilot'].filter(h=>filter.includes(h)).map(h=>({household_id:h}))[0]??null}),abortSignal:async()=>({data:[]}),
   insert:row=>({abortSignal:async()=>{assert.equal(table,'prediction_observations');sent.push(row);return {error:fail?{code:fail===true?'503':fail}:null}}})}
  return chain
 }}
const mock={'../lib/supabase':{supabase:db},'../stores/appStore':{useAppStore:{getState:()=>({currentBabyId:baby})}},
 '../auth/sessionLifecycle':{isSessionGenerationCurrent:n=>n===1,registerBeforeSignOut:fn=>{listeners.logout=fn}}}
function load(file){
 if(cache[file])return cache[file]
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:1,target:99}}).outputText
 const exports=cache[file]={}
 const listen=(k,f)=>listeners[k]=f
 new Function('exports','require','localStorage','window','document','navigator',code)(exports,
 n=>mock[n]??load(path.join(path.dirname(file),n)+'.ts'),new Proxy(localStorage,{ownKeys:()=>Object.keys(storage),getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})}),
 {addEventListener:listen,setTimeout:f=>listeners.retry=f},{addEventListener:listen},{get onLine(){return online}})
 return exports
}
const model=load('src/shadow/model.ts'),obs=load('src/shadow/observe.ts')
const predict=load('src/analytics/nextSleep.ts').calculateNextSleep
const M=60000,birth='2026-06-01',sessions=[]
for(let d=0;d<35;d++)for(let j=0;j<6;j++){
 const startMs=+new Date(2026,9,1+d,j*4,5+d%4),durationMin=30+(d*7+j)%40
 sessions.push({id:String(startMs),startMs,endMs:startMs+durationMin*M,durationMin,sleepTypeRaw:'sleep',note:null,rate:null})
}
const last=sessions.at(-1),t=last.endMs,captured=t+123456
const args={sessions,active:null,now:Math.ceil(captured/M)*M,wakeWindow:{birthDate:birth}}
const snap={sessions,captured,birth,next:predict(args),generation:1,baby,id:last.id,start:new Date(last.startMs).toISOString(),end:new Date(t).toISOString(),checkpoint:0}
const frozen=new Function('birth',ts.transpileModule(fs.readFileSync('tests/helpers/frozen-onset.cts','utf8'),{compilerOptions:{target:99}}).outputText)(birth)
test('frozen F, interval math, actual production and Oslo DST',()=>{
 assert.equal(new Date(2026,9,24).getTimezoneOffset(),-120)
 assert.equal(new Date(2026,9,26).getTimezoneOffset(),-60)
 assert.ok(snap.next.likelyStart)
 const train=sessions.slice(0,-1).map((s,i)=>({w:(sessions[i+1].startMs-s.endMs)/M,f:frozen.feature(sessions.slice(0,i+1))}))
 const f=frozen.feature(sessions)
 const fit=model.fit(sessions,birth,t,captured,snap.next.likelyStart)
 assert.equal(fit.regression,t+frozen.ridge(train,f)*M)
 assert.ok(fit.ess>0)
 const past=Array.from({length:60},(_,i)=>({...f,error:i-32,w:i*3}))
 for(const elapsed of [0,30,60,90,120]){
   const values=past.filter(x=>x.w>elapsed).map(x=>x.error)
   assert.deepEqual(model.bands(past,f,elapsed,90).bounds,values.length<25?null:[.5,.8].flatMap(c=>frozen.interval(values,c,90,elapsed)))
 }
 const row=obs.freeze(snap,'pilot',past)
 assert.equal(Date.parse(row.production_at),snap.next.likelyStart)
 assert.equal(Date.parse(row.captured_at),captured)
 assert.equal(row.timezone,'Europe/Oslo')
 assert.deepEqual(predict(args),snap.next)
 const later=obs.freeze({...snap,checkpoint:30,captured:t+30*M,next:{...snap.next,likelyStart:snap.next.likelyStart+5*M}},'pilot',past,snap.next.likelyStart)
 assert.equal(later.interval_anchor,row.production_at)
 assert.notEqual(later.production_at,row.production_at)
 const times=[]
 for(let i=0;i<40;i++){const a=performance.now();obs.freeze(snap,'pilot',past);times.push(performance.now()-a)}
 times.sort((a,b)=>a-b)
 console.log(sessions.length,'records median/p95 ms',times[20],times[37],'serialized bytes',JSON.stringify(row).length)
})
test('declines, sparse evidence and calculation errors keep production immutable',()=>{
 const row=obs.freeze({...snap,sessions:[last],next:{status:'insufficient_data'}},'pilot',[])
 assert.equal(row.production_at,null)
 assert.equal(row.regression_at,null)
 const broken=obs.freeze({...snap,sessions:[]},'pilot',[])
 assert.equal(broken.availability,'experimental_failure')
 assert.equal(Date.parse(broken.production_at),snap.next.likelyStart)
})
test('offline, account invalidation, baby change, concurrent capture, retry and receipt',async()=>{
 assert.equal(obs.valid({...snap,generation:0}),false)
 baby='other';await obs.observe(snap);assert.equal(Object.keys(storage).length,0)
 baby='test';await Promise.all([obs.observe(snap),obs.observe(snap)])
 assert.equal(sent.length,0);assert.equal(Object.keys(storage).length,1)
 online=true;fail=true;listeners.online();await new Promise(setImmediate)
 assert.equal(sent.length,1)
 fail=false;listeners.retry();await new Promise(setImmediate)
 assert.deepEqual(sent[0],sent[1])
 await obs.observe({...snap,captured:t+20*M})
 assert.equal(sent.length,2)
})
test('wake delay, checkpoints and mismatched anchors',()=>{
 for(const checkpoint of [30,60,90,120]){
   const captured=t+checkpoint*M+59000
   assert.ok(obs.valid({...snap,checkpoint,captured}))
   assert.equal(obs.valid({...snap,checkpoint,captured:captured+1000}),false)
   assert.equal(obs.valid({...snap,checkpoint,captured:captured-M}),false)
   assert.ok(obs.valid({...snap,captured:captured+1000}))
 }
 assert.equal(obs.valid({...snap,captured:t-1}),false)
 assert.equal(obs.valid({...snap,next:{status:'sleeping'}}),false)
 assert.equal(obs.valid({...snap,start:snap.end}),false)
})
test('disabled gate precedes import, no hidden or stale checkpoint replay',()=>{
 const home=fs.readFileSync('src/pages/Home.tsx','utf8')
 const body=home.slice(home.indexOf('const shadowMinute'),home.indexOf('const windowEstimate'))
 assert.match(body,/VITE_PREDICTION_SHADOW !== "true"[\s\S]*return;[\s\S]*import\("\.\.\/shadow\/observe"\)/)
 assert.match(body,/visibilityState !== "visible"/)
 assert.match(body,/!isSleepHistoryCurrent\(\)/)
 assert.match(body,/includes\(elapsed\)/)
})

test('expiration, account switching and sign-out clear pending observations',async()=>{
 online=false
 listeners.auth('SIGNED_OUT',null)
 listeners.auth('SIGNED_IN',{user:{id:'parent'}})
 await obs.observe(snap)
 const key=Object.keys(storage)[0]
 assert.ok(key.startsWith('sleepy:prediction:v1:parent:test:'))
 assert.equal(JSON.parse(storage[key]).row.household_id,'pilot')
 storage[key]=JSON.stringify({...JSON.parse(storage[key]),expires:1})
 listeners.online()
 assert.equal(Object.keys(storage).length,0)
 await obs.observe(snap)
 listeners.auth('SIGNED_IN',{user:{id:'other'}})
 assert.equal(Object.keys(storage).length,0)
 await obs.observe(snap)
 await listeners.logout()
 assert.equal(Object.keys(storage).length,0)
})

test('multiple visible enrollments resolve by baby; unenrolled babies do not collect',async()=>{
 await listeners.logout();online=true;sent.length=0
 for(const current of ['test','second']){baby=current;await obs.observe({...snap,baby:current})}
 assert.deepEqual(sent.map(r=>r.household_id),['pilot','second-pilot'])
 assert.equal(enrollmentBaby,'second')
 baby='unenrolled';enrolled=false;await obs.observe({...snap,baby})
 assert.equal(sent.length,2)
 enrolled=true;baby='test';await listeners.logout()
})

test('server revocation drops the pending payload and invalidates authorization',async()=>{
 await listeners.logout()
 online=false;baby='test';enrolled=true
 await obs.observe(snap)
 const row=JSON.parse(Object.values(storage)[0]).row
 assert.equal(row.production_version,'187073b77024')
 assert.equal(row.experimental_version,'conditional-f-v1')
 assert.ok(row.availability)
 online=true;fail='42501';listeners.online();await new Promise(setImmediate)
 assert.equal(Object.keys(storage).length,0)
 fail=false;enrolled=false
 await obs.observe(snap)
 assert.equal(Object.keys(storage).length,0)
})
