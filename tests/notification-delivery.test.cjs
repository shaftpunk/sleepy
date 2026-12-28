// Offline fixture runner. Use node --test --test-name-pattern="feeding" tests/notification-delivery.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const { householdDatabase, asUser, uuid } = require("./helpers/household-database.cjs");
const read = path => fs.readFileSync(path, "utf8");
const languages = ["no","en","da","sv","fi","de","es","fr","it","pl"];

for (const kind of ["family","sleep","feeding","test"]) {
  test(kind + " selects the recipient's private copy in every locale", async () => {
    const { privateNotification } = await import("../supabase/functions/_shared/privateNotification.ts");
    const data = languages.map((language, i) => ({ user_id: String(i), language }));
    const notice = id => privateNotification(kind, data.find(r=>r.user_id===id)?.language);
    const bodies = data.map(({user_id,language}) => {
      const n = notice(user_id);
      assert.equal(n.title, "Sleepy");
      assert.equal(n.url, kind === "family" ? "/settings/family" : kind === "sleep" ? "/log" : "/");
      assert.ok(n.body && !n.body.includes(" / "));
      assert.match(read("src/i18n/" + language + ".ts"), /onsetReminder:\s*\{[^}]*body:\s*"[^"]+"/);
      return n.body;
    });
    // Swedish and Norwegian share the same reminder.
    assert.equal(new Set(bodies).size, kind === "feeding" ? 9 : 10);
    assert.deepEqual(notice("unknown"), notice("1"));
  });
}

test("language rows isolate recipients and reject unsupported locales", {skip: !process.env.SLEEPY_TEST_PGLITE}, async () => {
  const db = await householdDatabase();
  try {
    const a = uuid(451), b = uuid(452);
    await db.exec(read("supabase/proposed/20261224120000_notification_languages.sql"));
    await db.exec("insert into auth.users(id) values ('"+a+"'),('"+b+"')");
    await asUser(db,a);
    await db.exec("insert into notification_languages values ('"+a+"','no')");
    await assert.rejects(db.exec("update notification_languages set language='xx'"));
    await asUser(db,b);
    assert.equal((await db.query("select * from notification_languages")).rows.length, 0);
    await assert.rejects(db.exec("insert into notification_languages values ('"+a+"','en')"));
    await asUser(db,null,"service_role");
    assert.equal((await db.query("select language from notification_languages")).rows[0].language,"no");
  } finally { await db.close(); }
});

