const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');

/* Prediction equivalence: the incrementally maintained sleep window must hand
   the prediction models exactly what a fresh 35-day download would, after any
   sequence of local writes, remote Realtime events, deletions, reconnects and
   time passing. Synthetic data only; deterministic seeds. */

const DAY=86400000,WINDOW=35*DAY;
function rng(seed){return ()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};}

function analyticsLoader(clock){
  const cache=new Map();
  class FakeDate extends Date{constructor(...a){a.length?super(...a):super(clock.now)}static now(){return clock.now}}
  function load(file){if(cache.has(file))return cache.get(file);const exports={};cache.set(file,exports);
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
      {exports,Date:FakeDate,Intl,Math,require:name=>load(path.join(path.dirname(file),name)+'.ts')});return exports;}
  return {normalize:load('src/analytics/normalize.ts'),next:load('src/analytics/nextSleep.ts'),forecast:load('src/analytics/dailySleepForecast.ts'),FakeDate};
}

function world(seed){
  const random=rng(seed),clock={now:Date.parse('2026-11-20T06:00:00Z')};
  const {normalize,next,forecast,FakeDate}=analyticsLoader(clock);
  const server=new Map(),requests=[];let timerId=0;const timers=new Map();let realtime=null;
  // The production query: baby, not deleted, starts before `to`, open or ends after `from`.
  const query=(baby,from,to)=>[...server.values()].filter(r=>r.baby_id===baby&&r.deleted_at==null&&Date.parse(r.starttime)<Date.parse(to)&&(r.endtime==null||Date.parse(r.endtime)>Date.parse(from)))
    .sort((a,b)=>Date.parse(a.starttime)-Date.parse(b.starttime)).map(r=>({...r}));
  const win=new EventTarget(),doc=new EventTarget();doc.visibilityState='visible';
  const ctx={Date:FakeDate,setTimeout:(fn,ms=0)=>{timers.set(++timerId,{fn,at:clock.now+ms});return timerId},clearTimeout:id=>timers.delete(id),
    setInterval:(fn,ms)=>{timers.set(++timerId,{fn,at:clock.now+ms,every:ms});return timerId},clearInterval:id=>timers.delete(id),
    queueMicrotask,window:win,document:doc,console:{error(){}},JSON,Math};
  const mocks={sleepService:{getSleepsOverlappingPeriod:(baby,from,to)=>{requests.push(1);return Promise.resolve(query(baby,from,to));}},
    sleepRealtime:{subscribeToSleepChanges:(baby,onChange,onResync)=>{realtime={onChange,onResync};return ()=>{realtime=null}}},
    sleepPresentationEvents:{SLEEP_PRESENTATION_CHANGED:'sleep-write'},sleepEstimateService:{publishSleepEstimateHistory(){}},
    sessionLifecycle:{sessionGeneration:()=>1,registerBeforeSignOut(){},onSessionInvalidated(){}}};
  const loaded={};const real={appLifecycle:'src/lib/appLifecycle.ts'};
  const load=file=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
    {...ctx,exports,require:name=>{const key=name.split('/').pop();return real[key]?(loaded[key]??=load(real[key])):mocks[key];}});return exports;};
  const cache=load('src/services/sleepHistoryCache.ts');
  let snapshot=null;const subscribe=()=>cache.subscribeSleepHistory('a',s=>{snapshot=s;});
  const flush=async()=>{for(let i=0;i<3;i++)await new Promise(r=>setImmediate(r));};
  async function advance(ms){const end=clock.now+ms;for(;;){const due=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;const [id,t]=due;clock.now=Math.max(clock.now,t.at);if(t.every)t.at+=t.every;else timers.delete(id);t.fn();await flush();}clock.now=end;await flush();}
  const iso=ms=>new Date(ms).toISOString();let n=0,unpatchable=0;
  const write=(change)=>{const e=new Event('sleep-write');e.sleepChange=change;win.dispatchEvent(e);};
  // Deliver a confirmed change the way the app would see it.
  function deliver(rowBefore,rowAfter){
    const how=random();
    if(how<0.35)write(rowAfter.deleted_at?{removedIds:[rowAfter.id]}:{rows:[{...rowAfter}]});          // own write result
    else if(how<0.8)realtime?.onChange(false,{eventType:rowBefore?'UPDATE':'INSERT',new:{...rowAfter}}); // another device
    else if(how<0.9){unpatchable++;write({});}                                                          // write without a usable result
    else{unpatchable++;realtime?.onChange(false,undefined);}                                            // event without payload
  }
  const ops={
    nap(){const end=clock.now-Math.floor(random()*6*3600000),start=end-(20+Math.floor(random()*100))*60000;
      const row={id:'s'+(++n),baby_id:'a',starttime:iso(start),endtime:iso(end),durationminutes:Math.round((end-start)/60000),rate:null,sleep_type:random()<0.3?'night':'nap',note:null,deleted_at:null,updated_at:iso(clock.now),updated_by_user_id:'u'};
      server.set(row.id,row);deliver(null,row);},
    start(){if([...server.values()].some(r=>r.baby_id==='a'&&!r.endtime&&!r.deleted_at))return;
      const row={id:'s'+(++n),baby_id:'a',starttime:iso(clock.now-Math.floor(random()*30)*60000),endtime:null,durationminutes:null,rate:null,sleep_type:'nap',note:null,deleted_at:null,updated_at:iso(clock.now),updated_by_user_id:'u'};
      server.set(row.id,row);deliver(null,row);},
    end(){const open=[...server.values()].find(r=>r.baby_id==='a'&&!r.endtime&&!r.deleted_at);if(!open)return;
      const before={...open};open.endtime=iso(clock.now);open.durationminutes=Math.round((clock.now-Date.parse(open.starttime))/60000);open.updated_at=iso(clock.now);deliver(before,open);},
    edit(){const rows=[...server.values()].filter(r=>r.baby_id==='a'&&!r.deleted_at&&r.endtime);if(!rows.length)return;
      const r=rows[Math.floor(random()*rows.length)],before={...r};const shift=Math.floor((random()-0.5)*40)*60000;
      r.starttime=iso(Math.min(Date.parse(r.starttime)+shift,Date.parse(r.endtime)-60000));r.durationminutes=Math.round((Date.parse(r.endtime)-Date.parse(r.starttime))/60000);r.updated_at=iso(clock.now);deliver(before,r);},
    remove(){const rows=[...server.values()].filter(r=>r.baby_id==='a'&&!r.deleted_at);if(!rows.length)return;
      const r=rows[Math.floor(random()*rows.length)],before={...r};
      if(random()<0.2){server.delete(r.id);realtime?.onChange(false,{eventType:'DELETE',old:{id:r.id}});}
      else{r.deleted_at=iso(clock.now);r.updated_at=iso(clock.now);deliver(before,r);}},
    otherBaby(){const row={id:'o'+(++n),baby_id:'b',starttime:iso(clock.now-3600000),endtime:iso(clock.now-1800000),durationminutes:30,rate:null,sleep_type:'nap',note:null,deleted_at:null};
      server.set(row.id,row);if(random()<0.5)write({rows:[row]});},
    reconnect(){unpatchable++;realtime?.onResync();},
  };
  // 40 days of history so rows keep ageing out of the window during the run.
  for(let d=40;d>0;d--)for(const [h,len] of [[2,40],[6,90],[10,60],[18,660]]){const start=clock.now-d*DAY+h*3600000;
    server.set('h'+(++n),{id:'h'+n,baby_id:'a',starttime:iso(start),endtime:iso(start+len*60000),durationminutes:len,rate:null,sleep_type:h===18?'night':'nap',note:null,deleted_at:null,updated_at:null,updated_by_user_id:null});}
  subscribe();
  const started=clock.now;
  return {ops,advance,unpatchable:()=>unpatchable,elapsed:()=>clock.now-started,flush,clock,random,requests,snapshot:()=>snapshot,
    fresh:()=>query('a',iso(clock.now-WINDOW),iso(clock.now)),
    predict(rows){const {sessions,active}=normalize.normalizeSleepRows(rows);const now=clock.now;
      const nextSleep=next.calculateNextSleep({sessions,active,now,ageDays:200});
      return JSON.stringify({nextSleep,forecast:forecast.calculateDailySleepForecast({sessions,active,now,nextSleep,ageDays:200}),sessions,active});}};
}

