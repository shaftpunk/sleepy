import { useFeatureAccess } from "../entitlements/preview";
import PlanPreview from "../components/PlanPreview";
import { getNextSleepWindow } from "../analytics/nextSleep";
import InterruptedHistory from "./InterruptedHistory";
import RestoredAnalysis from "./RestoredAnalysis";
import SettlingInsights from "../settling/Insights";
import { useEffect, useState } from "react";
import { useAnalyticsData } from "../hooks/useAnalyticsData";
import { useNextSleepPrediction } from "../hooks/useNextSleepPrediction";
import { useTranslation } from "../i18n";
import { formatClock, formatSleepRange } from "../lib/format";

export default function SleepInsightsData({
  babyId,
  birthDate,
}: {
  babyId: string;
  birthDate?: string | null;
}) {
  const canUse = useFeatureAccess();
  const { t, lang } = useTranslation();
  const { sessions, active, loading, sleepHistoryFreshness } =
    useAnalyticsData(babyId);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    const update = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const time = Date.now();
      setNow(time);
      timer = window.setTimeout(update, 60000 - (time % 60000));
    };
    update();
    document.addEventListener("visibilitychange", update);
    document.addEventListener("resume", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
      document.removeEventListener("resume", update);
    };
  }, [sessions, active]);
  const estimate = useNextSleepPrediction(
    sessions,
    active,
    now,
    birthDate,
    true,
  );
  const confidence = estimate.confidence ?? "low";
  const { peak, sampleSize } = estimate;
  const windowEstimate = getNextSleepWindow(estimate, now);
  const target = peak?.peakTime ?? estimate.likelyStart;
  const available = sleepHistoryFreshness !== "unavailable";
  const sleeping = active != null && active.startMs <= now;

  if (!canUse("advanced_analysis"))
    return <PlanPreview birth={birthDate} now={now} />;
  return (
    <>
      {loading ? (
        <p role="status">{t("common.loading")}</p>
      ) : !available ? (
        <p role="status">{t("sleepInsights.unavailable")}</p>
      ) : (
        <>
          <section className="sleep-insights-estimate">
            <h2>{t("home.nextSleepTitle")}</h2>
            {sleeping ? (
              <p>{t("sleepWave.sleepingTitle")}</p>
            ) : windowEstimate && windowEstimate.phase !== "expired" ? (
              <>
                <p className="sleep-insights-estimate-time">
                  {formatSleepRange(
                    windowEstimate.opensAt,
                    windowEstimate.expiresAt,
                    now,
                    lang,
                  )}
                </p>
                {target != null && target > now && (
                  <p>
                    {t("home.mostLikely", { time: formatClock(target, lang) })}
                  </p>
                )}
              </>
            ) : (
              <p>
                {t(
                  windowEstimate?.phase === "expired"
                    ? "home.nextSleepExpired"
                    : "home.nextSleepLearning",
                )}
              </p>
            )}
          </section>
          <RestoredAnalysis
            sessions={sessions}
            active={active}
            now={Math.floor(now / 60000) * 60000}
            birthDate={birthDate}
          />
          <InterruptedHistory babyId={babyId} sessions={sessions} active={active} now={now}/>
          {!sleeping && (
            <>
              <section className="sleep-insights-data-row">
                <h2>{t("sleepInsights.basis")}</h2>
                <strong>{t(`sleepInsights.evidence.${confidence}`)}</strong>
                {sampleSize > 0 && (
                  <div>
                    <p>
                      {t(
                        sampleSize === 1
                          ? "sleepInsights.oneSample"
                          : "sleepInsights.samples",
                        { count: sampleSize },
                      )}
                    </p>
                    <p>{t("sleepInsights.recency")}</p>
                  </div>
                )}
              </section>
              {estimate.pattern && (
                <section className="sleep-insights-data-row">
                  <h2>{t("sleepInsights.patternTitle")}</h2>
                  <strong>
                    {t(`sleepInsights.pattern.${estimate.pattern}`)}
                  </strong>
                </section>
              )}
            </>
          )}
        </>
      )}
      <SettlingInsights babyId={babyId} />
      <details className="sleep-insights-help">
        <summary>{t("sleepInsights.how")}</summary>
        <p>{t("sleepInsights.explanation")}</p>
      </details>
    </>
  );
}
