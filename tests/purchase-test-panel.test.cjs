const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const A='11111111-1111-4111-8111-111111111111',H='33333333-3333-4333-8333-333333333333';
const context={userId:A,babyId:'baby',householdId:H};
function loader(mocks={}){const cache=new Map();function load(file){if(cache.has(file))return cache.get(file);const exports={};cache.set(file,exports);
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  vm.runInNewContext(code,{exports,Date,console,require:name=>{if(name in mocks)return mocks[name];if(name==='react'||name==='react/jsx-runtime')return require(name);
    const p=path.join(path.dirname(file),name);return load(fs.existsSync(p+'.ts')?p+'.ts':p+'.tsx');}});return exports;}return load;}
const load=loader(),model=load('src/purchases/revenueCatModel.ts'),{createPurchaseTestController}=load('src/purchases/purchaseTestController.ts');
const evidence={...model.EMPTY_PURCHASE_EVIDENCE,status:'active',environment:'sandbox',productIdentifier:'sleepy_plus_monthly'};
const diagnostics={available:true,configured:true,appUserIdPrefix:'11111111…',evidence};
const server={state:'sandboxVerified',subscriptionState:'sandbox',householdId:H,entitlement:{householdId:H,tier:'free',isPlus:false,verificationState:'verified',validUntil:null}};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function fixture(overrides={},ctx=context){const calls=[],env={current:true};
  const services={diagnostics:async()=>diagnostics,refresh:async()=>{calls.push('refresh');},reconcile:async()=>{calls.push('reconcile');return server;},
    purchase:async(plan,c)=>{calls.push([plan,c]);return {status:'purchased',evidence,issue:null,reconciliation:server};},
    restore:async()=>{calls.push('restore');return {status:'restored',evidence,issue:null,reconciliation:server};},...overrides};
  return {controller:createPurchaseTestController(A,ctx,()=>env.current,services),calls,env};}
function view(){return loader({'../auth/AuthProvider':{},'../auth/sessionLifecycle':{},'../households/HouseholdContextProvider':{},
  '../entitlements/EntitlementProvider':{},'../i18n':{},'../purchases/PurchaseEvidenceContext':{},
  '../services/revenueCatService':{revenueCatAvailable:()=>false}})('src/components/SleepyPlusTestPanel.tsx');}
