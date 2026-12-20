const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');
function load(file, imports, globals = {}) {
  const exports = {};
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new vm.Script(output).runInNewContext({ exports, require: name => imports[name], console: { info() {} }, AbortController, setTimeout, clearTimeout, ...globals });
  return exports;
}
function fixture({ native = true, failRead = false, failBridge = false, gate, estimate, estimateGate, classification = 'UNCERTAIN', storage = new Map() } = {}) {
  const calls = [], contexts = [], records = new Map(), document = { hidden: false }; let generation = 0, logout;
  const enabledCalls = [];
  const tokenCalls = [], tokenDiagnostics = []; let tokenListener;
  let user = "owner", result = "registered", rpcError, snapshot = [];
  const bridge = { setEnabled: async ({ enabled }) => { enabledCalls.push(enabled); if (!enabled) calls.push(['clear']); },
    setContext: async data => contexts.push(data),
    addListener: async (event, listener) => { if (event === 'activityTokenChanged') { tokenCalls.push('subscribe'); tokenListener = listener; } },
    getActivityTokenDiagnostics: async () => ({ activityId: "card", tokenPresent: true, tokenBytes: 32 }),
    getActivityTokens: async () => { tokenCalls.push('snapshot'); return { tokens: snapshot }; },
    endActivity: async options => tokenCalls.push(['dismiss', options]),
    logActivityTokenDiagnostic: async fields => tokenDiagnostics.push(fields),
    endSleep: async data => calls.push(['end', data]),
    reconcileBaby: async data => calls.push(['baby', data]),
    reconcile: async data => { if (failBridge) throw Error('optional failure'); calls.push(['reconcile', data]); },
    endAll: async () => { calls.push(['clear']); if (failBridge) throw Error('optional failure'); },
    updatePresentation: async data => calls.push(['presentation', data]) };
  let historyChanged;
  let currentEstimate = { classification, estimatedWakeTime: estimate ?? null };
  const preference = load('src/services/liveActivityPreference.ts', {}, { localStorage: {
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
  } });
  const service = load('src/services/liveActivityService.ts', {
    './liveActivityPreference': preference,
    './nativePushService': { nativePushInstallationPresence: () => ({ installationPresent: true, proofPresent: true }), nativePushInstallationProof: () => ({ p_installation_id: 'phone', p_installation_key: 'proof' }) },
    '../lib/supabase': { supabase: {
      auth: { getSession: async () => ({ data: { session: { user: { id: user }, access_token: "session-token" } } }) },
      rpc: (name, args) => ({ setHeader() { return this; }, abortSignal: async () => { tokenCalls.push([name, args]); return { data: result, error: rpcError }; } }),
    } },
    '@capacitor/core': { Capacitor: { isNativePlatform: () => native, getPlatform: () => 'ios', isPluginAvailable: () => true }, registerPlugin: () => bridge },
    './sleepService': { getActiveSleep: async id => { if (gate) await gate; if (failRead) throw Error('offline'); return records.get(id) ?? null; } },
    './sleepEstimateService': {
      getActiveSleepEstimate: async () => { if (estimateGate) await estimateGate; return currentEstimate; },
      subscribeSleepEstimateHistory: listener => { historyChanged = listener; },
    },
    '../auth/sessionLifecycle': { registerBeforeSignOut: fn => { logout = fn; }, sessionGeneration: () => generation, isSessionGenerationCurrent: value => value === generation },
  }, { document, AbortSignal });
  return { service, bridge, calls, contexts, records, document, preference, storage, enabledCalls,
    tokenCalls, tokenDiagnostics, emitToken: row => tokenListener(row), setSnapshot: rows => { snapshot = rows; },
    registrationError: error => { rpcError = error; },
    switchUser: value => { user = value; generation++; }, registrationResult: value => { result = value; },
    setEstimate: value => { currentEstimate = value; historyChanged(); },
    invalidate: () => generation++, logout: async () => { generation++; await logout(); },
    baby: { id: 'baby', name: 'Amalie' }, sleep: { id: 'sleep', baby_id: 'baby', starttime: '2026-11-10T19:48:00Z', endtime: null, deleted_at: null } };
}
test('native reconciliation uses database identities/times and all accessible babies', async () => {
  const f = fixture(); f.records.set('baby', f.sleep); f.records.set('second', { ...f.sleep, id: 'other', baby_id: 'second' });
  await f.service.configureSleepLiveActivities('owner', [f.baby, { id: 'second', name: 'Alex' }]);
  const payload = f.calls[0][1]; assert.equal(payload.sleeps.length, 2);
  assert.equal(payload.sleeps[0].startedAt, f.sleep.starttime); assert.equal(payload.sleeps[0].sleepId, 'sleep');
  assert.deepEqual(Object.keys(payload.sleeps[0]).sort(), ['babyId','babyName','classification','estimatedWakeTime','sleepId','startedAt']);
});
test('successful empty database snapshot ends presentation; failed read never becomes empty', async () => {
  const empty = fixture(); await empty.service.configureSleepLiveActivities('owner', [empty.baby]);
  assert.equal(empty.calls[0][1].sleeps.length, 0);
  const failed = fixture({ failRead: true }); await failed.service.configureSleepLiveActivities('owner', [failed.baby]); assert.equal(failed.calls.length, 0);
});
test('mismatched baby data is not treated as an authoritative empty snapshot', async () => {
  const f = fixture(); f.records.set('baby', { ...f.sleep, baby_id: 'wrong' });
  await f.service.configureSleepLiveActivities('owner', [f.baby]); assert.equal(f.calls.length, 0);
});
test('web, background, and incomplete baby loading never request an activity', async () => {
  const web = fixture({ native: false }); await web.service.configureSleepLiveActivities('owner', [web.baby]); assert.equal(web.calls.length, 0);
  const f = fixture(); f.document.hidden = true; await f.service.configureSleepLiveActivities('owner', [f.baby]); assert.equal(f.calls.length, 0);
  f.document.hidden = false; await f.service.configureSleepLiveActivities('owner', []); assert.equal(f.calls.length, 0);
  await f.service.configureSleepLiveActivities('owner', [f.baby]); assert.equal(f.calls.length, 1);
});
test('bridge failures are optional, including logout cleanup', async () => {
  const f = fixture({ failBridge: true }); await f.service.configureSleepLiveActivities('owner', [f.baby]); await f.logout();
});
test('logout during a database read fences the result before clearing activities', async () => {
  let release; const f = fixture({ gate: new Promise(resolve => { release = resolve; }) }); f.records.set('baby', f.sleep);
  const started = f.service.configureSleepLiveActivities('owner', [f.baby]); await new Promise(resolve => setImmediate(resolve));
  const stopped = f.logout(); release(); await Promise.all([started, stopped]);
  assert.equal(f.calls.filter(([operation]) => operation === 'reconcile').length, 0); assert.equal(f.calls[0][0], 'clear');
});
test('account switching clears old activities before reconciling new data', async () => {
  const f = fixture(); await f.service.configureSleepLiveActivities('A', [f.baby]);
  await f.service.configureSleepLiveActivities('B', [f.baby]);
  assert.deepEqual(f.calls.map(([name]) => name), ['reconcile', 'clear', 'reconcile']);
});
test('normal stop is reflected on the next refresh without inventing elapsed state', async () => {
  const f = fixture(); f.records.set('baby', f.sleep); await f.service.configureSleepLiveActivities('owner', [f.baby]);
  f.records.set('baby', { ...f.sleep, endtime: '2026-11-10T21:00:00Z' }); await f.service.refreshSleepLiveActivities();
  assert.equal(f.calls[1][1].sleeps.length, 0);
});
test('one absolute estimate and a long name reach the native snapshot without timer fields', async () => {
  const estimate = '2026-11-10T21:28:00Z';
  const f = fixture({ estimate, classification: 'SHORT_SLEEP_LIKE' }); f.records.set('baby', f.sleep);
  const name = 'Amalie '.repeat(27).trim();
  await f.service.configureSleepLiveActivities('owner', [{ ...f.baby, name }], true);
  const sleep = f.calls[0][1].sleeps[0];
  assert.equal(sleep.babyName, name);
  assert.equal(sleep.estimatedWakeTime, estimate);
  assert.ok(!('progressPercent' in sleep) && !('remainingMinutes' in sleep));
});
test('logout fences an in-flight estimate read before bridge reconciliation', async () => {
  let release; const f = fixture({ estimateGate: new Promise(resolve => { release = resolve; }) });
  f.records.set('baby', f.sleep);
  const configuring = f.service.configureSleepLiveActivities('owner', [f.baby], true);
  await new Promise(resolve => setImmediate(resolve));
  const clearing = f.logout(); release();
  await Promise.all([configuring, clearing]);
  assert.deepEqual(f.calls, [['clear']]);
});
test('history arriving after creation updates only presentation and preserves the original activity identity', async () => {
  const f = fixture(); f.records.set('baby', f.sleep);
  await f.service.configureSleepLiveActivities('owner', [f.baby], true);
  assert.equal(f.calls[0][1].sleeps[0].classification, 'UNCERTAIN');
  f.setEstimate({ classification: 'LONG_SLEEP_LIKE', estimatedWakeTime: null });
  await f.service.refreshSleepLiveActivityEstimates();
  const presentation = f.calls.find(([name]) => name === 'presentation')[1];
  assert.equal(presentation.classification, 'LONG_SLEEP_LIKE');
  assert.equal(presentation.estimatedWakeTime, null);
  assert.equal(presentation.sleepId, f.sleep.id);
  assert.equal(presentation.ownerId, 'owner');
  assert.ok(!('soundMonitoringActive' in presentation));
  assert.equal(f.calls.filter(([name]) => name === 'reconcile').length, 1);
  const count = f.calls.length;
  f.setEstimate({ classification: 'LONG_SLEEP_LIKE', estimatedWakeTime: null });
  await f.service.refreshSleepLiveActivityEstimates();
  assert.equal(f.calls.length, count, 'unchanged classification causes no native update');
  f.setEstimate({ classification: 'SHORT_SLEEP_LIKE', estimatedWakeTime: '2026-11-10T20:28:00Z' });
  await f.service.refreshSleepLiveActivityEstimates();
  assert.equal(f.calls.at(-1)[1].classification, 'SHORT_SLEEP_LIKE');
  f.setEstimate({ classification: 'UNCERTAIN', estimatedWakeTime: null });
  await f.service.refreshSleepLiveActivityEstimates();
  assert.equal(f.calls.at(-1)[1].estimatedWakeTime, null);
});
test('late history cannot update an activity after logout or an authoritative empty sleep snapshot', async () => {
  const f = fixture(); f.records.set('baby', f.sleep);
  await f.service.configureSleepLiveActivities('owner', [f.baby]);
  f.records.clear(); await f.service.refreshSleepLiveActivities();
  f.setEstimate({ classification: 'LONG_SLEEP_LIKE', estimatedWakeTime: null });
  await f.service.refreshSleepLiveActivityEstimates();
  await f.logout();
  f.setEstimate({ classification: 'LONG_SLEEP_LIKE', estimatedWakeTime: null });
  await f.service.refreshSleepLiveActivityEstimates();
  assert.equal(f.calls.filter(([name]) => name === 'presentation').length, 0);
});
function sleepWriter({ databaseError = false, presentationError = false } = {}) {
  let notifications = 0;
  const record = { id: 'sleep', baby_id: 'baby' };
  const query = () => { const q = {};
    for (const name of ['select','eq','is','order','limit','insert','update']) q[name] = () => q;
    q.maybeSingle = async () => ({ data: null, error: null });
    q.single = async () => ({ data: record, error: databaseError ? Error('DB failed') : null });
    return q;
  };
  const notifier = load('src/services/sleepPresentationEvents.ts', {}, { Event: class {}, window: { dispatchEvent(event) { if(!event.sleepChange?.snapshot)notifications++; if (presentationError) throw Error('UI failed'); } } });
  const supabase = { from: query, auth: { getSession: async () => ({ data: { session: { user: { id: 'user' } } }, error: null }) },
    rpc: (_name, args) => ({ single: async () => ({ data: { ...record, endtime: args.p_ended_at }, error: databaseError ? Error('DB failed') : null }) }) };
  const command = load('src/services/endSleepCommand.ts', { '../lib/supabase': { supabase }, './sleepPresentationEvents': notifier });
  const service = load('src/services/sleepService.ts', {
    '../lib/supabase': { supabase },
    '../stores/appStore': { useAppStore: { getState: () => ({ language: 'en' }) } }, '../i18n': { translate: (_, key) => key },
    './sleepPresentationEvents': notifier,
    './endSleepCommand': command,
    '../auth/sessionLifecycle': {sessionGeneration:()=>0},
  });
  return { service, notifications: () => notifications, record };
}
test('successful sleep writes notify optional UI only afterward; failed writes never notify', async () => {
  const good = sleepWriter(); assert.equal(await good.service.startSleep('baby'), good.record); assert.equal(good.notifications(), 1);
  const bad = sleepWriter({ databaseError: true }); await assert.rejects(bad.service.startSleep('baby')); assert.equal(bad.notifications(), 0);
  const optional = sleepWriter({ presentationError: true }); assert.equal(await optional.service.startSleep('baby'), optional.record);
  await optional.service.stopSleep('sleep', new Date(Date.now() - 60000).toISOString()); assert.equal(optional.notifications(), 2);
});


