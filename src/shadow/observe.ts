import { supabase } from "../lib/supabase";
import { isSessionGenerationCurrent, registerBeforeSignOut } from "../auth/sessionLifecycle";
import { useAppStore } from "../stores/appStore";
import { bands, fit, minute, type Residual } from "./model";
import type { SleepSession } from "../analytics/types";
import type { NextSleepPrediction } from "../analytics/nextSleep";

type Snapshot = {
  baby:string; id:string; start:string; end:string; birth:string; sessions:SleepSession[];
  next:NextSleepPrediction; captured:number; generation:number; checkpoint:number;
};
const iso=(t:number)=>new Date(t).toISOString();
const prefix="sleepy:prediction:v1:";
const busy=new Set<string>();
let account="";
let pilot: { baby:string; household:string; until:number } | undefined;
let prior: { key:string; rows:Residual[] } | undefined;
let anchor: { key:string; point?:number } | undefined;
function keys(){
  return Object.keys(localStorage).filter(k=>k.startsWith(prefix));
}
function clear(){
  pilot=prior=anchor=undefined;
  account="";
  retries.clear();
  try { for(const k of keys()) localStorage.removeItem(k); } catch { /* restricted storage */ }
}
registerBeforeSignOut(async()=>clear());
supabase.auth.onAuthStateChange((_,s)=>{
  if(!s || (account && account!==s.user.id)) clear();
  account=s?.user.id??"";
  if(account) window.setTimeout(flush,0);
});

export function valid(x: Snapshot){
  const elapsed=Math.floor((x.captured-Date.parse(x.end))/minute);
  return elapsed>=0 && (x.checkpoint===0 || ([30,60,90,120].includes(x.checkpoint)&&elapsed===x.checkpoint)) &&
    isSessionGenerationCurrent(x.generation) && useAppStore.getState().currentBabyId===x.baby &&
    x.sessions.some(s=>s.id===x.id && s.startMs===Date.parse(x.start) && s.endMs===Date.parse(x.end)) &&
    !x.sessions.some(s=>s.endMs>Date.parse(x.end)) && x.next.status!=="sleeping";
}
async function authorize(baby:string){
  if(pilot?.baby===baby && pilot.until>Date.now()) return pilot.household;
  const links=await supabase.from("baby_households").select("household_id").eq("baby_id",baby);
  if(links.error) throw links.error;
  if(!links.data?.length) return "";
  const {data,error}=await supabase.from("prediction_pilot").select("household_id")
    .eq("enabled",true).in("household_id",links.data.map(link=>link.household_id))
    .order("household_id").limit(1).maybeSingle();
  if(error) throw error;
  // RLS scopes enrollment to this account; the links scope it to this baby.
  // Stable ordering also handles babies linked to multiple enrolled households.
  return data?.household_id??"";
}
async function residuals(x:Snapshot){
  const key=x.baby+x.end;
  if(prior?.key===key) return prior.rows;
  const t=Date.parse(x.end);
  const {data,error}=await supabase.from("prediction_outcomes")
    .select("wake_at,production_at,actual_at,previous_minutes,previous_nap")
    .eq("baby_id",x.baby).eq("checkpoint",0).eq("outcome_status","resolved")
    .eq("production_version","187073b77024").eq("experimental_version","conditional-f-v1")
    .lt("elapsed_seconds",60).lt("created_at",x.end).lte("outcome_updated_at",x.end)
    .gt("actual_at",iso(t-35*86400000)).lte("actual_at",x.end)
    .not("production_at","is",null).abortSignal(AbortSignal.timeout(5000));
  if(error) throw error;
  const rows:Residual[]=[];
  for(const r of data){
    const a=Date.parse(r.actual_at), wake=new Date(r.wake_at), h=new Date(a).getHours();
    if(h<6 || h>=18 || r.previous_nap==null) continue;
    rows.push({w:(a-+wake)/minute,error:(a-Date.parse(r.production_at))/minute,
      tod:wake.getHours()+wake.getMinutes()/60, duration:r.previous_minutes,nap:r.previous_nap});
  }
  if(valid(x)) prior={key,rows};
  return rows;
}
export function freeze(x:Snapshot, household:string, past:Residual[]|null, first?:number){
  const t=Date.parse(x.end), point=x.next.likelyStart;
  const row={
    household_id:household,baby_id:x.baby,source_sleep_id:x.id,source_start:x.start,wake_at:x.end,
    captured_at:iso(x.captured),checkpoint:x.checkpoint,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    production_at:point?iso(point):null,previous_minutes:(t-Date.parse(x.start))/minute,
    production_version:"187073b77024",experimental_version:"conditional-f-v1"
  };
  try{
    const {f,count,ess,regression}=fit(x.sessions,x.birth,t,x.captured,point);
    const basis=x.checkpoint===0?point:first;
    const b=basis && past ? bands(past,f,(x.captured-t)/minute,(basis-t)/minute) : null;
    const [lower50,upper50,lower80,upper80]=b?.bounds?.map(v=>iso(Math.max(x.captured,Math.round(t+v*minute))))??[];
    return {...row,previous_minutes:f.duration,previous_nap:f.nap,nap_position:f.slot,training_count:count,effective_days:ess,
      interval_anchor:basis?iso(basis):null,
      regression_at:regression?iso(regression):null,residual_count:b?.count,
      lower50,upper50,lower80,upper80,availability:!point?x.next.status:
        [regression?"ridge":"insufficient_training_or_age",!basis?"missing_anchor":!past?"history_unavailable":b?.bounds?"bands":"insufficient_residuals"].join("/")};
  }catch{return {...row,availability:"experimental_failure"};}
}

