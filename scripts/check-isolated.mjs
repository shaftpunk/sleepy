// Node 24. Only synthetic accounts on the marked test project. No service key.
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { testBackend } from "./test-backend.mts";

let phase = "backend marker";
function check(ok) { if (!ok) throw new Error(); }
async function allowed(query) {
  const { data, error } = await query;
  check(!error);
  return data;
}
async function denied(query, code = "42501") {
  const { error } = await query;
  check(error?.code === code);
}
async function run() {
  const {url,key} = await testBackend(process.env);
  const client = () => createClient(url,key,{
    auth: {persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{ fetch:async(input, init)=>{
      const target = new URL(input instanceof Request ? input.url : input);
      check(target.origin === url);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      if (!["GET","HEAD"].includes(method.toUpperCase())) {
        const verified = await testBackend(process.env);
        check(verified.url === url && verified.key === key);
      }
      return fetch(input,{...init,redirect:"error",signal:AbortSignal.timeout(15000)});
    } },
  });
  async function login(role) {
    phase = "sign in " + role;
    const api = client();
    const password = process.env["SLEEPY_PASSWORD_"+role.toUpperCase()];
    check(password);
    const {user,session} = await allowed(api.auth.signInWithPassword({email:"sleepy-"+role+"@example.com",password}));
    check(user && session);
    return {api,id:user.id};
  }
  const {api:a} = await login("a");
  const {api:b} = await login("b");
  const {api:c} = await login("care");
  const {api:v,id:viewer} = await login("view");
  const {api:guest,id:guestId} = await login("guest");
  phase = "household and baby isolation";
  const rows = (api,table) => allowed(api.from(table).select("*"));
  const [first] = await rows(a,"households");
  const [second] = await rows(b,"households");
  check(first.name==="Synthetic A" && second.name==="Synthetic B" && first.id!==second.id);
  const h=first.id;
  const babies=await rows(a,"babies");
  const child=babies.find(x=>x.name==="Clover").id;
  const [sage]=await rows(b,"babies");
  check(babies.length===2 && sage.name==="Sage");
  const scope=async(api,table,column,value)=>allowed(api.from(table).select("*").eq(column,value));
  for(const [table,column,value] of [["households","id",h],["household_members","household_id",h],
    ["baby_households","household_id",h],["babies","id",child], ...["sleep","sleep_sound_events","diaper_changes",
    "settling_attempts","sleep_breaks","short_wakes"].map(t=>[t,"baby_id",child])]){
    check((await scope(a,table,column,value)).length>0);
    check(!(await scope(b,table,column,value)).length);
  }
  check(!(await scope(a,"sleep","baby_id",sage.id)).length);
  phase="export query and roles";
  const exported=api=>allowed(api.from("sleep").select("*").eq("baby_id",child).is("deleted_at",null)
    .order("starttime").order("id").range(0,999));
  const sleeps=await exported(c);
  check(sleeps.length>=65 && sleeps.every(s=>s.baby_id===child));
  check((await exported(v)).length===sleeps.length && !(await exported(b)).length);
  const diaper={baby_id:child,type:"wet"};
  await denied(v.from("diaper_changes").insert(diaper));
  await denied(b.from("diaper_changes").insert(diaper));
  await allowed(c.from("diaper_changes").insert(diaper));
  await denied(v.from("sleep").insert({baby_id:child,starttime:new Date().toISOString(),sleep_type:"sleep",
    created_by_user_id:viewer,updated_by_user_id:viewer}));
  await denied(v.rpc("settle",{p_baby:child,p_id:randomUUID(),p_action:"start",p_at:new Date().toISOString(),
    p_revision:randomUUID(),p_expected:null,p_owner:viewer}));
  const [gap]=await scope(c,"short_wakes","baby_id",child);
  await denied(v.rpc("confirm_break",{child,current_id:gap.sleep_id,prior_id:gap.previous_id,
    answer:true,expected:gap.revision,token:randomUUID(),actor:viewer}));
  await denied(v.from("sleep_sound_events").insert({baby_id:child,sleep_id:sleeps[0].id,
    started_at:sleeps[0].starttime,ended_at:sleeps[0].endtime,avg_level:0.2,max_level:0.5}));
  phase="entitlements and pilot";
  const tier=(api,id)=>api.rpc("resolve_household_entitlements",{p_household_id:id});
  check((await allowed(tier(c,h))).tier==="plus" && (await allowed(tier(b,second.id))).tier==="free");
  await denied(tier(b,h));
  await denied(a.rpc("prediction_report"));
  check((await scope(a,"prediction_pilot","household_id",h)).length===1);
  for(const api of [v,b]) check(!(await rows(api,"prediction_pilot")).length);
  await denied(b.from("prediction_pilot").insert({household_id:second.id,enabled:true}));
  const s=sleeps[0];
  const observation={household_id:h,baby_id:child,source_sleep_id:s.id,source_start:s.starttime,
    wake_at:s.endtime,captured_at:s.endtime,checkpoint:0,timezone:"Europe/Oslo",previous_minutes:Math.round((Date.parse(s.endtime)-Date.parse(s.starttime))/60000),
    availability:"synthetic",production_version:"fixture",experimental_version:"fixture"};
  await denied(v.from("prediction_observations").insert(observation));
  if(!(await scope(a,"prediction_observations","source_sleep_id",s.id)).length)
    await allowed(a.from("prediction_observations").insert(observation));
  check((await scope(c,"prediction_observations","source_sleep_id",s.id)).length===1);
  check(!(await scope(b,"prediction_observations","source_sleep_id",s.id)).length);
  await denied(c.from("prediction_observations").update({availability:"synthetic"}).eq("source_sleep_id",s.id));
  phase="invitation and revocation";
  const invite={p_household_id:h,p_role:"caregiver",p_expires_hours:24};
  await denied(c.rpc("create_household_invitation",invite),"P0001");
  await denied(guest.from("household_members").insert({household_id:h,user_id:guestId,role:"owner"}));
  if(!(await scope(guest,"households","id",h)).length){
    const {token}=await allowed(a.rpc("create_household_invitation",invite));
    await allowed(guest.rpc("accept_household_invitation",{p_token:token}));
    await denied(b.rpc("accept_household_invitation",{p_token:token}),"P0001");
  }
  check((await exported(guest)).length>0);
  console.log("Revoke the disposable guest now using the test-only SQL in the runbook. Waiting up to five minutes.");
  for(let i=0;i<60;i++){
    await new Promise(resolve=>setTimeout(resolve,5000));
    if(!(await scope(guest,"households","id",h)).length){
      check(!(await exported(guest)).length);
      await denied(tier(guest,h));
      await denied(guest.from("diaper_changes").insert(diaper));
      console.log("PASS: authenticated isolated API checks including same-session revocation.");
      return;
    }
  }
  throw new Error();
}
run().catch(()=>{console.error("STOP: isolated verification failed at "+phase);process.exitCode=1});
