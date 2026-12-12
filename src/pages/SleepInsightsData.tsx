import {previewAllows} from "../entitlements/preview"
import PlanPreview from "../components/PlanPreview"
import RestoredAnalysis from "./RestoredAnalysis";
import SettlingInsights from "../settling/Insights";
import { useEffect, useState } from "react";
import { useAnalyticsData } from "../hooks/useAnalyticsData";
import { useNextSleepPrediction } from "../hooks/useNextSleepPrediction";
import { useTranslation } from "../i18n";
import { formatClock, formatSleepRange } from "../lib/format";

export default function SleepInsightsData({ babyId, birthDate }: { babyId: string; birthDate?: string | null }) {
  const { t, lang } = useTranslation();
  const { sessions, active, loading, sleepHistoryFreshness } = useAnalyticsData(babyId);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    document.addEventListener("resume", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      document.removeEventListener("resume", update);
    };
  }, []);
  const estimate = useNextSleepPrediction(sessions, active, now, birthDate);
  const confidence = estimate.confidence ?? "low";
  const { earliestStart, latestStart, peak, sampleSize } = estimate;
  const sleeping = active != null && active.startMs <= now;

  if(!previewAllows("advanced_analysis"))return <PlanPreview birth={birthDate} now={now}/>
  return <>
    {loading ? <p role="status">{t("common.loading")}</p> : <>
      <section className="sleep-insights-estimate">
        <h2>{t("home.nextSleepTitle")}</h2>
        {sleeping ? <p>{t("sleepWave.sleepingTitle")}</p>
          : estimate.status === "ready" && earliestStart != null && latestStart != null ? <>
            <p className="sleep-insights-estimate-time">{formatSleepRange(earliestStart, latestStart, now, lang)}</p>
            {peak && <p>{t("home.mostLikely", { time: formatClock(peak.peakTime, lang) })}</p>}
          </> : <p>{t("home.nextSleepLearning")}</p>}
      </section>
      {sleepHistoryFreshness === "unavailable" ? <p role="status">{t("sleepInsights.unavailable")}</p> : <RestoredAnalysis sessions={sessions} active={active} now={Math.floor(now / 60000) * 60000} birthDate={birthDate} />}
      {!sleeping && <>
        <section className="sleep-insights-data-row">
          <h2>{t("sleepInsights.basis")}</h2>
          <strong>{t(`sleepInsights.evidence.${confidence}`)}</strong>
          {sampleSize > 0 && <div>
            <p>{t(sampleSize === 1 ? "sleepInsights.oneSample" : "sleepInsights.samples", { count: sampleSize })}</p>
            <p>{t("sleepInsights.recency")}</p>
          </div>}
        </section>
        <section className="sleep-insights-data-row">
          <h2>{t("sleepInsights.patternTitle")}</h2>
          <strong>{t(`sleepInsights.pattern.${estimate.pattern ?? "learning"}`)}</strong>
        </section>
      </>}
    </>}
    <section className="sleep-insights-data-row">
      <h2>{t("sleepInsights.accuracy")}</h2>
      <div>
        <strong>{t("sleepInsights.accuracyPending")}</strong>
        <p>{t("sleepInsights.accuracyDescription")}</p>
      </div>
    </section>
    <SettlingInsights babyId={babyId} />
    <details className="sleep-insights-help">
      <summary>{t("sleepInsights.how")}</summary>
      <p>{t("sleepInsights.explanation")}</p>
    </details>
  </>;
}