test('device Live Activity preference defaults ON, persists OFF across restart and login, and never writes sleep or sound', async () => {
  const f = fixture(); assert.equal(f.preference.liveActivityEnabled(), true);
  f.records.set('baby', f.sleep); await f.service.configureSleepLiveActivities('owner', [f.baby]);
  await f.service.setSleepLiveActivitiesEnabled(false);
  assert.equal(f.calls.at(-1)[0], 'clear');
  const reconciles = f.calls.filter(([name]) => name === 'reconcile').length;
  await f.service.refreshSleepLiveActivities(); await f.service.refreshSleepLiveActivityEstimates();
  assert.equal(f.calls.filter(([name]) => name === 'reconcile').length, reconciles);
  assert.equal(f.records.get('baby').endtime, null);
  await f.logout();
  assert.equal(f.preference.liveActivityEnabled(), false, 'logout preserves the device preference');
  const restarted = fixture({ storage: f.storage });
  assert.equal(restarted.preference.liveActivityEnabled(), false);
  restarted.records.set('baby', restarted.sleep);
  await restarted.service.configureSleepLiveActivities('other-owner', [restarted.baby]);
  assert.equal(restarted.calls.filter(([name]) => name === 'reconcile').length, 0);
  await restarted.service.setSleepLiveActivitiesEnabled(true);
  assert.equal(restarted.calls.at(-1)[0], 'reconcile');
  assert.equal(restarted.calls.at(-1)[1].sleeps[0].sleepId, 'sleep');
  assert.equal(restarted.preference.liveActivityEnabled(), true);
});