const translate=lang=>{const strings=load(`src/i18n/${lang}.ts`).default;return key=>key.split('.').reduce((v,k)=>v[k],strings);};
test('purchase test panel is absent on web without needing auth or native hooks',()=>{
  assert.equal(renderToStaticMarkup(React.createElement(view().default)),'');
});
test('monthly and annual delegate once to the shared purchase service with exact explicit context',async()=>{
  for(const plan of ['monthly','annual']){const f=fixture();await f.controller.run(plan);assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],plan);assert.equal(f.calls[0][1],context);
    assert.equal(f.controller.snapshot().reconciliation.state,'sandboxVerified');assert.equal(f.controller.snapshot().reconciliation.entitlement.isPlus,false);}
  const f=fixture({},null);await f.controller.run('monthly');assert.equal(f.calls.length,0);assert.equal(f.controller.snapshot().issue,'context');
});
test('restore uses existing restore/reconcile service and never supplies a guessed household',async()=>{
  const f=fixture({},null);await f.controller.run('restore');assert.deepEqual(f.calls,['restore']);assert.equal(f.controller.snapshot().reconciliation.state,'sandboxVerified');
});
test('accepted purchase with server failure stays activation-pending and cannot trigger another charge',async()=>{
  const f=fixture({purchase:async()=>({status:'purchased',evidence,issue:null,reconciliation:{state:'pending',householdId:null}}),reconcile:async()=>{throw Error('PRIVATE TOKEN');}});
  await f.controller.run('monthly');assert.equal(f.controller.snapshot().paymentPending,true);
  await f.controller.run('annual');await f.controller.run('refresh');assert.equal(f.controller.snapshot().result.status,'purchased');assert.equal(f.controller.snapshot().paymentPending,true);
  assert.equal(f.controller.snapshot().serverError,true);assert.ok(!JSON.stringify(f.controller.snapshot()).includes('PRIVATE'));
});
test('refresh is SDK refresh then safe server reconciliation, clearing pending only after verification',async()=>{
  const f=fixture({purchase:async()=>({status:'purchased',evidence,issue:null,reconciliation:{state:'pending',householdId:null}})});
  await f.controller.run('monthly');await f.controller.run('refresh');assert.deepEqual(f.calls,['refresh','reconcile']);assert.equal(f.controller.snapshot().paymentPending,false);
});
test('synchronous operation lock prevents concurrent purchase taps',async()=>{
  const d=deferred();let purchases=0;const f=fixture({purchase:async()=>{purchases++;return d.promise;}});
  const op=f.controller.run('monthly');await f.controller.run('annual');await f.controller.run('restore');assert.equal(purchases,1);
  d.resolve({status:'purchased',evidence,issue:null,reconciliation:server});await op;assert.equal(f.controller.snapshot().busy,false);
});
test('logout generation fencing and context disposal discard delayed previous-account diagnostics',async()=>{
  for(const mode of ['generation','unmount']){const d=deferred();const f=fixture({diagnostics:async()=>d.promise});const op=f.controller.inspect();
    if(mode==='generation')f.env.current=false;else f.controller.dispose();d.resolve(diagnostics);await op;assert.equal(f.controller.snapshot().diagnostics,null);}
  const component=fs.readFileSync('src/components/SleepyPlusTestPanel.tsx','utf8');
  assert.match(component,/key=\{\[user.id, sessionGeneration\(\), household.babyId, household.householdId/);
  assert.match(component,/household.userId !== user.id/);
});
test('EN/NO panel shortens identities, renders sandbox Free truthfully, and excludes billing/token payloads',()=>{
  for(const lang of ['en','no']){const t=translate(lang),html=renderToStaticMarkup(React.createElement(view().SleepyPlusTestView,{userId:A,householdId:H,
    state:{busy:false,diagnostics:{...diagnostics,evidence:{...evidence,receipt:'PRIVATE_RECEIPT',access_token:'PRIVATE_JWT'}},reconciliation:server,result:null,serverError:false,issue:null,paymentPending:false},
    resolved:{tier:'plus',isPlus:true},onAction:()=>{},translate:t}));
    assert.ok(html.includes(t('plusTesting.title')));assert.ok(html.includes(t('plusTesting.sandboxNotice')));assert.ok(html.includes('11111111…'));assert.ok(html.includes('33333333…'));
    assert.ok(!html.includes(A)&&!html.includes(H));assert.doesNotMatch(html,/PRIVATE_RECEIPT|PRIVATE_JWT/);assert.match(html,/is_plus<\/dt><dd>(No|Nei)/);assert.match(html,/tier<\/dt><dd>free/);
    assert.match(html,/aria-live="polite"/);assert.equal((html.match(/<button/g)||[]).length,4);
  }
});
test('pending accepted purchase has safe localized message; cancellation is calm; unknown server never falls back to Plus',()=>{
  const t=translate('en'),base={userId:A,householdId:H,resolved:{tier:'plus',isPlus:true},onAction:()=>{},translate:t};
  for(const status of ['purchased','cancelled']){const html=renderToStaticMarkup(React.createElement(view().SleepyPlusTestView,{...base,
    state:{busy:false,diagnostics,reconciliation:{state:'pending',householdId:null},result:{status,evidence,issue:null},serverError:true,issue:null,paymentPending:status==='purchased'}}));
    assert.ok(html.includes(status==='purchased'?t('plusTesting.activationPending'):t('purchases.cancelled')));assert.match(html,/tier<\/dt><dd>unknown/);
  }
  const html=renderToStaticMarkup(React.createElement(view().SleepyPlusTestView,{...base,
    state:{busy:false,diagnostics,reconciliation:server,result:{status:'purchased',evidence,issue:null,reconciliation:{state:'pending',householdId:null}},serverError:false,issue:null,paymentPending:false}}));
  assert.ok(html.includes(t('purchases.sandboxVerified')));assert.ok(!html.includes(t('plusTesting.activationPending')));
});

test('EN/NO panel exposes safe operation errors and offering discovery separately from Free authority',()=>{
  const {purchaseDiagnostic}=load('src/purchases/revenueCatDiagnostics.ts');
  for(const lang of ['en','no']){const t=translate(lang),html=renderToStaticMarkup(React.createElement(view().SleepyPlusTestView,{userId:A,householdId:H,
    state:{busy:false,diagnostics:{...diagnostics,apiKeyStatus:'ios_public_key',evidence:{...evidence,status:'error',productIdentifier:null,environment:null},
      discovery:{status:'error',currentOfferingExists:true,expectedOfferingMatches:true,monthlyPackageFound:true,annualPackageFound:false,monthlyMappingValid:true,annualMappingValid:false},
      operations:[purchaseDiagnostic('customerInfo',{code:'10',message:'The network connection was lost.'}),purchaseDiagnostic('offerings',{code:'23',message:'There is an issue with your configuration.'})]},
      reconciliation:null,result:null,serverError:false,issue:'network',paymentPending:false},
    resolved:{tier:'free',isPlus:false},onAction:()=>{},translate:t}));
    for(const text of [t('plusTesting.diagnostics'),'customerInfo','offerings','23','10','$rc_monthly','$rc_annual',t('plusTesting.errorMessage'),t('purchases.network')])assert.ok(html.includes(text));
    assert.match(html,/tier<\/dt><dd>free/);assert.ok(!html.includes(A));assert.ok(!html.includes(H));
  }
});
test('reconciliation errors stay friendly but retain their own safe diagnostic operation',async()=>{
  const f=fixture({reconcile:async()=>{throw Error('Service unavailable.')}});await f.controller.run('refresh');
  const state=f.controller.snapshot();assert.equal(state.issue,'network');assert.equal(state.operationErrors[0].operation,'reconciliation');assert.equal(state.operationErrors[0].message,'Service unavailable.');
});

// Bounded activation retries (build 53).
const ctrlModel=load(path.join(path.dirname('src/purchases/purchaseTestController.ts'),'./revenueCatModel')+'.ts');
const {purchaseMessageKey}=load('src/purchases/purchaseMessages.ts');
const settle=async f=>{for(let i=0;i<200&&f.controller.snapshot().activation==='retrying';i++)await new Promise(r=>setImmediate(r));
  for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
const pendingPurchase=async()=>({status:'purchased',evidence,issue:null,reconciliation:{state:'pending',householdId:null}});
const verified={state:'verified',subscriptionState:'production',householdId:H,entitlement:{householdId:H,tier:'plus',isPlus:true,verificationState:'verified',validUntil:null}};
function retrying(reconcile,overrides={}){const delays=[];let attempts=0;
  const f=fixture({purchase:pendingPurchase,wait:async ms=>{delays.push(ms);},reconcile:async()=>{attempts++;return reconcile(attempts);},...overrides});
  return {...f,delays,attempts:()=>attempts};}
test('network failure followed by successful reconciliation activates without another purchase',async()=>{
  let purchases=0;const f=retrying(n=>{if(n<3)throw Error('offline');return verified;},{purchase:async()=>{purchases++;return pendingPurchase();}});
  await f.controller.run('monthly');await settle(f);const s=f.controller.snapshot();
  assert.deepEqual(f.delays,[2000,5000,15000]);assert.equal(s.paymentPending,false);assert.equal(s.activation,'idle');
  assert.equal(s.reconciliation.state,'verified');assert.equal(purchaseMessageKey(s.result),'purchases.statusUpdated');
  assert.equal(purchases,1,'exactly one Apple purchase');
});
test('reconciliation timeout ends in a clear final state after about two minutes, offering Refresh and Restore',async()=>{
  const f=retrying(()=>{throw Error('still down');});await f.controller.run('monthly');await settle(f);const s=f.controller.snapshot();
  assert.deepEqual(f.delays,Array.from(load('src/purchases/purchaseTestController.ts').ACTIVATION_RETRY_DELAYS_MS));assert.ok(f.delays.reduce((a,b)=>a+b)<=120000);
  assert.equal(f.attempts(),5);assert.equal(s.activation,'timedOut');assert.equal(s.paymentPending,true,'no second charge offered while it may have completed');
});
test('refresh after timeout clears pending once verified; a Free answer keeps the final may-have-completed state',async()=>{
  let answer=()=>{throw Error('down');};const f=retrying(()=>answer());await f.controller.run('monthly');await settle(f);
  answer=()=>({state:'free',householdId:null});await f.controller.run('refresh');assert.equal(f.controller.snapshot().activation,'timedOut');assert.equal(f.controller.snapshot().paymentPending,true);
  answer=()=>verified;await f.controller.run('refresh');const s=f.controller.snapshot();assert.equal(s.paymentPending,false);assert.equal(s.activation,'idle');assert.equal(s.issue,null);
});
test('ownership or sign-in answers end activation immediately and are shown; temporary errors never become conflicts',async()=>{
  for(const issue of ['ownership','authentication']){
    const f=retrying(()=>{throw new ctrlModel.PurchaseFailure(issue);});await f.controller.run('monthly');await settle(f);const s=f.controller.snapshot();
    assert.equal(f.attempts(),1);assert.equal(s.issue,issue);assert.equal(s.paymentPending,false);assert.equal(s.activation,'idle');
  }
  const g=retrying(()=>{throw new ctrlModel.PurchaseFailure('network');});await g.controller.run('monthly');await settle(g);
  assert.equal(g.attempts(),5);assert.equal(g.controller.snapshot().issue,null);assert.equal(g.controller.snapshot().activation,'timedOut');
  // Purchase result already carrying a final issue does not start retries.
  const h=retrying(()=>verified,{purchase:async()=>({status:'purchased',evidence,issue:'ownership'})});await h.controller.run('monthly');await settle(h);
  assert.equal(h.delays.length,0);assert.equal(h.controller.snapshot().paymentPending,false);assert.equal(h.controller.snapshot().issue,'ownership');
  // Refresh with an ownership answer is final too.
  const r=retrying(()=>{throw new ctrlModel.PurchaseFailure('ownership');},{wait:undefined});await r.controller.run('monthly');await r.controller.run('refresh');
  assert.equal(r.controller.snapshot().issue,'ownership');assert.equal(r.controller.snapshot().paymentPending,false);
});
test('Apple approval pending, household choice and disposal stop automatic checks',async()=>{
  const a=retrying(()=>verified,{purchase:async()=>({status:'pending',evidence,issue:null})});await a.controller.run('monthly');await settle(a);
  assert.equal(a.delays.length,0);assert.equal(a.controller.snapshot().paymentPending,true);
  const b=retrying(()=>({state:'assignmentRequired',householdId:null}));await b.controller.run('monthly');await settle(b);
  assert.equal(b.attempts(),1);assert.equal(b.controller.snapshot().activation,'idle');assert.equal(purchaseMessageKey(b.controller.snapshot().result),'purchases.assignmentRequired');
  const d=deferred();const c=retrying(()=>verified,{wait:async()=>d.promise});await c.controller.run('monthly');c.controller.dispose();d.resolve();await settle(c);
  assert.equal(c.attempts(),0,'no server call after the screen or account is gone');
});
test('sandbox outcomes: verified without access says so; approved test household says test access, never paid',()=>{
  const base={status:'purchased',evidence,issue:null};
  assert.equal(purchaseMessageKey({...base,reconciliation:server}),'purchases.sandboxVerified');
  const active={state:'verified',subscriptionState:'sandbox',householdId:H,entitlement:{householdId:H,tier:'plus',isPlus:true,verificationState:'verified',validUntil:new Date().toISOString()}};
  assert.equal(purchaseMessageKey({...base,reconciliation:active}),'purchases.sandboxTestActive');
  assert.equal(purchaseMessageKey({...base,reconciliation:verified}),'purchases.statusUpdated');
  for(const lang of ['en','no']){const t=translate(lang);
    assert.match(t('purchases.sandboxVerified'),/Sandbox/i);assert.match(t('purchases.sandboxTestActive'),/(not a paid|ikke et betalt)/);
    assert.match(t('settings.plusSandboxTest'),/(not a paid|ikke et betalt)/);assert.ok(t('settings.plusRefresh'));}
  const settings=fs.readFileSync('src/components/SleepyPlusSettings.tsx','utf8');
  assert.match(settings,/controller\.run\("refresh"\)/);assert.match(settings,/controller\.run\("restore"\)/);
  assert.match(settings,/entitlements\.sandboxTest \? "settings\.plusSandboxTest"/);
  assert.doesNotMatch(settings,/resultKey === "purchases\.sandboxVerified" \? "purchases\.statusUpdated"/,'sandbox Free result is no longer shown as a generic update');
});
