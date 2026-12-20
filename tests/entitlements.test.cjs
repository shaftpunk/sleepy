const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
function loader(overrides={}, globals={}) {
  const cache = new Map();
  function load(file) {
    if(overrides[file])return overrides[file];
    if(cache.has(file))return cache.get(file);
    if(file.endsWith('.json'))return JSON.parse(fs.readFileSync(file,'utf8'));
    const exports={};cache.set(file,exports);
    const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
    vm.runInNewContext(code,{exports,Date,console,...globals,require:name=>{
      if(overrides[name])return overrides[name];if(!name.startsWith('.'))return require(name);
      const resolved=path.join(path.dirname(file),name).replaceAll('\\','/');
      return load(fs.existsSync(resolved)?resolved:fs.existsSync(resolved+'.ts')?resolved+'.ts':resolved+'.tsx');
    }});return exports;
  }return load;
}
const load=loader(), features=load('src/entitlements/features.ts'),model=load('src/entitlements/model.ts');
function payload(tier='free',household='A') {
  return {household_id:household,tier,is_plus:tier==='plus',features:Object.keys(features.FEATURES).filter(key=>features.wouldAllowFeature(key,tier)),
    verification_state:'verified',verified_at:'2026-11-11T12:00:00Z',valid_until:tier==='plus'?'2026-11-12T12:00:00Z':null,
    recheck_at:'2026-11-11T12:05:00Z',policy_version:1,enforced:false};
}
test('central registry exposes real Free/Plus decisions while explicit Phase 1 compatibility unlocks all known features',()=>{
  assert.equal('ENTITLEMENT_ENFORCEMENT_ENABLED' in features,false,'enforcement is a server-resolved household policy');
  for(const [key,definition] of Object.entries(features.FEATURES)){
    assert.equal(features.canUseFeature(key,'free',false),true);
    assert.equal(features.canUseFeature(key,null,false),true);
    assert.equal(features.canUseFeature(key,'free',true),definition.requiredTier==='free');
    assert.equal(features.canUseFeature(key,'plus',true),true);
  }
  assert.equal(features.canUseFeature('invented',null,false),false);
  assert.equal(model.entitlementAccess(null,false).tier,null);assert.equal(model.entitlementAccess(null,false).isPlus,false);
  assert.equal(model.entitlementAccess(null,false).wouldAllow('family'),false);
});
test('Free/Plus resolution parsing rejects a different household, forged/inconsistent features and unsupported policy',()=>{
  for(const tier of ['free','plus']){
    const resolution=model.parseEntitlementResolution(payload(tier),'A');
    assert.equal(resolution.tier,tier);assert.equal(resolution.isPlus,tier==='plus');
  }
  assert.throws(()=>model.parseEntitlementResolution(payload('plus','B'),'A'));
  for(const delta of [{features:['family']},{is_plus:true},{verification_state:'unknown'},{policy_version:2},{verified_at:'bad'},{valid_until:'bad'},{enforced:undefined},{enforced:'false'},{enforced:null}]){
    assert.throws(()=>model.parseEntitlementResolution({...payload(),...delta},'A'));
  }
  assert.equal(model.sameHouseholdContext({userId:'u',babyId:'b',householdId:'A'},{userId:'u',babyId:'b',householdId:'B'}),false);
  assert.equal(model.sameHouseholdContext({userId:'u',babyId:'b',householdId:'A'},{userId:'v',babyId:'b',householdId:'A'}),false);
});
test('household selection never chooses an arbitrary row, revalidates storage, and scopes choices to user and baby',()=>{
  const storage=new Map(), api=loader({}, {localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)}})('src/households/context.ts');
  const A={id:'A'},B={id:'B'};
  assert.equal(api.chooseHouseholdId([A],null),'A');
  assert.equal(api.chooseHouseholdId([B,A],null),null);
  assert.equal(api.chooseHouseholdId([A,B],'B'),'B');
  assert.equal(api.chooseHouseholdId([B,A],'B'),'B');
  assert.equal(api.chooseHouseholdId([A,B],'unauthorized'),null);
  assert.equal(api.chooseHouseholdId([A],'stale'),'A');
  assert.equal(api.chooseHouseholdId([],'A'),null);
  api.saveHouseholdChoice('user-a','baby-a','B');
  assert.equal(api.readHouseholdChoice('user-a','baby-a'),'B');
  assert.equal(api.readHouseholdChoice('user-b','baby-a'),null);
  assert.equal(api.readHouseholdChoice('user-a','baby-b'),null);
  api.saveHouseholdChoice('user-a','baby-a',null);assert.equal(api.readHouseholdChoice('user-a','baby-a'),null);
});
test('candidate service intersects the current user memberships and current baby links, including multiple-household babies',async()=>{
  const calls=[],records={household_members:[{household_id:'B',user_id:'u',role:'parent'},{household_id:'A',user_id:'u',role:'viewer'},{household_id:'X',user_id:'v',role:'owner'}],baby_households:[{household_id:'A',baby_id:'one'},{household_id:'A',baby_id:'multiple'},{household_id:'B',baby_id:'multiple'},{household_id:'X',baby_id:'multiple'}]};
  const service=loader({'../lib/supabase':{supabase:{from:table=>({select:()=>({eq:async(key,value)=>{calls.push([table,key,value]);return {data:records[table].filter(row=>row[key]===value),error:null};}})})}},
    './householdService':{getMyHouseholds:async()=>[{id:'B',name:'B'},{id:'A',name:'A'},{id:'X',name:'X'}]}})('src/services/householdContextService.ts');
  assert.deepEqual(Array.from(await service.getHouseholdCandidates('u','one'),row=>row.id),['A']);
  assert.deepEqual(Array.from(await service.getHouseholdCandidates('u','multiple'),row=>row.id),['B','A']);
  assert.ok(calls.some(([table,key,value])=>table==='household_members'&&key==='user_id'&&value==='u'));
});
test('entitlement service uses only the authenticated resolver and propagates unavailable/missing RPC without fake Plus',async()=>{
  const requests=[];
  for(const response of [{data:payload(),error:null},{data:payload('plus'),error:null},{data:null,error:{code:'PGRST202'}},{data:payload('plus','B'),error:null}]){
    const service=loader({'../lib/supabase':{supabase:{rpc:async(name,args)=>{requests.push([name,args.p_household_id]);return response;}}}})('src/services/entitlementService.ts');
    if(response.error||response.data.household_id!=='A')await assert.rejects(service.resolveHouseholdEntitlements('A'));
    else assert.equal((await service.resolveHouseholdEntitlements('A')).tier,response.data.tier);
  }
  assert.ok(requests.every(([name,h])=>name==='resolve_household_entitlements'&&h==='A'));
});
test('real React provider starts loading without fabricating Plus and applies only a verified cached policy',()=>{
  const storage=new Map();
  const app=loader({'../households/HouseholdContextProvider':{useHouseholdContext:()=>({userId:'u',babyId:'b',householdId:'A',candidates:[],loading:false,refresh:()=>{}})},
    '../services/subscriptionReconciliationService':{subscribeEntitlementReconciliation:()=>()=>{}},
    '../auth/sessionLifecycle':{sessionGeneration:()=>0,isSessionGenerationCurrent:()=>true,registerBeforeSignOut:()=>()=>{}},
    '../services/entitlementService':{resolveHouseholdEntitlements:async()=>{throw Error('not called by server render');}}},
    {localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
  const {EntitlementProvider,useEntitlements}=app('src/entitlements/EntitlementProvider.tsx');
  function Probe(){const state=useEntitlements();return React.createElement('output',null,JSON.stringify({loading:state.loading,tier:state.tier,isPlus:state.isPlus,verification:state.verificationState,family:state.canUse('family')}));}
  const render=()=>renderToStaticMarkup(React.createElement(EntitlementProvider,null,React.createElement(Probe)));
  let html=render();
  assert.match(html,/&quot;loading&quot;:true/);assert.match(html,/&quot;tier&quot;:null/);assert.match(html,/&quot;isPlus&quot;:false/);assert.match(html,/&quot;family&quot;:false/);
  storage.set('sleepy.plusPolicy.v1',JSON.stringify({'u:A':{enforced:false,at:Date.now()}}));html=render();
  assert.match(html,/&quot;isPlus&quot;:false/);assert.match(html,/&quot;family&quot;:true/,'last verified compatibility policy');
  storage.set('sleepy.plusPolicy.v1',JSON.stringify({'u:B':{enforced:false,at:Date.now()}}));assert.match(render(),/&quot;family&quot;:false/,'another household policy is ignored');
});
test('core screens and lifecycle stay ungated, Home gates only sound and personalized estimates',()=>{
  const home=fs.readFileSync('src/pages/Home.tsx','utf8');
  assert.deepEqual(home.match(/canUse\([^)]*\)/g),['canUse("advanced_analysis")','canUse("sound_monitoring")','canUse("advanced_analysis")']);
  assert.match(home,/soundEnabled \|\| canUse/);
  assert.doesNotMatch(home,/useEntitlements|RevenueCat|purchases-capacitor/);
  for(const file of ['src/pages/History.tsx','src/pages/Analysis.tsx','src/pages/Settings.tsx','src/components/NativeSoundLifecycle.tsx','src/components/SleepLiveActivityLifecycle.tsx']){
    assert.doesNotMatch(fs.readFileSync(file,'utf8'),/useEntitlements|canUse\(|RevenueCat|purchases-capacitor/);
  }
  const migration=fs.readFileSync('supabase/migrations/20261112091000_entitlement_foundation.sql','utf8');
  assert.doesNotMatch(migration,/insert into (?:private\.)?(?:household_access_grants|entitlement_funding_sources)/i);
  assert.doesNotMatch(migration,/alter table public\.|create policy.*public\.|end_sleep|household_members set/i);
  assert.deepEqual(Object.keys(require('../package.json').dependencies).filter(key=>/revenuecat|purchases/i.test(key)),['@revenuecat/purchases-capacitor']);
});

test("review policy preserves free tracking, separates analysis and does not globally enforce",()=>{
 const f=loader()("src/entitlements/features.ts")
 assert.equal(f.canUseFeature("advanced_analysis","free"),true)
 assert.equal(f.canUseFeature("advanced_analysis","free",true),false)
 assert.equal(f.canUseFeature("advanced_analysis","plus",true),true)
 assert.equal(f.canUseFeature("core_tracking",null,true),true)
})

test('review tier can only restrict resolved feature access',()=>{
  const code=ts.transpileModule(fs.readFileSync('src/entitlements/preview.ts','utf8').replace('import.meta.env.DEV','dev'),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  for(const dev of [false,true]) for(const tier of ['plus','free','expired']) for(const allowed of [false,true]){
    const exports={};
    vm.runInNewContext(code,{exports,dev,sessionStorage:{getItem:()=>tier},require:loader({
      './features':loader()('src/entitlements/features.ts'),
      './EntitlementProvider':{useEntitlements:()=>({canUse:()=>allowed})}
    })});
    assert.equal(exports.useFeatureAccess()('advanced_analysis'),allowed && (!dev || tier==='plus'));
  }
})

test('every feature across compatibility, Free, unknown and Plus tiers',()=>{
 const {FEATURES,canUseFeature}=loader()('src/entitlements/features.ts')
 const free=['basic_analysis','basic_history','basic_live_activity','core_tracking','notifications']
 const plus=['advanced_analysis','export','family','full_history','smart_insights','smart_live_activity','sound_activity','sound_monitoring']
 assert.deepEqual(Object.keys(FEATURES).sort(),free.concat(plus).sort())
 for(const name of [...free,...plus]) for(const tier of [null,'free','plus']) for(const enforce of [false,true]){
   assert.equal(canUseFeature(name,tier,enforce),!enforce||tier==='plus'||free.includes(name),name)
 }
 const {accessDeadline}=loader()('src/entitlements/model.ts')
 const iso=n=>new Date(n).toISOString()
 const r={verifiedAt:iso(1000),recheckAt:iso(800000),validUntil:null}
 assert.equal(accessDeadline(r,1000),301000)
 assert.equal(accessDeadline({...r,validUntil:iso(9000)},1000),9000)
 assert.equal(accessDeadline({...r,recheckAt:iso(2000)},3000),2000)
})
test('effective enforcement follows the household policy, keeps the last verified decision and never unlocks an unknown policy',()=>{
  const free=model.parseEntitlementResolution(payload('free'),'A'),plus=model.parseEntitlementResolution(payload('plus'),'A');
  const enforcedFree=model.parseEntitlementResolution({...payload('free'),enforced:true},'A');
  const enforcedPlus=model.parseEntitlementResolution({...payload('plus'),enforced:true},'A');
  assert.equal(model.effectiveEnforcement(free,true),false,'live resolution wins over cache');
  assert.equal(model.effectiveEnforcement(enforcedFree,false),true);
  assert.equal(model.effectiveEnforcement(null,false),false);assert.equal(model.effectiveEnforcement(null,true),true);
  assert.equal(model.effectiveEnforcement(null,null),true,'unknown policy is enforced');
  const reconcile={...payload('plus')};delete reconcile.enforced;
  assert.throws(()=>model.parseEntitlementResolution(reconcile,'A'));
  assert.equal(model.parseEntitlementResolution(reconcile,'A',false).enforced,true,'tier-only reconciliation never implies an unenforced policy');
  assert.equal(model.entitlementAccess(free,false).canUse('advanced_analysis'),true,'compatibility unrestricted');
  assert.equal(model.entitlementAccess(enforcedFree,true).canUse('advanced_analysis'),false);
  assert.equal(model.entitlementAccess(enforcedFree,true).canUse('core_tracking'),true);
  assert.equal(model.entitlementAccess(enforcedPlus,true).canUse('advanced_analysis'),true);
  assert.equal(model.entitlementAccess(plus,false).canUse('family'),true);
  assert.equal(model.entitlementAccess(null,true).canUse('family'),false);assert.equal(model.entitlementAccess(null,true).canUse('export'),false);
});
test('policy cache is scoped to user and household, typed, and cleared on sign-out',()=>{
  const storage=new Map(),api=loader({}, {localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}})('src/entitlements/policyCache.ts');
  assert.equal(api.cachedEnforcement('u','A'),null);
  api.rememberEnforcement('u','A',false);api.rememberEnforcement('u','B',true);
  assert.equal(api.cachedEnforcement('u','A'),false);assert.equal(api.cachedEnforcement('u','B'),true);
  assert.equal(api.cachedEnforcement('v','A'),null,'another account never inherits a policy');
  for(const bad of [false,'false',{enforced:'false',at:1},{enforced:false}]){storage.set('sleepy.plusPolicy.v1',JSON.stringify({'u:A':bad}));assert.equal(api.cachedEnforcement('u','A'),null);}
  const t0=Date.parse('2026-12-01T00:00:00Z'),week=api.UNENFORCED_POLICY_MAX_AGE_MS;
  api.rememberEnforcement('u','A',false,t0);api.rememberEnforcement('u','B',true,t0);
  assert.equal(api.cachedEnforcement('u','A',t0+week-1),false);assert.equal(api.cachedEnforcement('u','A',t0+week),null,'stale unenforced policy lapses');
  assert.equal(api.cachedEnforcement('u','A',t0-1),null,'clock moved backwards');assert.equal(api.cachedEnforcement('u','B',t0+100*week),true,'enforced never lapses');
  storage.set('sleepy.plusPolicy.v1','not json');assert.equal(api.cachedEnforcement('u','A'),null);
  api.rememberEnforcement('u','A',false);api.forgetEnforcement();assert.equal(api.cachedEnforcement('u','A'),null);
});
test('live resolutions still recheck within five minutes and stop at the paid end',()=>{
  const received=Date.parse('2026-11-11T12:00:00Z');
  const plus=model.parseEntitlementResolution({...payload('plus'),enforced:true,valid_until:'2026-11-11T12:02:00Z'},'A');
  assert.equal(model.accessDeadline(plus,received),Date.parse('2026-11-11T12:02:00Z'));
  const unlimited=model.parseEntitlementResolution({...payload('plus'),enforced:true,valid_until:null,recheck_at:'2026-11-11T13:00:00Z'},'A');
  assert.equal(model.accessDeadline(unlimited,received),received+300000);
  // Plus never outlives five minutes, even with an unenforced policy or a late server recheck.
  const unenforcedPlus=model.parseEntitlementResolution({...payload('plus'),enforced:false,valid_until:null,recheck_at:'2026-11-11T13:00:00Z'},'A');
  assert.equal(model.accessDeadline(unenforcedPlus,received),received+300000);
});
test('a confirmed, enforced Free result is kept 15 minutes; it never extends anything that unlocks features',()=>{
  const received=Date.parse('2026-11-11T12:00:00Z'),minute=60000;
  const free=(fields)=>model.parseEntitlementResolution({...payload('free'),enforced:true,verified_at:'2026-11-11T12:00:00Z',recheck_at:'2026-11-11T12:05:00Z',...fields},'A');
  assert.equal(model.ENFORCED_FREE_MS,15*minute);
  assert.equal(model.accessDeadline(free({}),received),received+15*minute,'routine 5-minute recheck: kept 15 minutes');
  assert.equal(model.accessDeadline(free({recheck_at:'2026-11-11T12:02:00Z'}),received),received+2*minute,'a scheduled server boundary (override) is honoured');
  // Free with an unenforced policy unlocks everything: it keeps the five-minute bound.
  const unenforcedFree=model.parseEntitlementResolution({...payload('free'),enforced:false,verified_at:'2026-11-11T12:00:00Z',recheck_at:'2026-11-11T12:05:00Z'},'A');
  assert.equal(model.accessDeadline(unenforcedFree,received),received+5*minute);
  assert.equal(model.entitlementAccess(free({}),true).canUse('advanced_analysis'),false,'the kept result grants nothing beyond Free');
});
test('offline Plus: only after verification, local features only, 24 h and paid-end bounds, scoped and revocable',()=>{
  const storage=new Map(),api=loader({}, {localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}})('src/entitlements/policyCache.ts');
  const t0=Date.parse('2026-12-01T00:00:00Z'),day=api.OFFLINE_PLUS_MAX_AGE_MS,hour=3600000;
  assert.equal(day,24*hour);
  // Never without a previous verification, for this user and household.
  assert.equal(api.cachedPlusUntil('u','A',t0),null);
  api.rememberPlus('u','A',null,t0);
  assert.equal(api.cachedPlusUntil('u','A',t0+hour),t0+day);
  assert.equal(api.cachedPlusUntil('u','A',t0+day-1),t0+day);assert.equal(api.cachedPlusUntil('u','A',t0+day),null,'expires 24 h after verification');
  assert.equal(api.cachedPlusUntil('u','B',t0+hour),null,'household switching never inherits Plus');
  assert.equal(api.cachedPlusUntil('v','A',t0+hour),null,'another account never inherits Plus');
  assert.equal(api.cachedPlusUntil('u','A',t0-1),null,'clock moved backwards never extends');
  // Never beyond the known entitlement end (Apple grace is already part of valid_until).
  api.rememberPlus('u','B',new Date(t0+2*hour).toISOString(),t0);
  assert.equal(api.cachedPlusUntil('u','B',t0+hour),t0+2*hour);assert.equal(api.cachedPlusUntil('u','B',t0+2*hour),null,'paid end bounds offline access');
  // A later verification renews from its own time; a confirmed Free result or denial revokes at once.
  api.rememberPlus('u','A',null,t0+20*hour);assert.equal(api.cachedPlusUntil('u','A',t0+30*hour),t0+20*hour+day);
  api.forgetPlus('u','A');assert.equal(api.cachedPlusUntil('u','A',t0+20*hour+1),null);
  assert.equal(api.cachedPlusUntil('u','B',t0+hour),t0+2*hour,'revocation is household scoped');
  // Malformed or tampered entries never grant.
  for(const bad of [true,'plus',{verifiedAt:'x',validUntil:null},{verifiedAt:t0},{verifiedAt:t0,validUntil:'2027-01-01'},{verifiedAt:Infinity,validUntil:null}]){
    storage.set('sleepy.plusOffline.v1',JSON.stringify({'u:A':bad}));assert.equal(api.cachedPlusUntil('u','A',t0+hour),null);}
  storage.set('sleepy.plusOffline.v1','not json');assert.equal(api.cachedPlusUntil('u','A',t0+hour),null);
  api.rememberPlus('u','A','not a date',t0);assert.equal(api.cachedPlusUntil('u','A',t0+hour),null);
  // Sign-out clears both caches.
  api.rememberPlus('u','A',null,t0);api.rememberEnforcement('u','A',true,t0);api.forgetEntitlementCache();
  assert.equal(api.cachedPlusUntil('u','A',t0+hour),null);assert.equal(api.cachedEnforcement('u','A',t0+hour),null);
  assert.deepEqual([...storage.keys()],[]);
  // Only local Plus features unlock; server features, and any live resolution, take precedence.
  assert.deepEqual([...model.OFFLINE_PLUS_FEATURES].sort(),['advanced_analysis','export','full_history','smart_insights','smart_live_activity']);
  const offline=model.entitlementAccess(null,true,true);
  for(const f of model.OFFLINE_PLUS_FEATURES)assert.equal(offline.canUse(f),true,f);
  for(const f of ['family','sound_monitoring','sound_activity'])assert.equal(offline.canUse(f),false,f);
  assert.equal(offline.tier,null);assert.equal(offline.isPlus,false);
  assert.equal(model.entitlementAccess(null,true,false).canUse('advanced_analysis'),false,'no verification, no Plus');
  const free=model.parseEntitlementResolution({...payload('free'),enforced:true},'A');
  assert.equal(model.entitlementAccess(free,true,true).canUse('advanced_analysis'),false,'a confirmed Free result overrides offline Plus');
  assert.equal(model.entitlementAccess(null,true,true).canUse('not_a_feature'),false);
  // Provider wiring: written only from verified Plus, revoked on Free or denial, cleared on sign-out.
  const provider=fs.readFileSync('src/entitlements/EntitlementProvider.tsx','utf8');
  assert.match(provider,/if \(resolution\.tier === "plus"\) rememberPlus\([^)]*\);\s*else forgetPlus\(/);
  assert.match(provider,/if \(deniedByServer\(error\)\) forgetPlus\(/);
  assert.match(provider,/registerBeforeSignOut\(async \(\) => \{ setSnapshot\(null\); forgetEntitlementCache\(\); \}\)/);
  assert.doesNotMatch(fs.readFileSync('src/services/subscriptionReconciliationService.ts','utf8'),/rememberPlus|plusOffline/,'purchase reconciliation never writes offline Plus');
});
test('sandbox test access is labelled, never paid, and its offline cache cannot outlive the approval',()=>{
  const allowEnd='2026-11-11T14:00:00Z';
  const sandbox=model.parseEntitlementResolution({...payload('plus'),enforced:true,valid_until:allowEnd,sandbox_test:true},'A');
  assert.equal(sandbox.sandboxTest,true);assert.equal(sandbox.tier,'plus');
  assert.equal(model.parseEntitlementResolution({...payload('plus'),enforced:true},'A').sandboxTest,false,'older servers omit the field');
  assert.equal(model.parseEntitlementResolution({...payload('free'),enforced:true,sandbox_test:true},'A').sandboxTest,false);
  assert.equal(model.parseEntitlementResolution({...payload('plus'),enforced:true,sandbox_test:'true'},'A').sandboxTest,false);
  const storage=new Map(),api=loader({}, {localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}})('src/entitlements/policyCache.ts');
  const verifiedAt=Date.parse('2026-11-11T12:00:00Z');api.rememberPlus('u','A',sandbox.validUntil,verifiedAt);
  assert.equal(api.cachedPlusUntil('u','A',verifiedAt+60000),Date.parse(allowEnd),'offline end is the approval end, not 24 h');
  assert.equal(api.cachedPlusUntil('u','A',Date.parse(allowEnd)),null);
  const provider=fs.readFileSync('src/entitlements/EntitlementProvider.tsx','utf8');assert.match(provider,/sandboxTest: verified\?\.sandboxTest \?\? false/);
});