test('OFF fences a pending authoritative read and foreground/history refresh cannot recreate it', async () => {
  let release; const f = fixture({ gate: new Promise(resolve => { release = resolve; }) });
  f.records.set('baby', f.sleep);
  const initial = f.service.configureSleepLiveActivities('owner', [f.baby]);
  await new Promise(resolve => setImmediate(resolve));
  const disabled = f.service.setSleepLiveActivitiesEnabled(false);
  await disabled;
  assert.equal(f.calls.at(-1)[0], 'clear', 'OFF dismisses without waiting for the pending database read');
  release(); await Promise.all([initial, disabled]);
  f.document.hidden = true; await f.service.refreshSleepLiveActivities();
  f.document.hidden = false; await f.service.refreshSleepLiveActivities();
  f.setEstimate({ classification: 'LONG_SLEEP_LIKE', estimatedWakeTime: null });
  await f.service.refreshSleepLiveActivityEstimates();
  assert.ok(f.calls.every(([name]) => name === 'clear'));
});

test('web preference also persists and OFF-to-ON never calls a native bridge on web', async () => {
  const f = fixture({ native: false });
  await f.service.setSleepLiveActivitiesEnabled(false);
  await f.service.configureSleepLiveActivities('owner', [f.baby]);
  await f.service.setSleepLiveActivitiesEnabled(true);
  assert.equal(f.calls.length, 0); assert.equal(f.enabledCalls.length, 0);
});

