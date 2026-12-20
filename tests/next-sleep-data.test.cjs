const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');

/* useAnalyticsData on top of the real shared sleep-history cache and the real
   app-lifecycle module, with virtual time. Services and Realtime are fakes. */
function harness(){
  const requests=[],realtime=new Map(),published=[];
  let clock=Date.parse('2026-11-16T12:00:00Z'),nextTimer=0;const timers=new Map();
  class FakeDate extends Date{constructor(...a){a.length?super(...a):super(clock)}static now(){return clock}}
  const setTimeout=(fn,ms=0)=>{timers.set(++nextTimer,{fn,at:clock+ms});return nextTimer},clearTimeout=id=>timers.delete(id);
  const setInterval=(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,at:clock+ms,every:ms});return id},clearInterval=clearTimeout;
  const changed=(a,b)=>!a||a.length!==b.length||a.some((x,i)=>x!==b[i]);
  let slots=null,cursor=0;const pending=[];
  const react={
    useState(initial){const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};const slot=slots[i];return [slot.value,value=>{slot.value=typeof value==='function'?value(slot.value):value}];},
    useRef(initial){const i=cursor++;return (slots[i]??={current:initial});},
    useMemo(fn,deps){const i=cursor++;if(!slots[i]||changed(slots[i].deps,deps))slots[i]={deps,value:fn()};return slots[i].value;},
    useCallback(fn,deps){return react.useMemo(()=>fn,deps)},
    useEffect(fn,deps){const i=cursor++,own=slots;if(!own[i]||changed(own[i].deps,deps)){const old=own[i];own[i]={deps};pending.push(()=>{old?.cleanup?.();own[i].cleanup=fn()});}},
  };
  const win=new EventTarget(),doc=new EventTarget();doc.visibilityState='visible';
  const globals={Date:FakeDate,setTimeout,clearTimeout,setInterval,clearInterval,queueMicrotask,console:{error(){}},window:win,document:doc,JSON,Map,Set,Promise,Math,Number,Boolean,String,Object,Array,Error};
  const normalize={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/analytics/normalize.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{...normalize,Date:FakeDate});
  const mocks={react,
    sleepService:{getSleepsOverlappingPeriod:babyId=>new Promise((resolve,reject)=>requests.push({babyId,resolve,reject}))},
    feedService:{getFeedsFromDate:async()=>[]},
    sleepRealtime:{subscribeToSleepChanges:(baby,onChange,onResync)=>{realtime.set(baby,{onChange,onResync});return ()=>realtime.delete(baby)}},
    feedRealtime:{subscribeToFeedChanges:()=>()=>{}},
    analytics:normalize.exports,
    sleepPresentationEvents:{SLEEP_PRESENTATION_CHANGED:'sleep-write'},
    sleepEstimateService:{publishSleepEstimateHistory:(...args)=>published.push(args)},
    sessionLifecycle:{sessionGeneration:()=>1,isSessionGenerationCurrent:()=>true,registerBeforeSignOut:()=>()=>{},onSessionInvalidated:()=>()=>{}},
  };
  const real={sleepHistoryCache:'src/services/sleepHistoryCache.ts',appLifecycle:'src/lib/appLifecycle.ts'},loaded={};
  function load(file){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
    {...globals,exports,require:name=>{const key=name.split('/').pop();if(real[key])return loaded[key]??=load(real[key]);if(!mocks[key])throw Error('unmocked '+name);return mocks[key];}});return exports;}
  const hook=load('src/hooks/useAnalyticsData.ts');
  const flush=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));};
  async function tick(ms){const end=clock+ms;for(;;){const due=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;const [id,t]=due;clock=Math.max(clock,t.at);if(t.every)t.at+=t.every;else timers.delete(id);t.fn();await flush();}clock=end;await flush();}
  function instance(){const own=[];return {render(baby,options){slots=own;cursor=0;const result=hook.useAnalyticsData(baby,undefined,options);while(pending.length)pending.shift()();return result},unmount(){own.forEach(s=>s?.cleanup?.())}};}
  const main=instance();
  return {requests,realtime,published,instance,render:main.render,unmount:main.unmount,flush,tick,cache:()=>loaded.sleepHistoryCache,
    event(name,change){const event=new Event(name);event.sleepChange=change;win.dispatchEvent(event)},
    async hide(ms){doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));await tick(ms);doc.visibilityState='visible';doc.dispatchEvent(new Event('resume'));doc.dispatchEvent(new Event('visibilitychange'));win.dispatchEvent(new Event('focus'));await tick(0);},
    async offline(){win.dispatchEvent(new Event('offline'));await flush();},
    async online(){win.dispatchEvent(new Event('online'));await tick(0);}};
}
const ids=sessions=>JSON.parse(JSON.stringify(sessions.map(s=>s.id)));
function row(baby,id='sleep',start='2026-11-15T07:00:00Z',end='2026-11-15T08:00:00Z'){return {baby_id:baby,id,starttime:start,endtime:end,durationminutes:60,rate:null,sleep_type:'sleep'};}