// A single local entry is either an immutable outbox item or a small receipt.
// First database insert wins across devices. No update privilege is needed.
const sending=new Set<string>();
const retries=new Map<string,number>();
function retry(key:string){
  const n=retries.get(key)??0;
  if(n>=3) return;
  retries.set(key,n+1);
  window.setTimeout(()=>void send(key).catch(()=>{}),[5000,30000,120000][n]);
}
async function send(key:string){
  if(sending.has(key)||!account) return;
  const raw=localStorage.getItem(key);
  if(!raw) return;
  let item;
  try { item=JSON.parse(raw); } catch { localStorage.removeItem(key); return; }
  if(!item || item.owner!==account || !(item.expires>Date.now())){localStorage.removeItem(key);retries.delete(key);return;}
  if(!item.row || !navigator.onLine) return;
  sending.add(key);
  try {
    const {error}=await supabase.from("prediction_observations").insert(item.row).abortSignal(AbortSignal.timeout(10000));
    if(localStorage.getItem(key)!==raw) return;
    if(!error || error.code==="23505"){
      if(error && item.row.checkpoint===0 && anchor?.key===item.row.baby_id+item.row.source_sleep_id+item.row.wake_at) anchor=undefined;
      localStorage.setItem(key,JSON.stringify({owner:item.owner,expires:item.expires}));
      retries.delete(key);
    }
    else if(error.code==="42501"){ pilot=prior=anchor=undefined; localStorage.removeItem(key); retries.delete(key); }
    else retry(key);
  } catch {retry(key);
  } finally {sending.delete(key);}
}
function flush(){
  try{for(const k of keys()) void send(k).catch(()=>{});}catch{ /* optional */ }
}
window.addEventListener("online",flush);
document.addEventListener("visibilitychange",()=>{if(!document.hidden) flush();});
export async function observe(x:Snapshot){
  if(!valid(x)) return;
  if(!account){
    const session=(await supabase.auth.getSession()).data.session;
    if(!session || !valid(x) || (account && account!==session.user.id)) return;
    account=session.user.id;
    flush();
  }
  const base=prefix+account+":"+x.baby+":"+x.id+":";
  const key=base+x.checkpoint;
  if(busy.has(key)) return;
  if(localStorage.getItem(key) && pilot?.baby===x.baby && pilot.until>Date.now()) return;
  busy.add(key);
  try{

    const owner=account;
    if(!owner||!valid(x)) return;
    const household=await authorize(x.baby);
    if(owner!==account||!valid(x)) return;
    if(pilot?.baby!==x.baby||pilot.until<=Date.now()){
      pilot={baby:x.baby,household,until:Date.now()+3600000};
      flush();
    }
    if(!household) {
      prior=anchor=undefined;
      for(const k of keys()) if(k.startsWith(prefix+owner+":"+x.baby+":")) localStorage.removeItem(k);
      return;
    }
    if(localStorage.getItem(key)) return;
    const wakeKey=x.baby+x.id+x.end;
    if(x.checkpoint===0) anchor={key:wakeKey,point:x.next.likelyStart};
    if(x.checkpoint!==0 && anchor?.key!==wakeKey){
      const saved=JSON.parse(localStorage.getItem(base+"0")??"null");
      if(saved?.owner===owner && saved.row?.wake_at===x.end){
        anchor={key:wakeKey,point:Date.parse(saved.row.production_at)};
      } else {
        try{
          const {data}=await supabase.from("prediction_observations").select("production_at")
            .eq("baby_id",x.baby).eq("source_sleep_id",x.id).eq("wake_at",x.end).eq("checkpoint",0).maybeSingle();
          if(data && owner===account && valid(x)) anchor={key:wakeKey,point:Date.parse(data.production_at)};
        }catch{ /* Point capture remains available without the interval anchor. */ }
      }
    }
    const first=anchor?.key===wakeKey?anchor.point:undefined;
    const past=first && (navigator.onLine||prior?.key===x.baby+x.end) ? await residuals(x).catch(()=>null) : null;
    if(owner!==account||!valid(x)||localStorage.getItem(key)) return;
    const row=freeze(x,household,past,first);
    localStorage.setItem(key,JSON.stringify({owner,row,expires:Date.now()+7*86400000}));
    await send(key);
  }finally{busy.delete(key);}
}
