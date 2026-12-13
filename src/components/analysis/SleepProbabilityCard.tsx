import { activityWindows } from "../../analytics/activity";
import { useId, useMemo, useState } from "react";
import { calculateSleepProbability } from "../../analytics/sleepProbability";
import type { ActiveSleep, SleepSession } from "../../analytics/types";
import { useTranslation } from "../../i18n";

export default function SleepProbabilityCard({
  sessions,
  active,
  now,
  ageDays = null,
  historical = false,
}: {
  sessions: SleepSession[];
  active: ActiveSleep | null;
  now: number;
  ageDays?: number | null;
  historical?: boolean;
}) {
  const { t, locale } = useTranslation();
  const id = useId();
  const [selectedTime, setSelectedTime] = useState(() =>
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(now),
  );
  const { weightedPercentage, sleepingDays, usableDays } = useMemo(
    () =>
      calculateSleepProbability(sessions, selectedTime, now, active, ageDays),
    [sessions, selectedTime, now, active, ageDays],
  );

  const [minutes, setMinutes] = useState(60);
  const windows = useMemo(
    () =>
      historical
        ? activityWindows(sessions, now, active, selectedTime, minutes)
        : [],
    [historical, sessions, now, active, selectedTime, minutes],
  );
  const selected = windows.find((w) => w.at === selectedTime);
  const choices = windows.filter((w) => w.clear != null);
  const crossesMidnight = !!selectedTime && !selected;
  const pointEstimate = (
    <p
      role="status"
      className={
        weightedPercentage === null ? "muted" : "sleep-probability-estimate"
      }
    >
      {!selectedTime
        ? null
        : weightedPercentage === null
          ? t("sleepProbability.awakeInsufficient")
          : t(
              historical
                ? "sleepInsights.asleepShare"
                : "sleepProbability.awakeEstimate",
              {
                percentage: new Intl.NumberFormat(locale, {
                  style: "percent",
                  maximumFractionDigits: 0,
                }).format(
                  (historical ? weightedPercentage : 100 - weightedPercentage) /
                    100,
                ),
              },
            )}
    </p>
  );
  return (
    <section
      className="analysis-card sleep-probability-card"
      aria-labelledby={id + "-title"}
    >
      <h2 id={id + "-title"}>
        {t(
          historical
            ? "sleepInsights.planActivity"
            : "sleepProbability.awakeTitle",
        )}
      </h2>
      <div className="sleep-probability-time">
        <input
          type="time"
          aria-label={t("sleepProbability.localTime")}
          value={selectedTime}
          onChange={(event) => setSelectedTime(event.target.value)}
        />
        {!historical && pointEstimate}
      </div>
      {historical && selectedTime && (
        <div className="activity-choice">
          <label>
            {t("sleepInsights.activity")}
            <select
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
            >
              {[15, 30, 45, 60, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <section className="activity-result">
              <strong>
                {selectedTime} – {endClock(selectedTime, minutes)}
              </strong>
              {selected.clear != null && (
                <>
                  <b>
                    {selected.clear} / {selected.total}
                  </b>
                  <span>{t("sleepInsights.noOverlap")}</span>
                </>
              )}
            </section>
          )}
          <p
            role="status"
            className={
              selected?.clear != null ? "insights-visually-hidden" : undefined
            }
          >
            {crossesMidnight
              ? t("sleepInsights.midnight")
              : selected?.clear == null
                ? t("sleepInsights.activityLearning")
                : t("sleepInsights.activityResult", {
                    time: selectedTime,
                    minutes,
                    count: selected.clear,
                    days: selected.total,
                  })}
          </p>
          {choices.some((w) => w !== selected) && (
            <>
              <p className="muted">{t("sleepInsights.compare")}</p>
              <div>
                {choices.map((w) => (
                  <button
                    type="button"
                    key={w.at}
                    aria-label={t("sleepInsights.activityResult", {
                      time: w.at,
                      minutes,
                      count: w.clear!,
                      days: w.total,
                    })}
                    aria-pressed={w === selected}
                    onClick={() => setSelectedTime(w.at)}
                  >
                    {w.at}
                    <span className="choice-scale" aria-hidden="true">
                      <i style={{ height: (100 * w.clear!) / w.total + "%" }} />
                    </span>
                    <strong>
                      {w.clear}/{w.total}
                    </strong>
                  </button>
                ))}
              </div>
            </>
          )}
          {choices.length > 0 && (
            <p className="muted">{t("sleepInsights.basisDays")}</p>
          )}
        </div>
      )}
      {historical && selectedTime && (
        <details className="point-history">
          <summary>
            {t("sleepInsights.pointDetail", { time: selectedTime })}
          </summary>{" "}
          {pointEstimate}
          {historical && (
            <p className="muted">
              {weightedPercentage == null
                ? t("sleepInsights.probabilityLearning")
                : t("sleepInsights.probabilityNote", {
                    count: sleepingDays,
                    days: usableDays,
                  })}
            </p>
          )}
        </details>
      )}
    </section>
  );
}

function endClock(start: string, duration: number) {
  const [h, m] = start.split(":").map(Number);
  const total = h * 60 + m + duration;
  return (
    String(Math.floor(total / 60)).padStart(2, "0") +
    ":" +
    String(total % 60).padStart(2, "0")
  );
}
