import Weekly from "../intelligence/Weekly";
import { lazy, Suspense, useEffect, useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { dayKeyOf } from "../analytics/time";
import { parseLocalDateOnly } from "../analytics/localDate";
import {
  buildSleepInsights,
  type InsightDay,
} from "../analytics/sleepInsights";
import { RHYTHM_PAGE_DAYS, sleepRhythmStart } from "../analytics/sleepRhythm";
import SleepRhythm from "../components/SleepRhythm";
import SleepyIcon from "../components/SleepyIcon";
import { LOCALES, useTranslation } from "../i18n";
import { formatDuration } from "../lib/format";
import {
  getSleepsOverlappingPeriod,
  type SleepRecord,
} from "../services/sleepService";
import { subscribeToSleepChanges } from "../services/sleepRealtime";
import { useAppStore } from "../stores/appStore";
import { useFeatureAccess, useFeatureLocked } from "../entitlements/preview";
import { normalizeSleepRows } from "../analytics/normalize";
import { ageInDays } from "../analytics/localDate";
import { recurringSlot, weekProfile } from "../analytics/weekProfile";
import { continuity } from "../analytics/activity";
import PlanPreview from "../components/PlanPreview";
const SleepInsightsData = lazy(() => import("./SleepInsightsData"));
const Planning = lazy(
  () => import("../components/analysis/SleepProbabilityCard"),
);
import "./SleepInsights.css";
import "./RestoredAnalysis.css";

const tabs = ["overview", "rhythmTab", "patterns", "planning"] as const;

export default function SleepInsights() {
  const canUse = useFeatureAccess();
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = tabs.find((key) => key === params.get("section")) ?? "overview";
  const back = new URLSearchParams(params);
  back.delete("section");
  function setTab(value: (typeof tabs)[number]) {
    if (value === tab) return;
    window.scrollTo(0, 0);
    const next = new URLSearchParams(back);
    next.set("section", value);
    setParams(next, { replace: true, preventScrollReset: true });
  }
  const [openedAt] = useState(Date.now);
  const tabId = useId();
  const babies = useAppStore((state) => state.babies);
  const babyId = useAppStore((state) => state.currentBabyId);
  const setBaby = useAppStore((state) => state.setCurrentBabyId);
  const baby = babies.find((child) => child.id === babyId);
  return (
    <main className="sleep-insights">
      <header className="sleep-insights-header">
        <Link
          to={{ pathname: "/log", search: back.toString() }}
          aria-label={t("nav.log")}
        >
          &lsaquo;
        </Link>
        <div>
          <h1>{t("sleepInsights.title")}</h1>
          {babies.length > 1 && (
            <div className="sleep-insights-baby">
              <select
                aria-label={t("settings.babyTitle")}
                value={babyId ?? ""}
                onChange={(event) => setBaby(event.target.value)}
              >
                {!babyId && (
                  <option value="" disabled>
                    &mdash;
                  </option>
                )}
                {babies.map((child) => (
                  <option key={child.id} value={child.id}>
                    {child.name}
                  </option>
                ))}
              </select>
              <SleepyIcon name="chevron" />
            </div>
          )}
          {babies.length === 1 && <p>{baby?.name}</p>}
        </div>
      </header>
      <div
        className="sleep-insights-tabs"
        role="tablist"
        aria-label={t("sleepInsights.title")}
      >
        {tabs.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            data-view={value}
            id={`${tabId}-${value}`}
            aria-selected={tab === value}
            aria-controls={`${tabId}-${value}-panel`}
            tabIndex={tab === value ? 0 : -1}
            onClick={() => setTab(value)}
            onKeyDown={(event) => {
              if (
                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              )
                return;
              event.preventDefault();
              const next =
                event.key === "Home"
                  ? tabs[0]
                  : event.key === "End"
                    ? tabs[3]
                    : tabs[
                        (tabs.indexOf(value) +
                          (event.key === "ArrowLeft" ? 3 : 1)) %
                          4
                      ];
              setTab(next);
              document.getElementById(`${tabId}-${next}`)?.focus();
            }}
          >
            {t(`sleepInsights.${value}`)}
          </button>
        ))}
      </div>
      <div
        className="sleep-insights-panel"
        role="tabpanel"
        id={tabId + "-" + tab + "-panel"}
        aria-labelledby={tabId + "-" + tab}
        tabIndex={0}
      >
        {babyId && (
          <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
            {(tab === "patterns" || tab === "planning") &&
            !canUse("advanced_analysis") ? (
              <PlanPreview birth={baby?.birth_date} now={openedAt} />
            ) : tab === "patterns" ? (
              <SleepInsightsData
                key={babyId}
                babyId={babyId}
                birthDate={baby?.birth_date}
              />
            ) : (
              <SleepHistory
                key={babyId}
                babyId={babyId}
                tab={tab}
                birth={baby?.birth_date}
                select={setTab}
              />
            )}
          </Suspense>
        )}
      </div>
      {tabs
        .filter((key) => key !== tab)
        .map((key) => (
          <div
            key={key}
            hidden
            role="tabpanel"
            id={tabId + "-" + key + "-panel"}
            aria-labelledby={tabId + "-" + key}
          />
        ))}
    </main>
  );
}