test('confirmed Home/long-press/change-time end dismisses exact activity without a second database read',async()=>{
  const f=fixture({failRead:true});
  await f.service.configureSleepLiveActivities('owner',[f.baby]);
  for(const sleepId of ['normal-stop','long-press-stop','change-time-stop'])await f.service.applySleepPresentationChange({endedSleepId:sleepId});
  assert.deepEqual(f.calls.map(([name,payload])=>[name,payload.sleepId]),[['end','normal-stop'],['end','long-press-stop'],['end','change-time-stop']]);
});

test('the same authoritative no-active result Home receives dismisses stale presentation even when independent reads fail',async()=>{
  const f=fixture({failRead:true});await f.service.configureSleepLiveActivities('owner',[f.baby]);
  await f.service.applySleepPresentationChange({snapshot:{babyId:'baby',activeSleepId:null,generation:0}});
  assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'baby');assert.equal(f.calls[0][1].activeSleepId,null);
});

test('direct authoritative end and logout do not wait for a stalled read and fence its eventual response',async()=>{
  let release;const f=fixture({gate:new Promise(resolve=>{release=resolve;})});f.records.set('baby',f.sleep);
  const pending=f.service.configureSleepLiveActivities('owner',[f.baby]);await new Promise(r=>setImmediate(r));
  await f.service.applySleepPresentationChange({endedSleepId:'sleep'});assert.equal(f.calls.at(-1)[0],'end');
  await f.logout();assert.equal(f.calls.at(-1)[0],'clear');release();await pending;
  assert.equal(f.calls.filter(([name])=>name==='reconcile').length,0);
});

