import {useMemo,useState} from "react";
import {useTranslation} from "../i18n";
import {formatClock,formatDuration} from "../lib/format";
import {minute} from "./forecast";
import {simulate,type Choice} from "./scenario";
import {planner} from "./planner";
import {why} from "./why";
import type {PlanProps} from "./PlanDetails";

export default function WhatIf(props:PlanProps){
  const {lang}=useTranslation();
  const [open,set]=useState(false);
  return <details className="si" onToggle={e=>set(e.currentTarget.open)}>
    <summary>{planner[lang].title}</summary>
    {open && <Explore {...props}/>}
  </details>;
}
function Explore({sessions,now,birth,active,daily}:PlanProps){
  const {t,lang}=useTranslation(), w=planner[lang];
  const activeStart=active?.startMs,activeEnd=daily?.diagnostics.activeWake;
  const input=useMemo(()=>({sessions,now,birth,activeStart,activeEnd}),[sessions,now,birth,activeStart,activeEnd]);
  const [choice,set]=useState<Choice>({mode:active?"wake":"base",index:0,value:0});
  const {mode,index,value}=choice;
  const base=useMemo(()=>simulate(input,{mode:"base",index:0,value:0}),[input]);
  const result=useMemo(()=>mode==="base"?base:simulate(input,choice),[input,choice,mode,base]);
  const clock=(n:number)=>formatClock(n,lang);
  const delta=result?.bed && base?.bed && mode!=="tomorrow"?Math.round((result.bed.typicalMs-base.bed.typicalMs)/minute):0;
  const modes:Choice["mode"][]=["base"];
  if(active)modes.push("wake");
  if(base?.naps.length)modes.push("duration","move","skip");
  modes.push("tomorrow");
  const nap=["move","skip","duration"].includes(mode);
  function pick(m:Choice["mode"],i:number){
    set({mode:m,index:i,value:m==="duration"?base?.naps[i]?.durationMinutes?.typicalMin??5:m==="tomorrow"?420:0});
  }
  const bounds={move:[-60,120],duration:[5,175],tomorrow:[240,655],wake:[0,60],base:null,skip:null}[mode];
  return <>
    <p>{w.hint}</p>
    <select aria-label={w.title} value={mode} onChange={e=>pick(e.target.value as Choice["mode"],0)}>
      {modes.map(m=><option key={m} value={m}>{w[m]}</option>)}
    </select>
    {nap && <label>{w.windows}<select value={index} onChange={e=>pick(mode,Number(e.target.value))}>
      {base?.naps.map((n,i)=><option key={n.id} value={i}>{clock(n.onset.typicalMs)} · {n.durationMinutes!.typicalMin} min</option>)}
    </select></label>}
    {bounds && <label>{w[mode]} · {mode==="tomorrow"?String(Math.floor(value/60)).padStart(2,"0")+":"+String(value%60).padStart(2,"0"):value+" min"}
      <input type="range" min={bounds[0]} max={bounds[1]} step={5} value={value}
        onChange={e=>set({...choice,value:Number(e.target.value)})}/>
    </label>}
    <output aria-live="polite">
      {result?.windows.length ? <p>{w.windows} · {result.windows.map(n=>clock(n.earliestMs)+"–"+clock(n.latestMs)).join(" · ")}</p>:null}
      <p>{w.bed} · {result?.bed?clock(result.bed.earliestMs)+"–"+clock(result.bed.latestMs):t("sleepInsights.unavailable")}</p>
      {result?.total!=null && <p>{w.day} · ≈ {formatDuration(result.total,lang)}</p>}
      {mode!=="base" && mode!=="tomorrow" && base?.bed && <p>{w.base} · {clock(base.bed.typicalMs)}
        {!!delta && <> · ≈ {Math.abs(delta)} min {delta<0?why[lang].earlier:why[lang].later}</>}</p>}
    </output>
  </>;
}