const key=rows=>JSON.stringify([...rows].map(r=>({...r})).sort((a,b)=>a.id<b.id?-1:1));

for(const seed of [1,7,42,1234,98765]){
  test(`cached window and predictions equal a fresh download after 150 random changes (seed ${seed})`,async t=>{
    const w=world(seed);await w.flush();
    const names=Object.keys(w.ops);
    for(let step=0;step<150;step++){
      const op=names[Math.floor(w.random()*names.length)];w.ops[op]();
      await w.advance(Math.floor(w.random()*3)*20*60000+1000); // settle debounces; sometimes let time pass
      const cached=w.snapshot();
      assert.equal(cached.status,'fresh');
      assert.equal(key(cached.rows),key(w.fresh()),`rows after step ${step} (${op})`);
      assert.equal(w.predict(cached.rows),w.predict(w.fresh()),`prediction inputs/outputs after step ${step} (${op})`);
    }
    // Downloads = the initial read + visible 15-min safety reads + changes that carry no usable row.
    const allowed=1+Math.ceil(w.elapsed()/(15*60000))+w.unpatchable();
    assert.ok(w.requests.length<=allowed,`${w.requests.length} downloads; allowed ${allowed}`);
    t.diagnostic(`${w.requests.length} window downloads for 150 changes over ${Math.round(w.elapsed()/3600000)} h (${w.unpatchable()} changes had no usable row)`);
  });
}