test('baby switch immediately hides old history and ignores late old-baby responses',async()=>{
  const h=harness();h.render('a');h.requests[0].resolve([row('a')]);await h.flush();assert.equal(h.render('a').sessions.length,1);
  assert.equal(h.render('b').sessions.length,0,'another baby never sees the previous baby\'s rows');
  h.requests[1].resolve([row('b','b'),row('a','foreign')]);await h.flush();assert.deepEqual(ids(h.render('b').sessions),['b'],'rows of another baby are dropped');
  const reload=h.render('b').reload();assert.equal(h.requests.length,3);
  h.render('a');await h.flush();assert.equal(h.requests.length,3,'returning to a recently viewed baby reuses its cached window');
  assert.equal(h.render('a').sessions[0].id,'sleep');
  h.requests[2].resolve([row('b','late-b')]);await reload;await h.flush();assert.equal(h.render('a').sessions[0].id,'sleep','a late response for b never reaches a');
  h.unmount();
});

test('writes during a read are queued, confirmed rows patch without a request, snapshots do not reload, and resume refreshes only after a long hide',async()=>{
  const h=harness();h.render('a');
  h.event('sleep-write');await h.tick(300);assert.equal(h.requests.length,1,'a change during a read waits instead of racing it');
  h.requests[0].resolve([row('a','old')]);await h.flush();assert.equal(h.requests.length,2,'and is followed by one re-read');
  h.requests[1].resolve([row('a','edited')]);await h.flush();assert.deepEqual(ids(h.render('a').sessions),['edited'],'the newest read wins');
  h.event('sleep-write',{rows:[row('a','manual','2026-11-16T09:00:00Z','2026-11-16T10:00:00Z')]});await h.tick(1000);
  assert.equal(h.requests.length,2,'a confirmed write result is applied without downloading the window');
  assert.deepEqual(ids(h.render('a').sessions),['edited','manual']);
  h.event('sleep-write',{removedIds:['manual']});await h.tick(1000);assert.equal(h.requests.length,2);assert.deepEqual(ids(h.render('a').sessions),['edited']);
  h.event('sleep-write',{rows:[row('b','other-baby')]});await h.tick(1000);assert.equal(h.requests.length,2,'another baby\'s write changes nothing here');
  h.event('sleep-write',{snapshot:{babyId:'a'}});await h.tick(1000);assert.equal(h.requests.length,2,'read snapshots do not reload');
  await h.hide(30000);assert.equal(h.requests.length,2,'a short background trip is covered by Realtime');
  await h.hide(6*60000);assert.equal(h.requests.length,3,'a long background trip re-reads once, however many lifecycle events fire');
  h.requests[2].resolve([]);await h.flush();assert.equal(h.render('a').sessions.length,0);h.unmount();
});

test('failed refresh preserves last known display inputs, disables scheduling, and reconciles on reconnect',async()=>{
  const h=harness();h.render('a');h.requests[0].resolve([row('a')]);await h.flush();
  h.event('sleep-write');await h.tick(300);assert.equal(h.requests.length,2,'an unconfirmed write re-reads once');
  await h.offline();h.requests[1].reject(Error('offline'));await h.flush();
  const offline=h.render('a');assert.equal(offline.sessions.length,1);assert.equal(offline.sleepHistoryFreshness,'unavailable');assert.equal(offline.isSleepHistoryCurrent(),false);
  await h.online();assert.equal(h.requests.length,3);h.requests[2].resolve([row('a','fresh')]);await h.flush();
  const online=h.render('a');assert.equal(online.sleepHistoryFreshness,'fresh');assert.equal(online.isSleepHistoryCurrent(),true);h.unmount();
});

