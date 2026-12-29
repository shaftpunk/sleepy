import {useFeatureAccess} from "../../entitlements/preview"
import PlanPreview from "../PlanPreview"
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/AuthProvider";
import { useTranslation } from "../../i18n";
import { formatClock, formatSleepRange, sameDay } from "../../lib/format";
import { formatHomeDuration } from "../../lib/homePresentation";
import fox from "../../assets/awake-fox-clock.png";
import sleepingFox from "../../assets/sleeping-fox-clock.png";
import type { SleepRecord } from "../../services/sleepService";
import CareSheet from "../CareSheet";
import { ReminderSetting } from "../PredictionReminderLifecycle";
import { buildClock, localAngle, point, type ClockInput } from "./sleepClockModel";

import type { SleepSession } from "../../analytics/types";
// WebKit can briefly clear a painted image when src changes, even after a
// preload. Keep both sources attached and expose only one ready pose.
function ClockFox({asleep}: {asleep: boolean}) {
  const [initialPose] = useState(asleep);
  const [awakeReady, setAwakeReady] = useState(false);
  const [sleepReady, setSleepReady] = useState(false);
  const ready = asleep ? sleepReady : awakeReady;
  const showSleeping = ready ? asleep : initialPose;
  return (
    <span className="dial-fox" aria-hidden="true">
      <img alt="" src={fox} decoding="sync" onLoad={() => setAwakeReady(true)}
        style={{visibility: showSleeping ? "hidden" : "visible"}}/>
      <img alt="" src={sleepingFox} decoding="sync" onLoad={() => setSleepReady(true)}
        style={{visibility: showSleeping ? "visible" : "hidden"}}/>
    </span>
  );
}

const ClockPlan = lazy(() => import("./ClockPlan"));
const Band = import.meta.env.VITE_SLEEP_PROBABILITY_BANDS === "true"
  ? lazy(() => import("./ProbabilityBand").catch(() => ({default: () => null}))) : null;

type Props=ClockInput & {gaps?:import("../../episodes").Gap[];sessions:SleepSession[];birth:string;summary?:(id:string)=>React.ReactNode;settlingSince?:number|null; took?:number|null; adjust?:()=>void; edit:(row:SleepRecord)=>void; add:()=>void};
const pad=(n:number)=>String(n).padStart(2,"0");
function Target({path,label,open}:{path:string;label:string;open:()=>void}) {
  return <path className="dial-target" d={path} role="button" tabIndex={0} aria-label={label}
    onClick={open} onKeyDown={e=>{if(e.key==="Enter" || e.key===" "){e.preventDefault();open();}}}/>;
}

