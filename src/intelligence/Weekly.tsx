import {useMemo,useState} from "react";
import {useTranslation} from "../i18n";
import type {ActiveSleep,SleepSession} from "../analytics/types";
import {backtestSleepPredictions} from "../analytics/sleepPredictionBacktest";
import {compareWeeks} from "./week";
import {planner} from "./planner";
import {insight} from "./insight";
import "./intelligence.css";

type Props={sessions:SleepSession[];active:ActiveSleep|null;now:number;birth?:string|null};
export default function Weekly({sessions,active,now,birth}:Props){
  const {t,lang}=useTranslation(),w=insight[lang],p=planner[lang];
  const [show,set]=useState(false);
  const {old,recent,transition}=useMemo(()=>compareWeeks(sessions,active,now),[sessions,active,now]);
  const accuracy=useMemo(()=>show?backtestSleepPredictions(sessions,now,birth).byHorizon.find(r=>r.horizon===1):null,
    [sessions,now,birth,show]);
  const metrics={total:w.total,day:p.day,night:w.night,length:p.duration,wake:t("sleepWave.typicalAwake"),spread:w.spread,gaps:w.gaps};
  const pct=(n:number|null)=>n==null?"—":Math.round(n*100)+"%";
  return <section className="sleep-insights-card">
    <details className="si">
      <summary>{w.week}</summary>
      <p>{old.count}/7 → {recent.count}/7</p>
      {Math.min(old.count,recent.count)<5 ? <p>{t("sleepInsights.learnWeek")}</p> :
        (Object.keys(metrics) as (keyof typeof metrics)[]).map(k=>old[k]!=null && recent[k]!=null &&
          <p key={k}>{metrics[k]} · {old[k]} → {recent[k]}{k!=="gaps" && " min"}</p>)}
      {transition && <strong>{w.change} · {old.naps} → {recent.naps}</strong>}
    </details>
    <details className="si" onToggle={e=>set(e.currentTarget.open)}>
      <summary>{w.test}</summary>
      {show && <><p>n = {accuracy?.evaluated??0}</p>
        {accuracy && accuracy.evaluated>=10 ? <>
          <p>{w.error} · {Math.round(accuracy.medianAbsoluteError!)} min</p>
          <p>±15 min · {pct(accuracy.within15)} · ±30 min · {pct(accuracy.within30)}</p>
          <p>{w.coverage} · {pct(accuracy.windowCoverage)}</p>
        </>:<p>{w.minimum}</p>}</>}
    </details>
  </section>;
}
