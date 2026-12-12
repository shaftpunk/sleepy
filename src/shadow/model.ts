import type { SleepSession } from "../analytics/types";
import { completedLocalDays, recordedIntervals, recordedTransitionCheck } from "../analytics/sleepHistory";
import { sequenceContext, sequenceSimilarity } from "../analytics/sleepSequence";
import { dayKeyOf, minutesSinceLocalMidnight } from "../analytics/time";
import { computeWakeWindows } from "../analytics/wakeWindows";
import { ageInDays } from "../analytics/localDate";

export const minute = 60000;
const D = 1440 * minute;
const day = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / D;
};
function quantile(values: number[], p = .5) {
  const b = values.slice().sort((x,y) => x-y), i = (b.length-1)*p;
  return b[Math.floor(i)] + i%1 * (b[Math.ceil(i)]-b[Math.floor(i)]);
}
type Interval = { startMs: number; endMs: number; durationMin?:number; napDay?:number; endHour?:number };
const duration = (x: Interval) => x.durationMin ?? (x.endMs-x.startMs)/minute;
export function feature(history: Interval[], birth: string) {
  const s = history.at(-1)!, n = new Date(s.endMs), tod = n.getHours()+n.getMinutes()/60;
  const todayKey=day(s.endMs);
  const today = history.filter(x => (x.napDay ?? (new Date(x.startMs).getHours()>=6?day(x.startMs):-1))===todayKey && duration(x)<180);
  const comparable = history.slice(0,-1).filter(x => x.endMs>s.endMs-21*D &&
    Math.abs((x.endHour??new Date(x.endMs).getHours())-tod)<3 && duration(x)<180);
  return { duration: duration(s), nap: today.includes(s), slot: Math.min(4,today.length+1), tod,
    prior: history.length>1 ? (s.startMs-history.at(-2)!.endMs)/minute : 0,
    total: today.reduce((a,x)=>a+duration(x),0), relative: duration(s)/(quantile(comparable.map(duration))||60),
    age: (day(s.endMs)-Date.parse(birth)/D)/7 };
}
type Features = ReturnType<typeof feature>;
type Training = { f: Features; w: number };
function vector(x: Features) {
  return [1, Math.log1p(x.duration), x.prior/120, x.tod/12, x.slot/4,
    Math.log1p(x.relative), x.total/180, x.age/16];
}
// Conditional F, fixed ridge penalty and intercept. Keep operation order for parity.
export function ridge(train: Training[], f: Features) {
  const v=vector(f), p=v.length;
  const a=Array.from({length:p},(_,i)=>Array.from<number>({length:p+1}).map((_,j)=>j===i?(i?20:.001):0 as number));
  for(const x of train){
    const z=vector(x.f);
    for(let i=0;i<p;i++){
      for(let j=0;j<p;j++) a[i][j]+=z[i]*z[j];
      a[i][p]+=z[i]*x.w;
    }
  }
  for(let i=0;i<p;i++){
    const d=a[i][i];
    for(let j=i;j<=p;j++) a[i][j]/=d;
    for(let k=0;k<p;k++) if(k!==i){
      const m=a[k][i];
      for(let j=i;j<=p;j++) a[k][j]-=m*a[i][j];
    }
  }
  return Math.max(15,Math.min(300,v.reduce((s,x,i)=>s+x*a[i][p],0)));
}

// Kish effective sample size over weighted local days in production's cohort.
function effective(sessions: SleepSession[], t: number, birth: string, now: number) {
  const intervals=recordedIntervals(sessions,now);
  const context=sequenceContext(intervals);
  const byEnd=new Map(intervals.map((x,i)=>[x.endMs,context[i]]));
  const calendar=new Map(completedLocalDays(t,21,ageInDays(birth,t)).map(x=>[x.localDate,x.weight]));
  const valid=recordedTransitionCheck(intervals,sessions,now);
  const weights=new Map<string,number>();
  const merged=intervals.map((x,i)=>({...x,id:String(i),durationMin:duration(x),rate:null,note:null,sleepTypeRaw:"sleep"}));
  for(const w of computeWakeWindows(merged).windows){
    const key=dayKeyOf(w.endTs), weight=calendar.get(key);
    const d=Math.abs(minutesSinceLocalMidnight(w.startTs)-minutesSinceLocalMidnight(t)), distance=Math.min(d,1440-d);
    if(!weight || w.minutes<15 || distance>180 || !valid(w.startTs,w.endTs)) continue;
    const similarity=sequenceSimilarity(context.at(-1)!,byEnd.get(w.startTs)!);
    weights.set(key,(weights.get(key)??0)+weight*(1-distance/240)*similarity);
  }
  const a=[...weights.values()];
  return a.reduce((s,x)=>s+x,0)**2/a.reduce((s,x)=>s+x*x,0)||0;
}
export function fit(sessions: SleepSession[], birth: string, t: number, now: number, point?: number) {
  const durations=new Map(sessions.map(x=>[x.startMs+":"+x.endMs,x.durationMin]));
  const history=recordedIntervals(sessions,t).filter(x=>x.endMs>t-35*D)
    .map(x=>({...x,durationMin:durations.get(x.startMs+":"+x.endMs)??Math.round(duration(x)),
      napDay:new Date(x.startMs).getHours()>=6?day(x.startMs):-1,endHour:new Date(x.endMs).getHours()}));
  if(history.at(-1)?.endMs!==t) throw Error("anchor");
  const f=feature(history,birth), train: Training[]=[];
  for(let i=0;i<history.length-1;i++) {
    train.push({f:feature(history.slice(0,i+1),birth),w:(history[i+1].startMs-history[i].endMs)/minute});
  }
  const ready=Number.isFinite(f.age)&&train.length>=40;
  return {f, count:train.length, ess:effective(sessions,t,birth,now),
    regression: point && ready ? t+ridge(train,f)*minute : null};
}
export type Residual = { w:number; error:number; tod:number; duration:number; nap:boolean };
const bucket=(x: Pick<Residual,"nap"|"duration">)=>!x.nap?0:x.duration<30?1:x.duration<60?2:3;
export function bands(past:Residual[], f:Features, elapsed:number, point:number) {
  const pool=past.filter(x=>x.w>elapsed);
  const similar=pool.filter(x=>bucket(x)===bucket(f)&&Math.abs(x.tod-f.tod)<4);
  const values=(similar.length>=25?similar:pool).map(x=>x.error);
  function interval(c:number) {
    const a=(1-c)/2, lo=Math.max(elapsed,point+quantile(values,a));
    return [lo,Math.max(lo,point+quantile(values,1-a))];
  }
  return {count:values.length, bounds:values.length<25?null:[...interval(.5),...interval(.8)]};
}