export default function SleepClock(props:Props) {
  const canUse = useFeatureAccess();
  const {t,lang}=useTranslation();
  const {user}=useAuth();
  const {now,loading,babyId,next,edit}=props;
  const personalized=canUse("advanced_analysis")
  const {dial,history,active,activeStart,awake,window,forecast,target,estimates}=buildClock(personalized?props:{...props,next:{...next,wakeWindow:undefined},daily:null});
  const [sheet,setSheet]=useState<string|null>(null);
  const container=useRef<HTMLElement>(null);
  useEffect(()=>{
    const update=()=>container.current?.toggleAttribute("data-paused",document.hidden);
    update();
    document.addEventListener("visibilitychange",update);
    return ()=>document.removeEventListener("visibilitychange",update);
  },[]);
  const clock=(time:number)=>formatClock(time,lang);
  const duration=(minutes:number)=>formatHomeDuration(Math.floor(minutes),lang);
  const range=(a:number,b:number)=>formatSleepRange(a,b,now,lang);
  const hour=(time:number)=>pad(new Date(time).getHours());
  const cross=!sameDay(dial.start,dial.end);
  const day=t("home.timelineToday");
  const angle=localAngle(now);
  const dot=point(angle);
  const near=dial.ticks.find(x=>x.label && Math.abs(((x.angle-angle+540)%360)-180)<14);
  const label=point(near ? near.angle+(angle>=near.angle?14:-14) : angle,171);
  const marker={x:Math.max(22,Math.min(358,label.x)),y:label.y};
  // Keep hour labels at their exact local positions.
  const since=active ? null : props.settlingSince;
  const settlingMinutes=since==null ? 0 : Math.max(0,Math.floor((now-since)/60000));
  const elapsed=Math.floor((now-activeStart)/60000);
  const selected=history.find(x=>"record:"+x.row.id===sheet);
  // Adjacent short intervals can be closer than a fingertip. Keep exact
  // butt-ended angular hit zones and offer neighbours before editing.
  const neighbours=selected ? history.filter(x=>x!==selected &&
    Math.max(x.a-selected.b,selected.a-x.b)<20*60000) : [];
  const prediction=estimates.find(x=>x.id===sheet);
  const missing=!loading && !active && awake==null;
  const underway=forecast?.phase==="underway";
  const status=window?.phase==="expired"?t("home.nextSleepExpired"):t("home.nextSleepLearning");
  const openCenter=()=>active?edit(active):missing && babyId?props.add():setSheet("next");
  const livePath=dial.arc(activeStart,now);
  const recorded=(a:number,b:number)=>t("common.sleep")+" · "+range(a,b);
  const visible=estimates.filter(x=>x.path);
  return <section ref={container} className="home-dial" data-asleep={!!active} aria-label={t("home.timelineTitle")}>
    <div className="dial-range">{cross ? sameDay(dial.start,now)?day:t("home.timelineYesterday") : day}
      <span> · {hour(dial.start)}–{cross && (sameDay(dial.end,now)?day:t("home.clockTomorrow"))}{cross?" ":""}{hour(dial.end)}</span>
      <button type="button" className="plan-open" disabled={loading||!babyId} aria-haspopup="dialog" onClick={()=>setSheet("plan")}>{t("sleepInsights.plan")} &rsaquo;</button>
    </div>
    <div className="dial-space">
    <div className="dial-shell">
      <div className="dial-ambient"/>
      <svg viewBox="0 0 380 380" className="dial-face" fill="none" aria-label={range(dial.start,dial.end)}>
        <defs>
          <linearGradient id="clock-silk" gradientUnits="userSpaceOnUse" x1="45" y1="330" x2="330" y2="45">
            <stop stopColor="var(--arc)"/><stop offset=".55" stopColor="var(--arc-light)"/><stop offset="1" stopColor="var(--arc)"/>
          </linearGradient>
        </defs>
        <circle cx="190" cy="190" r="146" stroke="var(--track)" strokeWidth="3.6"/>
        {dial.ticks.map(x=>{
          const a=point(x.angle,137), b=point(x.angle,x.major?129:133);
          return <line key={x.t} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--secondary)" opacity={x.major ? .78 : .36} strokeWidth={x.major?1.1:.8}/>;
        })}
        <g stroke="url(#clock-silk)" strokeWidth="9" strokeLinecap="round">
          {history.map(x=><path key={x.row.id} d={x.path}/>)}
          {active && livePath && <path d={livePath}/>}
        </g>
        {awake!=null && <path stroke="var(--peach)" strokeWidth="3" d={dial.arc(awake,now) ?? ""}/>}
        {visible.map(x=><path key={x.id} data-next={x.id==="next"} d={x.path!} className={x.duration?"dial-future":"dial-window"}/>)}
        <circle className="dial-halo" cx={dot.x} cy={dot.y} r="11"/>
        <circle cx={dot.x} cy={dot.y} r="6" fill="#fff1ce" stroke="#ffac60" strokeWidth="1.8"/>
        <g textAnchor="middle" dominantBaseline="central" fill="var(--primary)" pointerEvents="none">
          {dial.ticks.filter(x=>x.label).map(x=>{
            const p=point(x.angle,167);
            return <text key={x.t} x={p.x} y={p.y}>{x.label}</text>;
          })}
          <text x={marker.x} y={marker.y} fill="var(--gold)" fontSize="14">{t("home.clockNow")}</text>
        </g>
        {active && livePath && <Target path={livePath} label={t("home.startedAt",{time:clock(activeStart)})} open={()=>edit(active)}/>}
        {visible.map(x=><Target key={x.id} path={x.path!} label={t(x.duration?"home.predictedSleep":"home.clockWindow")+" "+clock(x.onset.typicalMs)} open={()=>setSheet(x.id)}/>)}
        {Band && user && babyId && !active && awake!=null && target && next.confidence!=="low" &&
          <Suspense fallback={null}>
            <Band key={JSON.stringify([user.id,babyId,awake,Intl.DateTimeFormat().resolvedOptions().timeZone])}
              baby={babyId} wake={awake} sessions={props.sessions} birth={props.birth}
              now={now} target={target} dial={dial} settling={since!=null}/>
          </Suspense>}
        {history.map(x=><Target key={x.row.id} path={x.path} label={recorded(x.a,x.b)} open={()=>setSheet("record:"+x.row.id)}/>)}
      </svg>
      <button type="button" className="dial-center" aria-haspopup="dialog" onClick={since!=null ? props.adjust : openCenter} disabled={loading || !babyId}>
        <ClockFox asleep={!!active}/>
        {loading?<span>{t("common.loading")}</span>:since!=null?<>

          <span className="settling-label">{t("settling.progress")}</span>
          <strong>{pad(Math.floor(settlingMinutes/60))}:{pad(settlingMinutes%60)}</strong>
          <em>{t("home.clockSince",{time:clock(since)})}</em>
          <small>{t("home.changeTime")}</small>
        </>:active?<>
          <span>{t("common.sleeping")}</span>
          <strong>{pad(Math.floor(elapsed/60))}:{pad(elapsed%60)}</strong>
          <small>{t("home.clockSince",{time:clock(activeStart)})}</small>
        </>:<>
          {target?<><span>{t("sleepInsights.estimatedNap")}</span><strong>{clock(target)}</strong>
            <em>{underway?t("home.nextSleepUnderway"):forecast?.preparing?t("home.prepareNow"):t("home.clockIn",{minutes:Math.ceil((target-now)/60000)})}</em></>
            :forecast?<><span>{t("home.clockWindow")}</span><em>{underway?t("home.nextSleepUnderway"):clock(forecast.opensAt)+"–"+clock(forecast.expiresAt)}</em></>
            :<span>{status}</span>}
          {awake!=null?<small>{t("home.nextSleepAwake",{duration:duration((now-awake)/60000)})}</small>:<em>{t("home.logMissing")}</em>}
        </>}
      </button>
    </div>
    </div>
    {active && props.took != null && <small className="settling-summary">{t("settling.took",{minutes:props.took < 1 ? "<1" : Math.round(props.took)})}</small>}
    <div className="dial-key">
      <span><i/>{t("common.sleep")}</span><span><i className="key-now"/>{t("home.clockNow")}</span>
      {visible.some(x=>x.duration)&&<span><i className="key-future"/>{t("home.predictedSleep")}</span>}
      {visible.some(x=>!x.duration)&&<span><i className="key-window"/>{t("home.clockWindow")}</span>}
    </div>
    {sheet==="plan" ? <CareSheet title={t("sleepInsights.plan")} onClose={()=>setSheet(null)}>
      <Suspense fallback={<p>{t("common.loading")}</p>}>
        {personalized?<ClockPlan {...props} sleeping={active} />:<PlanPreview birth={props.birth} now={now}/>}
      </Suspense>
    </CareSheet> : sheet && <CareSheet title={selected?t("common.sleep"):t("care.forecast")} onClose={()=>setSheet(null)}>
      {selected?<>
        {props.summary?.(selected.row.id)}
        <p>{range(selected.a,selected.b)}</p><p>{duration((selected.b-selected.a)/60000)}</p>
        <button type="button" className="primary-button" onClick={()=>{setSheet(null);edit(selected.row);}}>{t("sleep.editTitle")}</button>
        {neighbours.map(x=><button type="button" className="secondary-button" key={x.row.id}
          onClick={()=>setSheet("record:"+x.row.id)}>{recorded(x.a,x.b)}</button>)}
      </>:!personalized?<PlanPreview birth={props.birth} now={now}/>:<>
        {prediction?<>
          <p>{t("home.estimatedOnset",{range:range(prediction.onset.earliestMs,prediction.onset.latestMs)})}</p>
          {(prediction.id!=="next" || target) && <p>{t("home.mostLikely",{time:clock(prediction.onset.typicalMs)})}</p>}
          {prediction.duration && <p>{t("home.clockDuration")} · {duration(prediction.duration)}</p>}
          {forecast?.preparing && <p>{t("home.sleepPreparation")}</p>}
        </>:<p>{status}</p>}
        {sheet==="next" && <p>{t("care.basis",{count:next.sampleSize})}</p>}
        {user && babyId && <ReminderSetting user={user.id} baby={babyId}/>}
      </>}
    </CareSheet>}
  </section>;
}
