import { computeKpis, computeRhythmCard, computeWeeklyTrend, computeWindowAverage } from "../../analytics/overview";
import { ageInDays } from "../../analytics/localDate";
import { getGuidelineForAgeDays } from "../../analytics/sleepGuidelines";
import { minutesToClockLabel } from "../../analytics/time";
import { formatDuration } from "../../lib/format";
import { useTranslation } from "../../i18n";
import KpiCard from "../../components/analysis/KpiCard";
import AgeSleepGuideCard from "../../components/analysis/AgeSleepGuideCard";
import PersonalSleepProfileCard from "../../components/analysis/PersonalSleepProfileCard";
import NextSleepPredictionCard from "../../components/analysis/NextSleepPredictionCard";
import SleepProbabilityCard from "../../components/analysis/SleepProbabilityCard";
import type { ActiveSleep, SleepSession } from "../../analytics/types";

type Props = {
  sessions: SleepSession[];
  active: ActiveSleep | null;
  birthDate: string | null;
  now: number;
  compact?: boolean;
};

export default function OverviewTab({ sessions, active, birthDate, now, compact }: Props) {
  const { t, lang } = useTranslation();

  const ageDays = ageInDays(birthDate, now);
  const sevenDayAvg = computeWindowAverage(sessions, now, 7, active);
  const trend = computeWeeklyTrend(sessions, now, active);
  const kpis = computeKpis(sessions, now, active, ageDays);
  const rhythm = computeRhythmCard(sessions, now, active, ageDays);


  const guidelineLookup = getGuidelineForAgeDays(ageDays);
  const guideline = guidelineLookup.status === "found" ? guidelineLookup.guideline : null;

  return (
    <div className="analysis-tab-content analysis-overview">
      <section className="analysis-card">
        <div className="analysis-card-heading">
          <div>
            <p className="card-label">{t("analysis.overview.last7Days")}</p>
            <h2>{t("analysis.overview.avgSleepTitle")}</h2>
          </div>
        </div>

        <div className="overview-average">
          {sevenDayAvg.avgMinutes != null ? formatDuration(sevenDayAvg.avgMinutes, lang) : "-"}
        </div>

        {trend.direction !== "insufficient-history" && (
          <div
            className={
              trend.direction === "same"
                ? "trend-chip neutral"
                : trend.direction === "more"
                  ? "trend-chip positive"
                  : "trend-chip warning"
            }
          >
            {trend.direction === "same" &&
              t("analysis.overview.trendSame")}

            {trend.direction === "more" &&
              t("analysis.overview.trendMore", {
                duration: formatDuration(Math.abs(trend.diffMinutes), lang),
              })}

            {trend.direction === "less" &&
              t("analysis.overview.trendLess", {
                duration: formatDuration(Math.abs(trend.diffMinutes), lang),
              })}
          </div>
        )}
      </section>

      <section className="stats-grid">
        <KpiCard
          label={t("analysis.overview.longestSleep")}
          value={kpis.longestMinutes > 0 ? formatDuration(kpis.longestMinutes, lang) : "—"}
        />
        <KpiCard
          label={t("analysis.overview.atNight")}
          value={kpis.atNightPct != null ? `${Math.round(kpis.atNightPct)}%` : "-"}
        />
        <KpiCard
          label={t("analysis.overview.napsPerDay")}
          value={kpis.napsPerDay != null ? String(kpis.napsPerDay) : "-"}
        />
      </section>

      {!compact && <SleepProbabilityCard sessions={sessions} active={active} now={now} ageDays={ageDays} />}

      <section className="analysis-card">
        <div className="analysis-card-heading">
          <div>
            <p className="card-label">{t("analysis.overview.rhythmLabel")}</p>
            <h2>{t("analysis.overview.rhythmTitle")}</h2>
          </div>
        </div>

        <div className="mini-stats">
          <div>
            <span>{t("analysis.overview.bedtime")}</span>
            <strong>
              {rhythm.bedtimeMin != null ? minutesToClockLabel(rhythm.bedtimeMin) : "-"}
            </strong>
          </div>

          <div>
            <span>{t("analysis.overview.wakeTime")}</span>
            <strong>
              {rhythm.wakeMin != null ? minutesToClockLabel(rhythm.wakeMin) : "-"}
            </strong>
          </div>

          <div>
            <span>{t("analysis.overview.wakeWindow")}</span>
            <strong>
              {rhythm.medianWakeWindowMinutes != null
                ? formatDuration(rhythm.medianWakeWindowMinutes, lang)
                : "-"}
            </strong>
          </div>
        </div>
      </section>
      <details className="analysis-details">
        <summary>{t("analysis.personalProfile.title")}</summary>
        <PersonalSleepProfileCard sessions={sessions} guideline={guideline} now={now} active={active} ageDays={ageDays} />
      </details>
      {!compact && <details className="analysis-details">
        <summary>{t("home.nextSleepTitle")}</summary>
        <NextSleepPredictionCard sessions={sessions} active={active} now={now} birthDate={birthDate} />
      </details>}
      <details className="analysis-details">
        <summary>{t("analysis.ageGuide.title")}</summary>
        <AgeSleepGuideCard birthDate={birthDate} sessions={sessions} active={active} now={now} />
      </details>
    </div>
  );
}