test('foreground/cold-start no-active snapshot dismisses, and changed active identity replaces stale activities',async()=>{
  const cold=fixture();await cold.service.configureSleepLiveActivities('owner',[cold.baby]);assert.equal(cold.calls[0][1].sleeps.length,0);
  const f=fixture();f.records.set('baby',f.sleep);await f.service.configureSleepLiveActivities('owner',[f.baby]);
  f.document.hidden=true;f.records.delete('baby');f.document.hidden=false;await f.service.refreshSleepLiveActivities();assert.equal(f.calls.at(-1)[1].sleeps.length,0);
  f.records.set('baby',{...f.sleep,id:'new-sleep'});await f.service.refreshSleepLiveActivities();assert.equal(f.calls.at(-1)[1].sleeps[0].sleepId,'new-sleep');
});

test('wrong baby and previous-account knowledge cannot affect the current presentation',async()=>{
  const f=fixture();await f.service.configureSleepLiveActivities('owner',[f.baby]);const count=f.calls.length;
  await f.service.applySleepPresentationChange({snapshot:{babyId:'other-baby',activeSleepId:null,generation:0}});
  f.invalidate();await f.service.applySleepPresentationChange({snapshot:{babyId:'baby',activeSleepId:null,generation:0}});
  assert.equal(f.calls.length,count);
});

