import { memo, useState } from "react";
import { continuity } from "../analytics/activity";
import { formatDuration } from "../lib/format";
import { ageInDays } from "../analytics/localDate";
import { recordedAnalysisPeriod } from "../analytics/insights";
import type { ActiveSleep, SleepSession } from "../analytics/types";
import SleepProbabilityCard from "../components/analysis/SleepProbabilityCard";
import { useTranslation } from "../i18n";
import DayTab from "./analysis/DayTab";
import MonthTab from "./analysis/MonthTab";
import OverviewTab from "./analysis/OverviewTab";
import InsightTab from "./analysis/InsightTab";
import "./RestoredAnalysis.css";

const sections = ["smart", "probability", "advanced"] as const;
type Props = {
  sessions: SleepSession[];
  active: ActiveSleep | null;
  now: number;
  birthDate?: string | null;
};

export default memo(function RestoredAnalysis({
  sessions,
  active,
  now,
  birthDate,
}: Props) {
  const { t, lang } = useTranslation();
  const [expanded, setExpanded] = useState<string>();
  const streak =
    expanded === "smart" ? continuity(sessions, now, active) : null;
  const common = { sessions, active, now, ageDays: ageInDays(birthDate, now) };
  if (!sessions.length)
    return (
      <p className="restored-empty">{t("sleepInsights.learningHistory")}</p>
    );
  return (
    <div className="restored-analysis">
      {sections.map((key) => (
        <details
          key={key}
          data-section={key}
          open={expanded === key}
          onToggle={(event) => {
            if (event.currentTarget.open) setExpanded(key);
            else setExpanded((value) => (value === key ? undefined : value));
          }}
        >
          <summary>{t(`sleepInsights.${key}`)}</summary>
          {expanded === key && (
            <div className="analysis-body">
              {key === "advanced" && (
                <>
                  <OverviewTab
                    {...common}
                    birthDate={birthDate ?? null}
                    compact
                  />
                  <details>
                    <summary>{t("analysis.tabDay")}</summary>
                    <DayTab {...common} />
                  </details>
                  <details>
                    <summary>{t("analysis.tabMonth")}</summary>
                    <MonthTab sessions={sessions} now={now} />
                  </details>
                </>
              )}
              {key === "smart" &&
                (recordedAnalysisPeriod(sessions, now).length ? (
                  <>
                    {streak && streak.recent !== streak.prior && (
                      <section className="activity-choice">
                        <strong>{t("sleepInsights.continuity")}</strong>
                        <p>
                          {t("sleepInsights.stretch", {
                            now: formatDuration(streak.recent, lang),
                            before: formatDuration(streak.prior, lang),
                            count: streak.count,
                          })}
                        </p>
                      </section>
                    )}
                    <InsightTab {...common} compact />
                  </>
                ) : (
                  <p>{t("sleepInsights.learningHistory")}</p>
                ))}
              {key === "probability" && (
                <>
                  <SleepProbabilityCard {...common} historical />
                </>
              )}
            </div>
          )}
        </details>
      ))}
    </div>
  );
});
