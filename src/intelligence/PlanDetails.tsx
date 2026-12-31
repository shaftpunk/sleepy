import { useMemo, useState } from "react";
import { useTranslation } from "../i18n";
import { formatDuration } from "../lib/format";
import type { SleepSession, ActiveSleep } from "../analytics/types";
import type { NextSleepPrediction } from "../analytics/nextSleep";
import type { DailySleepForecast } from "../analytics/dailySleepForecast";
import { minute, project, revised } from "./forecast";
import { why } from "./why";
import "./intelligence.css";

export type PlanProps = {
  sessions: SleepSession[];
  active: ActiveSleep | null;
  now: number;
  birth: string;
  next: NextSleepPrediction;
  daily: DailySleepForecast | null;
};
export default function PlanDetails({
  sessions,
  active,
  now,
  birth,
  next,
  daily,
}: PlanProps) {
  const { lang, t } = useTranslation(),
    w = why[lang];
  const [open, setOpen] = useState(false);
  const baseline = useMemo(
    () => (!open || active ? undefined : revised(sessions, now, birth)),
    [sessions, active, now, birth, open],
  );
  const plan = useMemo(
    () => daily ?? (open && !active ? project(sessions, now, birth) : null),
    [sessions, active, now, birth, daily, open],
  );
  const last = sessions
    .filter((s) => s.endMs <= now)
    .sort((a, b) => b.endMs - a.endMs)[0];
  const estimate = plan?.predictedNaps[0]?.onset.typicalMs;
  const shift =
    estimate && baseline
      ? Math.round((estimate - baseline) / (5 * minute)) * 5
      : 0;
  const range = next.typicalAwakeMinutes;
  const quality = active ? plan?.predictedNaps[0]?.quality : next.confidence;
  return (
    <details className="si" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{w.title}</summary>
      {last && (
        <p>
          {w.last} · {formatDuration(Math.round(last.durationMin), lang)}
        </p>
      )}
      {range && (
        <p>
          {t("sleepWave.typicalAwake")} · {range.min}
          {range.max !== range.min && "–" + range.max} min
        </p>
      )}
      {plan && plan.diagnostics.scenarioDays > 0 && (
        <p>
          {w.days} · {plan.diagnostics.scenarioDays}
        </p>
      )}
      {quality && (
        <p>
          {t(
            quality === "high"
              ? "common.confidenceHigh"
              : quality === "medium"
                ? "common.confidenceMedium"
                : "common.confidenceLow",
          )}
        </p>
      )}
      {!!shift && (
        <p>
          {w.delta} · ≈ {Math.abs(shift)} min {shift < 0 ? w.earlier : w.later}
        </p>
      )}
      {!estimate && <p>{t("sleepInsights.unavailable")}</p>}
    </details>
  );
}