test('Home active-sleep read publishes the exact successful snapshot; errors publish no false empty state',async()=>{
  const f=fixture({failRead:true});await f.service.configureSleepLiveActivities('owner',[f.baby]);
  const deliveries=[],events=[];let error=null;
  const notifier=load('src/services/sleepPresentationEvents.ts',{}, {Event:class{},window:{dispatchEvent:event=>{
    events.push(event.sleepChange);deliveries.push(f.service.applySleepPresentationChange(event.sleepChange));
  }}});
  const query={};for(const key of ['select','eq','is','order','limit'])query[key]=()=>query;
  query.maybeSingle=async()=>({data:null,error});
  const reads=load('src/services/sleepService.ts',{'../lib/supabase':{supabase:{from:()=>query}},'../stores/appStore':{},'../i18n':{},
    './sleepPresentationEvents':notifier,'./endSleepCommand':{},'../auth/sessionLifecycle':{sessionGeneration:()=>0}});
  assert.equal(await reads.getActiveSleep('baby'),null);await Promise.all(deliveries);assert.equal(f.calls.at(-1)[0],'baby');
  assert.equal(events[0].snapshot.babyId,'baby');assert.equal(events[0].snapshot.activeSleepId,null);
  error=Error('offline');await assert.rejects(reads.getActiveSleep('baby'));assert.equal(events.length,1);
  let release;query.maybeSingle=()=>new Promise(resolve=>{release=resolve;});
  const beforeWrite=reads.getActiveSleep('baby');notifier.notifySleepPresentationChanged();release({data:null,error:null});await beforeWrite;
  assert.equal(events.filter(event=>event.snapshot).length,1,'a read started before a successful write cannot dismiss its newer activity');
  let count=0;query.maybeSingle=()=>++count===1?new Promise(resolve=>{release=resolve;}):Promise.resolve({data:{...f.sleep,id:'new-active'},error:null});
  // Identical concurrent reads (Home + Live Activity on resume) share one request.
  const first=reads.getActiveSleep('baby'),same=reads.getActiveSleep('baby');assert.equal(count,1,'concurrent identical reads share one request');
  // A Realtime change from another device starts a new read that must win.
  notifier.noteRemoteSleepChange('baby');
  const older=first;await reads.getActiveSleep('baby');assert.equal(count,2,'a read after a remote change is never served by an older request');
  release({data:null,error:null});await older;await same;await Promise.all(deliveries);
  assert.equal(events.at(-1).snapshot.activeSleepId,'new-active','an older read cannot overtake the latest authoritative snapshot');
});

test('app lifecycle scopes to selected baby and native didBecomeActive recovers a missed early resume',async()=>{
  const f=fixture(),effects=[],nativeEvents=new Map(),windowEvents=new Map(),activations=[];
  f.records.set('baby',f.sleep);f.bridge.addListener=async(name,callback)=>{nativeEvents.set(name,callback);return {remove:async()=>nativeEvents.delete(name)};};
  f.document.addEventListener=()=>{};f.document.removeEventListener=()=>{};
  const store={babies:[f.baby,{id:'other',name:'Alex'}],currentBabyId:'baby'};
  const component=load('src/components/SleepLiveActivityLifecycle.tsx',{
    '../entitlements/preview':{useFeatureAccess:()=>()=>false,usePaidUntil:()=>null},react:{useEffect:fn=>effects.push(fn)},'../auth/AuthProvider':{useAuth:()=>({user:{id:'owner'},loading:false})},
    '../stores/appStore':{useAppStore:selector=>selector(store)},'../services/liveActivityService':f.service,
    '../services/sleepPresentationEvents':{SLEEP_PRESENTATION_CHANGED:'changed'},'../services/sleepRealtime':{subscribeToSleepChanges:()=>()=>{}},
    '../lib/appLifecycle':{onAppActive:listener=>{activations.push(listener);return ()=>{};}},
  },{document:f.document,window:{addEventListener:(name,cb)=>windowEvents.set(name,cb),removeEventListener:()=>{}}}).default;
  component();const cleanup=effects.map(effect=>effect());await new Promise(r=>setImmediate(r));
  assert.deepEqual(Array.from(f.contexts[0].babyIds),['baby']);
  f.records.clear();f.document.hidden=true;await f.service.refreshSleepLiveActivities();const count=f.calls.length;
  f.document.hidden=false;nativeEvents.get('foreground')();activations.forEach(listener=>listener({hiddenMs:1000,reconnected:false}));
  // Native foreground + web activation arrive together and are coalesced into one refresh.
  await new Promise(r=>setTimeout(r,200));await new Promise(r=>setImmediate(r));
  assert.ok(f.calls.length>count);assert.equal(f.calls.at(-1)[1].sleeps.length,0);
  assert.equal(f.calls.slice(count).filter(call=>call[0]===f.calls.at(-1)[0]).length,1,'one reconcile for the burst');
  for(const close of cleanup)close?.();
});

