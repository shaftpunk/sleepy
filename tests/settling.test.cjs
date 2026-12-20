const {test}=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
const load=(name,mocks={},env={})=>{
 const exports={}
 const source=fs.readFileSync('src/settling/'+name+'.ts','utf8')
 const code=ts.transpileModule(source,{compilerOptions:{module:1,target:99}}).outputText
 new Function('exports','require',...Object.keys(env),code)(exports,n=>mocks[n],...Object.values(env))
 return exports
}
const domain=load('attempt')
const {summarize,transition,minutes}=domain
let i=0
function apply(a,op,at){
 const id=String(++i)
 return transition(a,{p_action:op,p_at:at.includes('T')?at:'2026-05-01T'+at+':00Z',
 p_id:op==='start'?id:a?.id,p_revision:id,p_expected:a?.revision})
}
test('interrupted and final attempts preserve the wake gap and actual onset',()=>{
 const a=apply(null,'start','12:15')
 const b=apply(a,'cancel','12:30')
 const c=apply(b,'start','12:45')
 const d=apply(c,'finish','12:52')
 assert.deepEqual(summarize([d,b]),{first:a.started_at,onset:d.ended_at,final:7,active:22,elapsed:37,interrupted:1})
 assert.equal(d.sleep_id,c.id)
 assert.equal(apply(d,'wake','13:01'),d)
 assert.equal(summarize([b]).final,null)
 assert.equal(minutes(a),null)
 assert.equal(minutes(apply(a,'finish','12:15')),0)
})
test('stale, overlapping and negative transitions cannot complete an attempt',()=>{
 const a=apply(null,'start','12:30')
 for(const op of ['finish','cancel','edit','wake'])assert.throws(()=>apply(null,op,'12:30'))
 assert.throws(()=>apply(a,'start','12:35'))
 assert.throws(()=>apply(a,'finish','12:25'))
 assert.throws(()=>apply(a,'cancel','12:25'))
 assert.throws(()=>apply(apply(a,'cancel','12:35'),'finish','12:36'))
 assert.throws(()=>apply(apply(a,'finish','12:35'),'wake','12:35'))
 assert.throws(()=>apply(apply(a,'cancel','12:45'),'start','12:40'))
 assert.equal(minutes(apply(apply(a,'edit','12:20'),'finish','12:35')),15)
})
test('midnight, Oslo clock changes and forgotten attempts use instants',()=>{
 for(const [start,end] of [
 ['2026-03-29T01:55:00+01:00','2026-03-29T03:05:00+02:00'],
 ['2026-10-25T02:55:00+02:00','2026-10-25T02:05:00+01:00'],
 ['2026-12-31T23:55:00+01:00','2027-01-01T00:05:00+01:00']]){
   assert.equal(minutes(apply(apply(null,'start',start),'finish',end)),10)
 }
 const forgotten=apply(null,'start','2026-03-01T01:00:00Z')
 assert.equal(summarize([forgotten]).onset,null)
 assert.equal(apply(forgotten,'cancel','2026-03-02T12:00:00Z').sleep_id,null)
})
const tick=()=>new Promise(setImmediate)
function device(){
 const localStorage={}
 Object.defineProperties(localStorage,{
   getItem:{value:k=>localStorage[k]},setItem:{value:(k,v)=>localStorage[k]=v},removeItem:{value:k=>delete localStorage[k]}
 })
 const window=Object.assign(new EventTarget(),{setInterval:()=>1,clearInterval(){}})
 class StorageEvent extends Event {}
 const env={localStorage,window,document:new EventTarget(),navigator:{onLine:false},StorageEvent}
 const storage=load('storage',{},env)
 const db={calls:[],remote:[],error:null,reads:null,
   from(){return {select(){return this},eq(){return this},order(){return this},limit:async()=>({data:db.remote,error:db.reads})}},
   rpc(name,args){db.calls.push([name,args]);return {abortSignal:async()=>({error:db.error})}},
   channel(){return {on(_,filter,cb){db.realtime=cb;return this},subscribe(){return this}}},
   removeChannel(){db.removed=true}}
 let render,cleanup,generation=1
 const hook=load('useSettling',{
   react:{useState:init=>[init(),()=>{}],useEffect:fn=>{cleanup=fn()}},
   '../lib/supabase':{supabase:db},'../auth/AuthProvider':{useAuth:()=>({user:{id:'owner'}})},
   '../auth/sessionLifecycle':{sessionGeneration:()=>generation},
   '../services/sleepPresentationEvents':{notifySleepPresentationChanged(){}},
   './storage':storage,'./attempt':domain,
   // Shared channel and coalesced activation, as wired in the app.
   '../services/realtimeHub':{subscribeRows(table,column,value,{change,resync}){
     assert.deepEqual([table,column,value],['settling_attempts','baby_id',value]);db.realtime=change;db.resync=resync;return ()=>{db.removed=true}}},
   '../lib/appLifecycle':{onAppActive(listener){const online=()=>listener({hiddenMs:0,reconnected:true});env.window.addEventListener('online',online);
     return ()=>env.window.removeEventListener('online',online)}}
 },env)
 hook.useSettlingDelivery()
 const stopDelivery=cleanup
 cleanup=null
 render=(baby='a')=>{cleanup?.();return hook.useSettling(baby)}
 return {render,storage,db,env,logout(){generation++;cleanup();stopDelivery();storage.clearOtherAccounts()},
   sync:async()=>{env.navigator.onLine=true;window.dispatchEvent(new Event('online'));await tick()}}
}
test('offline restart, switching babies, retry, end command and cleanup',async()=>{
 const d=device()
 d.render().submit('start',10000)
 assert.equal(d.render('b').latest,null)
 assert.equal(d.render().latest.status,'active')
 d.render().submit('cancel',20000)
 d.render().submit('start',30000)
 d.render().submit('finish',40000)
 d.render().submit('wake',50000)
 assert.equal(d.storage.hasPendingSettling(),true)
 d.db.error={code:'503'}
 await d.sync()
 assert.equal(d.db.calls.length,1)
 d.db.error=null
 await d.sync()
 assert.deepEqual(d.db.calls[0],d.db.calls[1])
 assert.deepEqual(d.db.calls.slice(1).map(([name,c])=>c.p_action??name),['start','cancel','start','finish','end_sleep'])
 assert.equal(d.db.calls.at(-1)[1].p_sleep_id,d.db.calls.at(-2)[1].p_id)
 assert.equal(d.storage.hasPendingSettling(),false)
 d.env.localStorage.setItem('sleepy:prediction:v1:owner:a:s:0','{}')
 d.env.localStorage.setItem('sleepy:prediction:v1:other:a:s:0','{}')
 d.storage.clearOtherAccounts('owner')
 assert.equal(d.storage.keys('sleepy:prediction:v1:').length,1)
 d.logout()
 assert.equal(d.storage.keys('sleepy:prediction:v1:').length,0)
 assert.equal(d.storage.keys().length,0)
 assert.equal(d.db.removed,true)
})
test('realtime refresh and account revocation clear obsolete state',async()=>{
 const d=device()
 d.render()
 await d.sync()
 d.db.remote=[apply(null,'start','12:15')]
 await d.db.realtime()
 assert.equal(d.render().latest.id,d.db.remote[0].id)
 d.db.error={code:'42501'}
 d.render().submit('cancel',Date.parse('2026-05-01T12:30:00Z'))
 await tick()
 assert.equal(d.render().latest,null)
 d.storage.clearOtherAccounts('new-user')
 assert.equal(d.storage.keys().length,0)
})
test('missing RPC and stale writes retain a visible conflict without creating a second sleep',async()=>{
 for(const code of ['PGRST202','P0001','23505']){
  const d=device()
  d.render().submit('start',1000)
  d.render().submit('finish',2000)
  d.db.error={code}
  await d.sync()
  assert.equal(d.render().conflict.length,2)
  assert.equal(d.db.calls.length,1)
  d.logout()
 }
})
