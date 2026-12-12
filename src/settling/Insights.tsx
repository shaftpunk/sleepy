import { memo, useEffect, useState } from "react";
import { useTranslation } from "../i18n";
import { supabase } from "../lib/supabase";
import { getSleepsOverlappingPeriod, type SleepRecord } from "../services/sleepService";
import { minutes, summarize, type Attempt } from "./attempt";

type History = { rows: Attempt[]; sleeps: SleepRecord[] };
function median(values:number[]) {
  const sorted = [...values].sort((a,b)=>a-b);
  const middle = Math.floor(sorted.length/2);
  return (sorted[middle] + sorted[Math.floor((sorted.length-1)/2)])/2;
}
function daytime(start:string) {
  const hour = new Date(start).getHours();
  return hour >= 6 && hour < 18;
}

export default memo(function SettlingInsights({ babyId }: { babyId:string }) {
  const { t, locale } = useTranslation();
  const duration = (n:number) => t("settling.minutes",{value:n > 0 && n < 1 ? "<1" : Math.round(n)});
  const [days,setDays] = useState(14);
  const [history,setHistory] = useState<History | null | "unavailable">();
  useEffect(()=>{
    let disposed=false;
    async function load() {
      const now = new Date(), start = new Date(now);
      start.setHours(0,0,0,0);
      start.setDate(start.getDate()-59);
      const {data,error} = await supabase.from("settling_attempts")
        .select("id,revision,status,started_at,ended_at,sleep_id,source_id")
        .eq("baby_id",babyId).gte("started_at",start.toISOString()).order("started_at");
      if(error?.code === "PGRST205" || error?.code === "42P01") {
        if (!disposed) setHistory("unavailable");
        return;
      }
      if(error || !data || data.length>=1000) throw Error("History unavailable");
      const sleeps = data.length ? await getSleepsOverlappingPeriod(babyId,start.toISOString(),now.toISOString()) : [];
      if(!disposed) setHistory({rows:data as Attempt[],sleeps});
    }
    void load().catch(()=>{ if(!disposed) setHistory(null); });
    return ()=>{disposed=true;};
  },[babyId]);
  const [today] = useState(()=>new Date());
  if(history === "unavailable") return null;
  if(!history) return <p role="status">{t(history===null?"log.loadError":"common.loading")}</p>;
  const since = new Date(today);
  since.setHours(0,0,0,0);
  since.setDate(since.getDate()+1-days);
  const rows = history.rows.filter(a=>Date.parse(a.started_at)>=+since);
  const success = rows.filter(a=>a.status==="success");
  const missing = rows.filter(a=>a.status==="invalid").length;
  const summary = summarize(rows);
  const ongoing = rows.some(a=>a.status==="active");
  const naps = new Map<number,number[]>(), day:number[]=[], night:number[]=[];
  for(const row of success) {
    const sleep=history.sleeps.find(s=>s.id===row.sleep_id);
    if(!sleep?.endtime) continue;
    const value=minutes(row)!;
    const start=new Date(sleep.starttime);
    if(daytime(sleep.starttime)){
      day.push(value);
      const slot=1+history.sleeps.filter(s=>daytime(s.starttime) && Date.parse(s.starttime)<+start &&
        new Date(s.starttime).toDateString()===start.toDateString()).length;
      naps.set(slot,[...naps.get(slot)??[],value]);
    } else if(start.getHours()>=18 && Date.parse(sleep.endtime)-+start>=10800000) night.push(value);
  }
  const recent=success.slice(-7);
  const max=Math.max(1,...recent.map(r=>minutes(r)!));
  const group=(label:string,values:number[])=>values.length>=3 &&
    <p key={label}>{label} · {duration(median(values))} (n = {values.length})</p>;
  return <section className="settling-insights">
    <header><h2>{t("settling.title")}</h2>
      <select value={days} aria-label={t("settling.title")} onChange={e=>setDays(Number(e.target.value))}>
        {[7,14,30,60].map(count=><option value={count} key={count}>{t("settling.days",{count})}</option>)}
      </select>
    </header>
    {!rows.length ? <p>{t("settling.empty")}</p> : <>
      {success.length>=3 ? <strong>{t("settling.typical")} · {duration(median(success.map(r=>minutes(r)!)))}</strong> : <p>{t("settling.sparse")}</p>}
      <p>{t("settling.counts",{all:rows.length,success:success.length,interrupted:summary.interrupted})}</p>
      {ongoing && <p>{t("settling.progress")}</p>}
      {missing>0 && <p>{t("settling.invalid",{count:missing})}</p>}
      {rows.some(a=>a.ended_at) && <p>{t("settling.total")} · {duration(summary.active)}</p>}
      {!!success.length && <details className="sleep-insights-help">
        <summary>{t("settling.details")}</summary>
        <p>{t("settling.trend")}</p>
        {recent.map(a=><div className="settling-bar" key={a.id}>
          <time dateTime={a.started_at}>{new Date(a.started_at).toLocaleDateString(locale,{day:"numeric",month:"short"})}</time>
          <span className="sleep-insights-track"><span style={{width:100*minutes(a)!/max+"%"}} /></span>
          {duration(minutes(a)!)}
        </div>)}
        {Array.from(naps.keys()).sort((a,b)=>a-b).map(number=>group(t("settling.nap",{number}),naps.get(number)!))}
        {day.length>=3 && night.length>=3 && <>{group(t("settling.day"),day)}{group(t("settling.night"),night)}</>}
        <p>{t("settling.basis")}</p>
      </details>}
    </>}
  </section>;
});