test("feeding sends once per route at the threshold and skips the next tick", async () => {
  const setting = { id:"s", user_id:"u", baby_id:"b", feeding_reminder_minutes:60 };
  let now = 3599999;
  const sent = [];
  const db = {
    rpc: async (name, p) => name === "claim_notification_previews" ? { data: [{
      event_previews:true,recipient:p.p_users[0],locale:"no",devices:[{installation_id:"i",device_token:"u"}],browsers:[{endpoint:"fixture"}]
    }] } : ({data:name==="feeding_reminder_member" && p.p_user==="u" && p.p_baby==="b"}),
    from(table) {
      const rows = {notification_settings:[setting],feed:[{id:"f",endtime: new Date(0).toISOString()}],
        push_subscriptions:[{endpoint:"fixture"}],notification_languages:[{user_id:"u",language:"no"}]};
      return {data:rows[table],select(){return this},not(){return this},is(){return this},order(){return this},
        in(){return this},limit(){return this},update(v){Object.assign(setting,v);return this},
        eq(k,v){if(k==="baby_id") assert.equal(v,"b"); if(k==="user_id") assert.equal(v,"u");return this}};
    }
  };
  const deps = {
    "../_shared/reminderAuth.ts":{reminderAuthorized:()=>true},
    "../_shared/nativePush.ts":await transport(async (id,n)=>{assert.equal(id,"u");sent.push(n);return 200},
      async (_,p)=>{sent.unshift(JSON.parse(p));return {statusCode:201}}),
    "npm:web-push@3.6.7":{default:{setVapidDetails(){},sendNotification:async (_,p)=>sent.push(JSON.parse(p))}},
    "npm:@supabase/supabase-js@2.57.4":{createClient:()=>db}
  };
  const out = {};
  require("node:vm").runInNewContext(ts.transpileModule(read("supabase/functions/check-feeding-reminders/index.ts"),{
    compilerOptions:{esModuleInterop:false,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText,{exports:out,Response,Date:class extends Date {static now(){return now}},
    require:id=>deps[id],Deno:{env:{get:()=>"fixture"}}});
  for (const count of [0,2,2]) {
    assert.equal((await out.default.fetch({})).status,200);
    assert.equal(sent.length,count);
    now++;
  }
  assert.equal(sent[0].title,"🍼 Tid for mat");
  assert.equal(sent[1].body,sent[0].body);
  assert.equal(sent[0].icon,"/icons/icon-192.png");
  assert.equal(setting.last_feeding_notification_for,"f");
});

for (const kind of ["family", "sleep"]) {
  test(kind + " APNs fan-out uses each token owner's locale", async () => {
    const { privateNotification } = await import("../supabase/functions/_shared/privateNotification.ts");
    const sent = new Map();
    const db = {rpc:async ()=>({data:["de","fr"].map((locale,i)=>({recipient:String(i),locale,browsers:[],
      devices:[{device_token:"device"+(i+1),installation_id:String(i)}]}))})};
    const out = await transport(async (token,n)=>{sent.set(token,n);return 200});
    const result = await out.dispatch(db,["0","1"],"event",kind);
    assert.equal(result.delivered,2);
    assert.deepEqual(sent.get("device1"),privateNotification(kind,"de"));
    assert.deepEqual(sent.get("device2"),privateNotification(kind,"fr"));
    assert.notEqual(sent.get("device1").body,sent.get("device2").body);
  });
}

async function transport(sendApns,sendNotification) {
  const out = {};
  const deps = {"./privateNotification.ts":await import("../supabase/functions/_shared/privateNotification.ts"),
    "./reminderAuth.ts":{allowedPushEndpoint:()=>true},"./apns.ts":{sendApns},
    "npm:web-push@3.6.7":{default:{sendNotification}}};
  require("node:vm").runInNewContext(ts.transpileModule(read("supabase/functions/_shared/nativePush.ts"),{
    compilerOptions:{esModuleInterop:false,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText,{exports:out,require:id=>deps[id],Deno:{env:{get:()=>"fixture"}}});
  return out;
}

for (const status of [200,410,"timeout"]) test("paired native "+status+" keeps independent devices", async ()=>{
  const calls = [], mutations=[];
  const t = await transport(async ()=>{calls.push("ios");if(status==="timeout")throw Error();return status},
    async ({endpoint})=>{calls.push(endpoint);if(endpoint==="gone")throw {statusCode:410};return {statusCode:201}});
  const db={from(table){mutations.push(table);return {delete(){return this},update(){return this},eq(){return this}}}};
  await t.deliver(db,{recipient:"a",devices:[{installation_id:"i"}],browsers:[
    {endpoint:"pwa",paired:"i"},{endpoint:"desktop"},{endpoint:"desktop"},{endpoint:"gone"}]}, {});
  assert.deepEqual(calls,status===410?["ios","pwa","desktop","gone"]:["ios","desktop","gone"]);
  assert.deepEqual(mutations,status===410?["native_push_tokens","push_subscriptions"]:["push_subscriptions"]);
});

test("one-time same-account pairing, claims, quota and expiration", {skip:!process.env.SLEEPY_TEST_PGLITE}, async ()=>{
  const db=await householdDatabase();
  try {
    const a=uuid(481),b=uuid(482),i=uuid(483);
    await db.exec("insert into auth.users(id) values ('"+a+"'),('"+b+"'); create table public.push_subscriptions(id int,user_id uuid,endpoint text,p256dh text,auth text)");
    await db.exec(read("supabase/migrations/20261110120000_native_push_tokens.sql"));
    for(const file of ["120000_notification_languages","121000_notification_delivery","122000_notification_lab"])
      await db.exec(read("supabase/proposed/20261224"+file+".sql"));
    await db.exec(read("supabase/proposed/20261228120000_event_previews.sql"));
    await db.exec("insert into public.push_subscriptions values(1,'"+a+"','one','p','k'),(2,'"+b+"','two','p','k');"+
      "insert into native_push_tokens(installation_id,installation_key_hash,user_id,revision,enabled,device_token) values ('"+i+"',encode(sha256(convert_to('proof','UTF8')),'hex'),'"+a+"',1,true,'fixture')");
    await asUser(db,a);
    const code=(await db.query("select public.notification_link($1,'proof') as code",[i])).rows[0].code;
    const pair=async endpoint=>(await db.query("select public.notification_pair($1,$2) ok",[endpoint,code])).rows[0].ok;
    await asUser(db,b);
    assert.equal(await pair("two"),false);
    await asUser(db,a);
    assert.equal(await pair("one"),true);
    assert.equal(await pair("one"),false);
    await db.query("insert into notification_languages(user_id,language,event_previews) values($1,'no',true)",[a]);
    const claim=()=>db.query("select * from public.claim_notification_previews(array[$1,$2]::uuid[],'event')",[a,b]);
    await assert.rejects(claim());
    await assert.rejects(db.query("select public.reserve_notification_test($1,$2)",[a,i]));
    await asUser(db,null,"service_role");
    const {rows}=await claim();
    assert.equal(rows.length,2);
    assert.equal(rows.find(r=>r.recipient===a).event_previews,true);
    assert.equal(rows.find(r=>r.recipient===b).event_previews,false);
    assert.equal(rows.find(r=>r.recipient===a).browsers[0].paired,i);
    assert.equal(rows.find(r=>r.recipient===b).devices.length,0);
    assert.equal((await claim()).rows.length,0);
    const reminder=async ()=>(await db.query("select * from public.claim_notification_previews(array[$1]::uuid[],'feeding:fixture')",[a])).rows;
    for(let attempt=1;attempt<=3;attempt++) {
      assert.equal((await reminder()).length,1);
      await db.query("select public.retry_rejected_reminder($1,'feeding:fixture')",[a]);
      assert.equal((await reminder()).length,0);
      await db.exec("reset role; update private.notification_claims set retry_after=now() where retry_after is not null; set role service_role");
    }
    assert.equal((await reminder()).length,0);
    const reserve=async id=>(await db.query("select public.reserve_notification_test($1,$2) ok",[a,id])).rows[0].ok;
    assert.equal(await reserve(i),true);
    assert.equal(await reserve(b),false);
    await db.exec("reset role; update private.notification_claims set claimed=now()-interval '31 days'; delete from push_subscriptions where id=1");
    assert.equal((await db.query("select * from private.notification_pairs")).rows.length,0);
    assert.equal((await claim()).rows.length,2);
  } finally { await db.close(); }
});

test("temporary lab fails closed and only dispatches one current account installation", async ()=>{
  const out={}, deliveries=[];
  const flags={NOTIFICATION_LAB_INSTALLATION:"mine",NOTIFICATION_LAB_IOS_SESSION:"phone",
    NOTIFICATION_LAB_WEB_SESSION:"browser",NOTIFICATION_LAB_UNTIL:"2099-01-01",NOTIFICATION_LAB_USERS:"authorized"};
  const user={id:"authorized",app_metadata:{notification_tester:true}};
  const db={auth:{getClaims:async session_id=>({data:{claims:{sub:user.id,session_id}}}),
    getUser:async()=>({data:{user}})},rpc:async()=>({data:true}),from(table){
    const filters={};
    return { select(){return this},eq(key,value){
      filters[key]=value;
      if(table==="push_subscriptions") return {data:value==="authorized"?[{endpoint:"fixture-web"}]:[]};
      return this;
    }, maybeSingle(){
      if(table==="notification_languages") return {data:{language:"de"}};
      return {data:filters.user_id==="authorized" && filters.installation_id==="mine" ?
        {installation_id:"mine",device_token:"fixture",revision:1}:null};
    }};
  }};
  const deps={"npm:@supabase/supabase-js@2.57.4":{createClient:()=>db},"npm:web-push@3.6.7":{default:{setVapidDetails(){}}},
    "../_shared/privateNotification.ts":await import("../supabase/functions/_shared/privateNotification.ts"),
    "../_shared/nativePush.ts":{deliver:async (_,r,n)=>{deliveries.push({r,n});return {sent:1}}}};
  require("node:vm").runInNewContext(ts.transpileModule(read("supabase/functions/notification-lab/index.ts"),{
    compilerOptions:{esModuleInterop:false,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText,{exports:out,require:id=>deps[id],Deno:{env:{get:k=>flags[k]}},Response,TextEncoder,crypto});
  const run=(extra={},session=extra.channel==="web"?"browser":"phone")=>out.default.fetch(new Request("https://example.invalid",{method:"POST",headers:{Authorization:"Bearer "+session},body:JSON.stringify({
    type:"family",channel:"apns",eventId:crypto.randomUUID(),installationId:"mine",...extra
  })}));
  assert.equal((await run({check:true},"second-phone")).status,403);
  assert.equal((await run({channel:"local"},"browser")).status,403);
  assert.equal((await run({channel:"web"},"phone")).status,403);
  assert.equal((await run({channel:"web",endpointHash:"unapproved"})).status,403);
  flags.NOTIFICATION_LAB_USERS="";
  assert.equal((await run()).status,403);
  flags.NOTIFICATION_LAB_USERS="authorized";
  user.app_metadata.notification_tester=false;
  assert.equal((await run()).status,403);
  user.app_metadata.notification_tester=true;
  assert.equal((await run({installationId:"other"})).status,409);
  assert.equal((await run({type:"other"})).status,400);
  assert.equal((await run({channel:"local",type:"onset"})).status,200);
  assert.equal(deliveries.length,0);
  const response=await run({user_id:"other",body:"untrusted",url:"https://example.invalid"});
  assert.equal(response.status,200);
  assert.equal(deliveries.length,1);
  assert.equal(deliveries[0].r.recipient,"authorized");
  assert.equal(deliveries[0].r.devices.length,1);
  assert.equal(deliveries[0].n.title,"Sleepy · APNS · "+deliveries[0].n.eventId.slice(0,8));
  assert.equal(deliveries[0].n.body,"Neue Familiennachricht");
  assert.doesNotMatch(await response.text(),/untrusted|fixture|authorized/);
  const endpointHash=require("node:crypto").createHash("sha256").update("fixture-web").digest("hex");
  flags.NOTIFICATION_LAB_WEB_HASH="unowned";
  assert.equal((await run({channel:"web",endpointHash:"unowned"})).status,409);
  flags.NOTIFICATION_LAB_WEB_HASH=endpointHash;
  const ids=new Set();
  for (const type of ["feeding","sleep-start","sleep-end","family","test"]) {
    for (const channel of ["apns","web","local"]) {
      const previous=deliveries.length;
      const result=await run({type,channel,endpointHash});
      assert.equal(result.status,200);
      const info=await result.json();
      assert.equal(info.title,"Sleepy · "+channel.toUpperCase()+" · "+info.eventId.slice(0,8));
      assert.equal(info.language,"de");
      assert.equal(info.type,type);
      assert.equal(ids.has(info.eventId),false);
      ids.add(info.eventId);
      assert.equal(deliveries.length,previous+(channel==="local"?0:1));
      if(channel!=="local") {
        const {r,n}=deliveries.at(-1);
        assert.equal(r.devices.length,channel==="apns"?1:0);
        assert.equal(r.browsers.length,channel==="web"?1:0);
        assert.equal(n.eventId,info.eventId);
      }
    }
  }
  flags.NOTIFICATION_LAB_USERS="self-only";
  assert.equal((await run({check:true})).status,403);
  user.app_metadata.notification_test_until=flags.NOTIFICATION_LAB_UNTIL;
  assert.equal((await run({check:true},"other-login")).status,200);
  const before=deliveries.length;
  assert.equal((await run({installationId:"other",user_id:"other"})).status,409);
  assert.equal((await run({channel:"web",endpointHash:"another-owner"})).status,409);
  assert.equal(deliveries.length,before);
  assert.equal((await run({user_id:"other",body:"override"},"other-login")).status,200);
  assert.equal(deliveries.at(-1).r.recipient,"authorized");
  assert.equal(deliveries.at(-1).r.devices.length,1);
  assert.equal((await run({channel:"web",endpointHash},"browser")).status,200);
  user.app_metadata.notification_test_until="stale";
  assert.equal((await run({check:true})).status,403);
  flags.NOTIFICATION_LAB_UNTIL="2001-01-01";
  assert.equal((await run()).status,403);
});

test("same-owner APNs recovery preserves paired delivery and blocks stale or foreign writes",
  {skip:!process.env.SLEEPY_TEST_PGLITE,timeout:20000},async()=>{
  const db=await householdDatabase();
  try {
    const a=uuid(501),b=uuid(502),old=uuid(503),fresh=uuid(504),other=uuid(505);
    const token="a".repeat(64), key="c".repeat(64);
    await db.exec("insert into auth.users(id) values ('"+a+"'),('"+b+"'); create table public.push_subscriptions(id int,user_id uuid,endpoint text,p256dh text,auth text)");
    for(const p of ["migrations/20261110120000_native_push_tokens","proposed/20261224120000_notification_languages","proposed/20261224121000_notification_delivery"])
      await db.exec(read("supabase/"+p+".sql"));
    const reg=async (id,rev,t=token,k=key)=>(await db.query("select public.set_native_push_registration($1,$2,$3,$4,$5) ok",[id,k,rev,t,t!==null])).rows[0].ok;
    await asUser(db,a);
    assert.equal(await reg(old,1),true);
    assert.equal(await reg(other,1,"b".repeat(64)),true);
    assert.equal(await reg(fresh,1,null),true);
    await assert.rejects(reg(fresh,2),/native_push_tokens_address_key/);
    await db.exec("reset role");
    await db.query("insert into private.notification_pairs values($1,sha256('web'),$2)",[a,old]);
    await db.exec(read("supabase/proposed/20261224123000_native_push_rebind.sql"));
    await asUser(db,b);
    await assert.rejects(reg(uuid(506),1),/Registration unavailable/);
    await asUser(db,a);
    await assert.rejects(reg(fresh,3,token,"f".repeat(64)),/Invalid installation credential/);
    assert.equal(await reg(fresh,1),false);
    assert.equal(await reg(fresh,4,token.toUpperCase()),true);
    assert.equal(await reg(old,99),false);
    assert.equal(await reg(old,100,null),false);
    assert.equal(await reg(fresh,5),true);
    const rows=(await db.query("select installation_id from public.native_push_tokens where enabled")).rows;
    assert.deepEqual(rows.map(r=>r.installation_id).sort(),[fresh,other].sort());
    await db.exec("reset role");
    assert.equal((await db.query("select native_id from private.notification_pairs")).rows[0].native_id,fresh);
    await db.exec("set role anon");
    await assert.rejects(reg(fresh,6),/permission denied/);
  } finally { await db.close(); }
});

test("only explicit recipient opt-in reveals fixed event types", async () => {
  const {eventNotification,privateNotification}=await import("../supabase/functions/_shared/privateNotification.ts");
  for(const lang of ["no","en"]) for(const [kind,event,emoji] of [
    ["sleep","sleep:secret:started","😴"],["sleep","sleep:secret:ended","☀️"],
    ["feeding","feeding:secret","🍼"],["family","family:secret","👨"]]){
    const base=privateNotification(kind,lang);
    for(const enabled of [false,undefined,"true",1]) assert.deepEqual(eventNotification(kind,lang,enabled,event),base);
    const n=eventNotification(kind,lang,true,event);
    assert.ok(n.title.startsWith(emoji) && n.body!==base.body && n.url===base.url);
    assert.ok(!JSON.stringify(n).includes("secret"));
  }
  assert.deepEqual(eventNotification("sleep","no",true,"bad"),privateNotification("sleep","no"));
});