test('ActivityKit token snapshot, rotation, deduplication and exact late dismissal', async () => {
  const f = fixture();
  const row = { ownerId: 'owner', activityId: 'card', sleepId: 'sleep', babyId: 'baby', token: 'first',
    environment: 'production', expiresAt: '2030-01-01T00:00:00Z', revision: 1 };
  f.setSnapshot([row]);
  await f.service.configureSleepLiveActivities('owner', [f.baby]);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();
  assert.deepEqual(f.tokenCalls.slice(0, 2), ['subscribe', 'snapshot']);
  const registrations = () => f.tokenCalls.filter(call => call[0] === 'register_live_activity_token');
  assert.equal(registrations().length, 1);
  assert.ok(f.tokenDiagnostics.some(entry => entry.phase === 'rpc_registered' && entry.tokenPresent));
  assert.ok(f.tokenDiagnostics.every(entry => Object.keys(entry)
    .every(key => ['phase', 'activityId', 'sleepId', 'revision', 'tokenPresent'].includes(key))));
  f.emitToken(row);
  await flush();
  assert.equal(registrations().length, 1);
  f.registrationResult('already_ended');
  f.emitToken({ ...row, token: 'second', revision: 2 });
  await flush();
  assert.equal(registrations()[1][1].p_revision, 2);
  const dismissed = f.tokenCalls.find(call => call[0] === 'dismiss');
  assert.equal(dismissed[1].activityId, 'card');
  f.switchUser('other');
  await f.service.configureSleepLiveActivities('other', [f.baby]);
  f.emitToken({ ...row, revision: 3 });
  await flush();
  assert.equal(registrations().length, 2);
  await f.logout();
  f.emitToken({ ...row, ownerId: 'other', revision: 4 });
  await flush();
  assert.equal(registrations().length, 2);
});

test('internal registration snapshot exposes safe metadata and hides arbitrary RPC error content', async () => {
  const f = fixture();
  await f.service.configureSleepLiveActivities('owner', [f.baby]);
  f.registrationError({ code: '42501', message: 'Sensitive detail: proof-value' });
  f.emitToken({ ownerId: 'owner', activityId: 'card', sleepId: 'sleep', babyId: 'baby', revision: 7,
    environment: 'production', token: 'sample-token', expiresAt: '2030-01-01T00:00:00Z' });
  await new Promise(resolve => setImmediate(resolve));
  const snapshot = await f.service.readLiveActivityDiagnostics();
  assert.equal(snapshot.native.tokenBytes, 32);
  assert.equal(snapshot.installationPresent, true);
  assert.equal(snapshot.proofPresent, true);
  assert.equal(snapshot.registration.errorCode, '42501');
  assert.equal(snapshot.registration.errorMessage, 'Registration request failed');
  assert.equal(snapshot.registration.eventReceived, true);
  assert.equal(snapshot.registration.retryPending, true);
  assert.ok(snapshot.registration.lastAttempt);
  assert.doesNotMatch(JSON.stringify(snapshot), /sample-token|proof-value/);
  await f.logout();
  assert.equal((await f.service.readLiveActivityDiagnostics()).registration, undefined);
});

test('downgrade clears smart presentation and keeps the basic active timer', async()=>{
 const f=fixture({estimate:'2026-11-10T21:28:00Z',classification:'SHORT_SLEEP_LIKE'})
 f.records.set('baby',f.sleep)
 const until='2026-11-10T21:00:00Z'
 await f.service.configureSleepLiveActivities('owner',[f.baby],true,until)
 assert.equal(f.calls[0][1].sleeps[0].smartUntil,until)
 await f.service.configureSleepLiveActivities('owner',[f.baby],false)
 await f.service.refreshSleepLiveActivityEstimates()
 const sleep=f.calls.filter(([kind])=>kind==='reconcile').at(-1)[1].sleeps[0]
 assert.equal(sleep.sleepId,f.sleep.id)
 assert.equal(sleep.estimatedWakeTime,null)
 assert.equal(sleep.classification,'UNCERTAIN')
 assert.equal(f.calls.filter(([kind])=>kind==='presentation').at(-1)[1].estimatedWakeTime,null)
})