function SleepHistory({
  babyId,
  tab,
  birth,
  select,
}: {
  babyId: string;
  tab: (typeof tabs)[number];
  birth?: string | null;
  select: (v: (typeof tabs)[number]) => void;
}) {
  const canUse = useFeatureAccess();
  const locked = useFeatureLocked();
  const { t, lang } = useTranslation();
  const [now, setNow] = useState(Date.now);
  const [rows, setRows] = useState<SleepRecord[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const startMs = sleepRhythmStart(now);

  useEffect(() => {
    let current = true;
    let request = 0;
    async function load() {
      const version = ++request;
      const time = Date.now();
      setNow(time);
      const from = new Date(sleepRhythmStart(time)).toISOString();
      const to = new Date(time).toISOString();
      try {
        const history: SleepRecord[] = [];
        const size = 500;
        for (let offset = 0; ; offset += size) {
          const page = await getSleepsOverlappingPeriod(babyId, from, to, {
            offset,
            size,
          });
          if (!current || version !== request) return;
          history.push(...page);
          if (page.length < size) break;
        }
        setRows(history);
        setFailed(false);
      } catch {
        if (current && version === request) setFailed(true);
      }
    }
    function resume() {
      if (!document.hidden) void load();
    }
    const unsubscribe = subscribeToSleepChanges(babyId, load);
    void load();
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    document.addEventListener("visibilitychange", resume);
    document.addEventListener("resume", resume);
    return () => {
      current = false;
      unsubscribe();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      document.removeEventListener("resume", resume);
    };
  }, [babyId, startMs, attempt]);

  if (failed)
    return (
      <section className="sleep-insights-card">
        <p role="status">{t("sleepInsights.unavailable")}</p>
        <button
          className="secondary-button"
          onClick={() => {
            setFailed(false);
            setAttempt((value) => value + 1);
          }}
        >
          {t("common.retry")}
        </button>
      </section>
    );
  if (!rows) return <p role="status">{t("common.loading")}</p>;

  const { sessions, active } = normalizeSleepRows(
    rows.filter((r) => r.baby_id === babyId && !r.deleted_at),
  );
  if (tab === "planning")
    return (
      <div className="restored-analysis planning-panel">
        <Planning
          historical
          sessions={sessions}
          now={now}
          ageDays={ageInDays(birth, now)}
          active={active}
        />
      </div>
    );

  const dates = new Intl.DateTimeFormat(LOCALES[lang], {
    day: "numeric",
    month: "short",
  });
  const label = (key: string) => dates.format(parseLocalDateOnly(key)!);
  const today = dayKeyOf(now);
  const describe = (day: InsightDay) =>
    day.minutes !== null
      ? formatDuration(day.minutes, lang)
      : day.dayKey > today
        ? t("sleepInsights.future")
        : t("sleepInsights.missing");
  const caption = (day: InsightDay) => label(day.dayKey) + ": " + describe(day);

  if (tab === "overview") {
    const profile = weekProfile(sessions, active, now);
    const streak = canUse("smart_insights")
      ? continuity(sessions, now, active)
      : null;
    const changed = streak && Math.abs(streak.recent - streak.prior) >= 15;
    const slot =
      !changed && profile && canUse("smart_insights")
        ? recurringSlot(sessions, active, now)
        : null;
    const clock = (m: number) =>
      String(Math.floor(m / 60)).padStart(2, "0") +
      ":" +
      String(m % 60).padStart(2, "0");
    return (
      <>
        <section className="sleep-insights-card week-summary">
          <h2>{t("sleepInsights.typical")}</h2>
          {profile ? (
            <>
              <strong>{formatDuration(profile.median, lang)}</strong>
              <p>{t("sleepInsights.observed", { count: profile.count })}</p>
              <p>
                {t("sleepInsights.spread", {
                  low: formatDuration(profile.low, lang),
                  high: formatDuration(profile.high, lang),
                })}
              </p>
            </>
          ) : (
            <p>{t("sleepInsights.learnWeek")}</p>
          )}
          <details>
            <summary>{t("sleepInsights.how")}</summary>
            <p>{t("sleepInsights.method")}</p>
          </details>
        </section>
        {canUse("smart_insights") && <Weekly key={babyId} sessions={sessions} active={active} now={now} birth={birth}/>}
        {changed && (
          <section className="sleep-insights-card comparison">
            <h2>{t("sleepInsights.continuity")}</h2>
            {[streak.recent, streak.prior].map((n, i) => (
              <div key={i}>
                <span>
                  {t(
                    i
                      ? "sleepInsights.previousPeriod"
                      : "sleepInsights.thisPeriod",
                  )}
                </span>
                <span aria-hidden="true">
                  <i
                    style={{
                      width:
                        (100 * n) / Math.max(streak.prior, streak.recent) + "%",
                    }}
                  />
                </span>
                <strong>{formatDuration(n, lang)}</strong>
              </div>
            ))}
            <p>
              {t("sleepInsights.stretch", {
                count: streak.count,
                now: formatDuration(streak.recent, lang),
                before: formatDuration(streak.prior, lang),
              })}
            </p>
          </section>
        )}
        {slot && (
          <section className="sleep-insights-card week-slot">
            <h2>{t("sleepInsights.repeated")}</h2>
            <strong>
              {clock(slot.minute)}–{clock(slot.minute + 30)}
            </strong>
            <p>
              {t("sleepInsights.slotNote", {
                count: slot.count,
                total: slot.total,
              })}
            </p>
          </section>
        )}
        <button
          type="button"
          className="sleep-insights-card insight-jump"
          onClick={() => {
            select("planning");
            document
              .querySelector<HTMLButtonElement>("[data-view=planning]")
              ?.focus();
          }}
        >
          {t("sleepInsights.planActivity")}
          <span aria-hidden="true">›</span>
        </button>
      </>
    );
  }
  const { last7, last30, weeks, scaleMinutes, rhythm } = buildSleepInsights(
    rows,
    babyId,
    now,
  );
  return (
    <>
      <SleepRhythm days={canUse("full_history") ? rhythm : rhythm.slice(0, RHYTHM_PAGE_DAYS)} />
      {!sessions.length && !active && (
        <p className="restored-empty">{t("sleepInsights.learningHistory")}</p>
      )}
      <section className="sleep-insights-card">
        <h2>{t("sleepInsights.last7")}</h2>
        <p>{t("sleepInsights.recorded")}</p>
        <ul className="sleep-insights-days">
          {last7.map((day, index) => (
            <li key={day.dayKey}>
              <span>
                {index === 0
                  ? t("common.today")
                  : index === 1
                    ? t("common.yesterday")
                    : label(day.dayKey)}
              </span>
              <span className="sleep-insights-track" aria-hidden="true">
                {day.minutes !== null && (
                  <span
                    style={{ width: (day.minutes / scaleMinutes) * 100 + "%" }}
                  />
                )}
              </span>
              {day.minutes === null ? (
                <span>
                  <span aria-hidden="true">&mdash;</span>
                  <span className="insights-visually-hidden">
                    {describe(day)}
                  </span>
                </span>
              ) : (
                <strong>{describe(day)}</strong>
              )}
            </li>
          ))}
        </ul>
      </section>

      {locked("full_history") && <Link className="settings-text-link" to="/settings/plus">{t("sleepInsights.moreHistory")} · Sleepy Plus</Link>}
      {canUse("full_history") && (
        <details className="sleep-insights-card longer-history">
          <summary>{t("sleepInsights.moreHistory")}</summary>
          <section>
            <h2>{t("sleepInsights.last30")}</h2>
            <div className="sleep-insights-scale" aria-hidden="true">
              {formatDuration(scaleMinutes, lang)}
            </div>
            {last30.some((d) => d.minutes != null) ? (
              <Trend days={last30} scale={scaleMinutes} />
            ) : (
              <p>{t("sleepInsights.learningHistory")}</p>
            )}
            <div className="sleep-insights-axis" aria-hidden="true">
              <span>{label(last30[0].dayKey)}</span>
              <span>{t("common.today")}</span>
            </div>
            <ul className="insights-visually-hidden">
              {last30.map((day) => (
                <li key={day.dayKey}>{caption(day)}</li>
              ))}
            </ul>
          </section>

          <section className="sleep-insights-card">
            <h2>{t("sleepInsights.last15")}</h2>
            <ol className="sleep-insights-weeks">
              {weeks.map((week, index) => (
                <li key={week[0].dayKey}>
                  <h3>
                    {index === 0
                      ? t("sleepInsights.thisWeek")
                      : label(week[0].dayKey)}
                  </h3>
                  <div className="sleep-insights-mini" aria-hidden="true">
                    {week.map((day) => (
                      <span
                        key={day.dayKey}
                        data-missing={day.minutes === null}
                        style={{
                          height:
                            ((day.minutes ?? 0) / scaleMinutes) * 100 + "%",
                        }}
                      />
                    ))}
                  </div>
                  <ul className="insights-visually-hidden">
                    {week.map((day) => (
                      <li key={day.dayKey}>{caption(day)}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </section>
        </details>
      )}
    </>
  );
}

function Trend({ days, scale }: { days: InsightDay[]; scale: number }) {
  const points = days.map(({ minutes }, index) =>
    minutes === null
      ? null
      : {
          x: 5 + (index * 290) / (days.length - 1),
          y: 95 - (minutes / scale) * 85,
        },
  );
  return (
    <svg
      className="sleep-insights-trend"
      viewBox="0 0 300 100"
      aria-hidden="true"
    >
      <path
        className="sleep-insights-gridline"
        d="M5 10h290M5 52.5h290M5 95h290"
      />
      {points.map((point, index) => {
        if (!point) return null;
        const previous = points[index - 1];
        return (
          <g key={days[index].dayKey}>
            {previous && (
              <path
                d={
                  "M" +
                  previous.x +
                  " " +
                  previous.y +
                  "L" +
                  point.x +
                  " " +
                  point.y
                }
              />
            )}
            <circle cx={point.x} cy={point.y} r="2.5" />
          </g>
        );
      })}
    </svg>
  );
}
