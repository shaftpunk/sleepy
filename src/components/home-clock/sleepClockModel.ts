import type { SleepRecord } from "../../services/sleepService";
import type { DailySleepForecast, ForecastInterval } from "../../analytics/dailySleepForecast";
import { getNextSleepWindow, type NextSleepPrediction } from "../../analytics/nextSleep";
import { RECORDED_TRANSITION_RULE } from "../../analytics/sleepHistory";

const minute = 60000;
const hour = 60 * minute;
export const radius = 146;
export function localAngle(time: number) {
  const d = new Date(time);
  return ((d.getHours() % 12) * 60 + d.getMinutes() + (d.getSeconds() + d.getMilliseconds()/1000)/60)/2 - 90;
}

export function point(angle: number, r = radius) {
  return { x: 190 + r*Math.cos(angle*Math.PI/180), y: 190 + r*Math.sin(angle*Math.PI/180) };
}

// Anchor elapsed angles at local now. DST gaps consume no arc and repeated
// hours occupy distinct positions. Labels come from the instants on that scale.
export function scale(now: number) {
  const start = now - 8*hour, end = now + 4*hour;
  const angle = (t: number) => localAngle(now) + (t-now)/(2*minute);
  const ticks = [];
  const offset = new Date(start).getTimezoneOffset()*minute;
  for (let t=(Math.floor((start-offset)/(15*minute))+1)*15*minute+offset;t<=end;t+=15*minute) {
    const d = new Date(t);
    const major = d.getMinutes() === 0;
    ticks.push({t, angle:angle(t), major, label:major && d.getHours()%3===0 ? String(d.getHours()).padStart(2,"0") : null});
  }
  function arc(from: number, to: number) {
    const a=Math.max(start,from), b=Math.min(end,to);
    if (!(b>a)) return null;
    const left=point(angle(a)), right=point(angle(b)), mid=point(angle((a+b)/2));
    // Two half arcs also represent a complete circle with coincident endpoints.
    return `M${left.x} ${left.y} A146 146 0 0 1 ${mid.x} ${mid.y} A146 146 0 0 1 ${right.x} ${right.y}`;
  }
  return {start,end,angle,ticks,arc};
}

export type ClockInput = {
  now:number; babyId:string|null; rows:SleepRecord[]; latest:SleepRecord|null;
  sleeping:SleepRecord|null; next:NextSleepPrediction; daily:DailySleepForecast|null;
  current:boolean; loading:boolean;
};
export type Estimate = {id:string; onset:ForecastInterval; duration?:number; path:string|null};
export function buildClock({now,babyId,rows,latest,sleeping,next,daily,current,loading}:ClockInput) {
  const dial=scale(now);
  const records=new Map(rows.filter(r=>babyId && r.baby_id===babyId && !r.deleted_at).map(r=>[r.id,r]));
  if (latest && latest.baby_id===babyId && !latest.deleted_at) records.set(latest.id,latest);
  const active=sleeping?.baby_id===babyId && Date.parse(sleeping.starttime)<=now ? sleeping : null;
  const activeStart=active ? Date.parse(active.starttime) : now;
  const history=[...records.values()].flatMap(row=>{
    const a=Date.parse(row.starttime), b=Date.parse(row.endtime ?? "");
    const path=b<=activeStart && row.id!==active?.id && dial.arc(a,b);
    return path ? [{row,path,a,b}] : [];
  }).sort((a,b)=>a.b-b.b);
  const wake=history.at(-1)?.b;
  // The engine treats longer gaps as missing evidence, not verified wakefulness.
  const awake=!loading && current && !active && wake!=null && now-wake<=RECORDED_TRANSITION_RULE.maxGapMinutes*minute ? wake : null;
  const window=current && awake!=null && next.wakeWindow?.anchorEnd===awake ? getNextSleepWindow(next,now) : null;
  const forecast=window && window.phase!=="expired" ? window : null;
  const naps=daily && (daily.status==="ready" || daily.status==="partial") &&
    (active ? active.id===daily.activeAnchor?.id && activeStart===daily.activeAnchor.startMs : forecast && !daily.activeAnchor)
    ? daily.predictedNaps : [];
  const estimates:Estimate[]=[];
  function add(id:string,onset:ForecastInterval,duration?:number) {
    const {earliestMs:a,typicalMs:t,latestMs:b}=onset;
    if (!(a<=t && t<=b && b>now)) return;
    const length=duration && duration>0 && t>=now ? duration : undefined;
    const path=length ? dial.arc(t,t+length*minute) : dial.arc(Math.max(a,now),b);
    estimates.push({id,onset,duration:length,path});
  }
  const target=next.peak?.peakTime ?? next.likelyStart;
  if (forecast) {
    const {opensAt,expiresAt}=forecast;
    add("next",{earliestMs:opensAt,latestMs:expiresAt,typicalMs:target ?? opensAt},
      target ? naps.find(n=>n.isNext)?.durationMinutes?.typicalMin : undefined);
  }
  for (const n of naps) if (!n.isNext && n.onset.earliestMs>=now &&
    n.onset.typicalMs>(estimates.at(-1)?.onset.typicalMs ?? now)) add(n.id,n.onset,n.durationMinutes?.typicalMin);
  return {dial,history,active,activeStart,awake,forecast,window,estimates,target:forecast && target && target>now ? target : null};
}