test('Realtime payloads patch the shared window; deletes and soft deletes remove rows; a recovered channel re-reads',async()=>{
  const h=harness();h.render('a');h.requests[0].resolve([row('a','one')]);await h.flush();
  const live=h.realtime.get('a');
  live.onChange(false,{eventType:'INSERT',new:row('a','two','2026-11-16T09:00:00Z','2026-11-16T10:00:00Z')});await h.tick(1000);
  assert.equal(h.requests.length,1);assert.deepEqual(ids(h.render('a').sessions),['one','two']);
  live.onChange(false,{eventType:'UPDATE',new:{id:'two',baby_id:'a',starttime:'2026-11-16T09:00:00Z',endtime:'2026-11-16T10:30:00Z',deleted_at:null}});await h.tick(1000);
  assert.equal(h.render('a').sessions.find(s=>s.id==='two').endMs,Date.parse('2026-11-16T10:30:00Z'),'a partial UPDATE keeps unchanged columns');
  live.onChange(false,{eventType:'UPDATE',new:{...row('a','one'),deleted_at:'2026-11-16T11:00:00Z'}});await h.tick(1000);
  assert.deepEqual(ids(h.render('a').sessions),['two'],'soft delete removes');
  live.onChange(false,{eventType:'DELETE',old:{id:'two'}});await h.tick(1000);assert.equal(h.render('a').sessions.length,0,'delete removes');
  assert.equal(h.requests.length,1,'no downloads for any of these');
  live.onChange(false,undefined);await h.tick(1000);assert.equal(h.requests.length,2,'an event without a payload re-reads');
  h.requests[1].resolve([row('a','x')]);await h.flush();
  live.onResync();await h.flush();assert.equal(h.requests.length,3,'a recovered channel re-reads');h.requests[2].resolve([row('a','x')]);await h.flush();
  h.unmount();
});

test('one download serves every screen; no polling while hidden; the window ages out locally',async()=>{
  const h=harness();const other=h.instance();
  h.render('a');other.render('a');assert.equal(h.requests.length,1,'two consumers share one read');
  h.requests[0].resolve([row('a','old','2026-10-12T07:00:00Z','2026-10-12T13:00:00Z'),row('a','new')]);await h.flush();
  assert.equal(other.render('a').sessions.length,2);
  for(let i=0;i<4;i++){await h.tick(15*60000);h.requests.at(-1).resolve([row('a','old','2026-10-12T07:00:00Z','2026-10-12T13:00:00Z'),row('a','new')]);await h.flush();}
  assert.equal(h.requests.length,5,'visible for 1 h: one safety re-read per 15 min (was one full read per minute per screen)');
  const before=h.requests.length;await h.hide(3*60*60000);
  assert.equal(h.requests.length,before+1,'hidden for 3 h: no requests until the single re-read on return');
  h.requests.at(-1).resolve([row('a','new')]);await h.flush();
  assert.deepEqual(ids(h.render('a').sessions),['new']);
  h.unmount();other.unmount();
});

test('rows leave the 35-day window locally, without a request, exactly when a fresh read would drop them',async()=>{
  const h=harness();h.render('a');
  // Ends 35 days + 1 h before the start of the test clock moves past it.
  h.requests[0].resolve([row('a','old','2026-10-12T07:00:00Z','2026-10-12T12:30:00Z'),row('a','new')]);await h.flush();
  assert.deepEqual(ids(h.render('a').sessions),['old','new']);
  await h.tick(29*60000);assert.deepEqual(ids(h.render('a').sessions),['old','new'],'still overlaps the window');
  const before=h.published.length;
  await h.tick(2*60000);assert.deepEqual(ids(h.render('a').sessions),['new'],'aged out on the minute');
  assert.equal(h.requests.length,2,'only the scheduled safety read, which is still pending');
  assert.ok(h.published.length>before,'the estimate history is republished after the trim');
  h.unmount();
});

test('revoked access drops rows already on screen; a response started before the revocation never brings them back',async()=>{
  const h=harness();h.render('a');h.requests[0].resolve([row('a')]);await h.flush();assert.equal(h.render('a').sessions.length,1);
  const reload=h.render('a').reload();
  h.cache().revokeSleepHistory('a');await h.flush();
  assert.equal(h.render('a').sessions.length,0,'nothing already loaded stays on screen');
  h.requests.at(-1).resolve([row('a','late')]);await reload;await h.flush();
  assert.equal(h.render('a').sessions.length,0);
  assert.equal(h.cache().getSleepHistorySnapshot('a'),null,'the cached window is gone');
  h.unmount();
});
