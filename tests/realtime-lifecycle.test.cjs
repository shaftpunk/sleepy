const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');

function compile(file,context){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{...context,exports});return exports;}

function lifecycle(){
  let clock=1_000_000;const timers=[];
  const win=new EventTarget(),doc=new EventTarget();doc.visibilityState='visible';
  const api=compile('src/lib/appLifecycle.ts',{window:win,document:doc,Date:{now:()=>clock},
    setTimeout:fn=>{timers.push(fn);return timers.length},clearTimeout(){},setInterval:()=>0,clearInterval(){}});
  const run=()=>{while(timers.length)timers.shift()();};
  const fire=(target,name)=>{target.dispatchEvent(new Event(name));};
  return {api,win,doc,run,fire,advance:ms=>{clock+=ms},
    hide(){doc.visibilityState='hidden';fire(doc,'visibilitychange');fire(doc,'pause');},
    show(){doc.visibilityState='visible';fire(doc,'resume');fire(doc,'visibilitychange');fire(win,'focus');}};
}

test('one activation per return to the app, carrying how long it was hidden',()=>{
  const l=lifecycle(),seen=[];l.api.onAppActive(a=>seen.push(a));
  l.hide();l.advance(10*60000);l.show();l.run();
  assert.equal(seen.length,1,'resume + visibilitychange + focus = one activation');
  assert.equal(seen[0].hiddenMs,10*60000);assert.equal(seen[0].reconnected,false);
  l.fire(l.win,'focus');l.run();assert.equal(seen.length,1,'a focus right after is part of the same burst');
  l.advance(3000);l.fire(l.win,'focus');l.run();assert.equal(seen.length,2,'a later focus is a new activation');assert.equal(seen[1].hiddenMs,0);
});

test('reconnect always gets through; hidden pages emit nothing',()=>{
  const l=lifecycle(),seen=[];const off=l.api.onAppActive(a=>seen.push(a));
  l.fire(l.win,'focus');l.run();
  l.fire(l.win,'offline');l.fire(l.win,'online');l.run();
  assert.equal(seen.length,2);assert.equal(seen[1].reconnected,true,'even inside the burst window');
  l.hide();l.fire(l.win,'online');l.fire(l.win,'focus');l.run();assert.equal(seen.length,2,'nothing while hidden');
  off();l.show();l.run();assert.equal(seen.length,2,'unsubscribed listeners are not called');
});

function hub(){
  const channels=[],removed=[];let generation=1,clock=0;
  const supabase={channel(topic){const ch={topic,handlers:[],on(kind,filter,cb){this.filter=filter;this.handlers.push(cb);return this},subscribe(cb){this.status=cb;return this}};channels.push(ch);return ch},
    removeChannel:async ch=>{removed.push(ch.topic)}};
  const api=compile('src/services/realtimeHub.ts',{Date:{now:()=>clock},require:name=>name.endsWith('supabase')?{supabase}:{sessionGeneration:()=>generation}});
  return {api,channels,removed,advance:ms=>{clock+=ms},signOut(){generation++}};
}

test('listeners for the same rows share one channel; the last one leaving closes it',()=>{
  const h=hub(),a=[],b=[];
  const offA=h.api.subscribeRows('sleep','baby_id','x',{change:c=>a.push(c)});
  const offB=h.api.subscribeRows('sleep','baby_id','x',{change:c=>b.push(c)});
  const offOther=h.api.subscribeRows('sleep','baby_id','y',{change(){}});
  assert.equal(h.channels.length,2);assert.equal(h.api.realtimeChannelCount(),2);
  assert.equal(h.channels[0].filter.filter,'baby_id=eq.x','server-side filter is kept; RLS still authorizes each event');
  h.channels[0].handlers[0]({eventType:'INSERT',new:{id:'1'}});assert.equal(a.length,1);assert.equal(b.length,1);
  offA();offA();assert.equal(h.removed.length,0,'still in use');
  offB();assert.deepEqual(h.removed,[h.channels[0].topic]);offOther();assert.equal(h.api.realtimeChannelCount(),0);
});

test('a channel that recovers after a loss asks listeners to resync; a fast first join does not',()=>{
  const h=hub();let resyncs=0;h.api.subscribeRows('sleep','baby_id','x',{change(){},resync:()=>resyncs++});
  const ch=h.channels[0];ch.status('SUBSCRIBED');assert.equal(resyncs,0);
  ch.status('CHANNEL_ERROR');ch.status('SUBSCRIBED');assert.equal(resyncs,1);
  ch.status('TIMED_OUT');ch.status('SUBSCRIBED');assert.equal(resyncs,2);
  const late=hub();let lateResyncs=0;late.api.subscribeRows('feed','baby_id','x',{change(){},resync:()=>lateResyncs++});
  late.advance(5000);late.channels[0].status('SUBSCRIBED');assert.equal(lateResyncs,1,'a slow first join may have missed events');
});

test('a new session never reuses the previous session\'s channel',()=>{
  const h=hub();const off=h.api.subscribeRows('sleep','baby_id','x',{change(){}});h.signOut();
  h.api.subscribeRows('sleep','baby_id','x',{change(){}});assert.equal(h.channels.length,2);off();
});
