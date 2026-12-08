import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useAppStore } from "../stores/appStore";
import { getActiveSleep, getLastCompletedSleep, startSleep, stopSleep, undoSleepAction, type SleepRecord } from "../services/sleepService";
import CareSheet from "../components/CareSheet";
import { getLastFeed, type FeedRecord } from "../services/feedService";
import { getRecentDiaperChanges, type DiaperChange } from "../services/diaperService";
import { subscribeToSleepChanges } from "../services/sleepRealtime";
import { subscribeToFeedChanges } from "../services/feedRealtime";
import SleepyIcon from "../components/SleepyIcon";
import { AnimatedSleepyFox } from "../components/AnimatedSleepyFox";
import FeedModal from "../components/FeedModal";
import SleepModal from "../components/SleepModal";
import DiaperModal from "../components/DiaperModal";
import ActiveSleepEstimate from "../components/ActiveSleepEstimate";
import { getActiveSleepEstimate, sleepEstimateHistoryRevision, subscribeSleepEstimateHistory, type SleepEstimatePresentation } from "../services/sleepEstimateService";
import SoundMonitorPanel from "../components/SoundMonitorPanel";
import SleepPrimaryAction from "../components/SleepPrimaryAction";
import HomeDayTimeline, { type HomeTimelineEvent } from "../components/HomeDayTimeline";
import { useAnalyticsData } from "../hooks/useAnalyticsData";
import { useHomeTimelineDiapers } from "../hooks/useHomeTimelineDiapers";
import { computeNextFeedSide } from "../analytics/home";
import { useNextSleepPrediction } from "../hooks/useNextSleepPrediction";
import { getNextSleepWindow } from "../analytics/nextSleep";
import { calculateDailySleepForecast } from "../analytics/dailySleepForecast";
import { ageInDays } from "../analytics/localDate";
import { feedTypeLabel, formatClock, formatSleepRange, sameDay, sideLabel } from "../lib/format";
import { formatHomeDuration } from "../lib/homePresentation";
import { clipTimelineSpan, homeTimelineDay, timelineContinuationOnsets } from "../lib/homeDayTimeline";
import { LOCALES, useTranslation } from "../i18n";
import "./SleepButton.css";
import "./Home.css";

const HOME_VIEW_KEY = "sleepy.home.view";
type HomeView = "wheel" | "timeline";

function readHomeView(): HomeView {
  try { return localStorage.getItem(HOME_VIEW_KEY) === "timeline" ? "timeline" : "wheel"; }
  catch { return "wheel"; }
}

export default function Home() {
  const currentBabyId = useAppStore(state => state.currentBabyId);
  const babies = useAppStore(state => state.babies);
  const setCurrentBabyId = useAppStore(state => state.setCurrentBabyId);
  const { t } = useTranslation();
  const isDefault = useAppStore(state => state.visualTheme === "default");
  const [{ view, timelineEnabled }, setHomeView] = useState(() => {
    const initialView = readHomeView();
    return { view: initialView, timelineEnabled: initialView === "timeline" };
  });

  function chooseView(next: HomeView) {
    setHomeView(previous => ({ view: next, timelineEnabled: previous.timelineEnabled || next === "timeline" }));
    try { localStorage.setItem(HOME_VIEW_KEY, next); }
    catch { /* The current choice still works when storage is unavailable. */ }
  }

  return <main className="home-page home-minimal">
    <div className="home-top">
      <header className={isDefault && babies.length > 0 ? "home-header home-header-profile" : "home-header"}>
        <h1>{t("common.appName")}</h1>
        {babies.length > 0 && <label className="home-baby-select">
          <span className="sr-only">{t("home.changeBaby", { name: babies.find(baby => baby.id === currentBabyId)?.name ?? "" })}</span>
          {isDefault && <span className="home-baby-avatar"><SleepyIcon name="baby" /></span>}
          <select value={currentBabyId ?? ""} onChange={event => setCurrentBabyId(event.target.value)}>
            {!currentBabyId && <option value="" disabled>&mdash;</option>}
            {babies.map(baby => <option key={baby.id} value={baby.id}>{baby.name}</option>)}
          </select>
          {isDefault && <SleepyIcon name="chevron" className="home-baby-chevron" />}
        </label>}
      </header>
      <div className="home-view-switch" role="group" aria-label={t("home.viewLabel")}>
        <button type="button" aria-pressed={view === "wheel"} onClick={() => chooseView("wheel")}>{t("home.viewWheel")}</button>
        <button type="button" aria-pressed={view === "timeline"} onClick={() => chooseView("timeline")}>{t("home.viewTimeline")}</button>
      </div>
    </div>
    <HomeActivity key={currentBabyId} view={view} timelineEnabled={timelineEnabled} />
  </main>;
}

function HomeActivity({ view, timelineEnabled }: { view: HomeView; timelineEnabled: boolean }) {
  const { t, lang } = useTranslation();
  const isDefault = useAppStore(state => state.visualTheme === "default");
  const currentBabyId = useAppStore(state => state.currentBabyId);
  const currentBaby = useAppStore(state => state.babies.find(baby => baby.id === currentBabyId));
  const [activeSleep, setActiveSleep] = useState<SleepRecord | null>(null);
  const [lastSleep, setLastSleep] = useState<SleepRecord | null>(null);
  const [lastFeed, setLastFeed] = useState<FeedRecord | null>(null);
  const [lastDiaper, setLastDiaper] = useState<DiaperChange | null>(null);
  const [editingSleep, setEditingSleep] = useState<SleepRecord | null>(null);
  const [feedEditor, setFeedEditor] = useState<{ feed: FeedRecord | null } | null>(null);
  const [diaperEditor, setDiaperEditor] = useState<{ change: DiaperChange | null } | null>(null);
  const [diaperSaved, setDiaperSaved] = useState(false);
  const [loading, setLoading] = useState(Boolean(currentBabyId));
  const [saving, setSaving] = useState(false);
  const [sleepActionError, setSleepActionError] = useState<string | null>(null);
  const [undo, setUndo] = useState<SleepRecord | null>(null);
  const [forecastOpen, setForecastOpen] = useState<string | null>(null);
  const [yesterday, setYesterday] = useState(false);
  const timelineVisible = view === "timeline";
  useEffect(() => {
    if (!undo) return;
    const timeout = window.setTimeout(() => setUndo(null), 12000);
    return () => window.clearTimeout(timeout);
  }, [undo]);
  const [now, setNow] = useState(Date.now);
  const { sessions, active, feeds, sleepRows, feedRows, reloadFeeds } = useAnalyticsData(currentBabyId);
  const nextSleep = useNextSleepPrediction(sessions, active, now, currentBaby?.birth_date, true);
  const windowEstimate = !activeSleep && getNextSleepWindow(nextSleep, now);
  const forecast = windowEstimate && windowEstimate.phase !== "expired" ? windowEstimate : null;
  const forecastMinute = Math.ceil(now / 60000) * 60000;
  const forecastAge = ageInDays(currentBaby?.birth_date, forecastMinute);
  const upcomingWindow = forecast?.phase === "upcoming";
  const dayForecast = useMemo(() => {
    if (!timelineVisible) return null;
    const current = activeSleep ? { id: activeSleep.id, startMs: Date.parse(activeSleep.starttime) } :
      active?.id === lastSleep?.id ? null : active;
    if (!current && !upcomingWindow) return null;
    return calculateDailySleepForecast({ sessions, active: current, now: forecastMinute, nextSleep, ageDays: forecastAge });
  }, [timelineVisible, activeSleep, active, lastSleep?.id, upcomingWindow, sessions, forecastMinute, nextSleep, forecastAge]);
  const nextFeedSide = computeNextFeedSide(feeds);
  const today = homeTimelineDay(now);
  const day = yesterday ? homeTimelineDay(today.start - 1) : today;
  const { rows: timelineDiapers, refresh: refreshTimelineDiapers } = useHomeTimelineDiapers(
    currentBabyId, day.start, day.end, timelineVisible, timelineVisible,
  );

  const sleepRequest = useRef(0);
  const feedRequest = useRef(0);
  const diaperRequest = useRef(0);

  async function loadSleepData() {
    if (!currentBabyId) return;
    const request = ++sleepRequest.current;
    const [current, previous] = await Promise.all([getActiveSleep(currentBabyId), getLastCompletedSleep(currentBabyId)]);
    if (request !== sleepRequest.current) return;
    setActiveSleep(current?.baby_id === currentBabyId ? current : null);
    setLastSleep(previous?.baby_id === currentBabyId ? previous : null);
  }

  async function loadFeedData() {
    if (!currentBabyId) return;
    const request = ++feedRequest.current;
    const feed = await getLastFeed(currentBabyId);
    if (request === feedRequest.current) setLastFeed(feed?.baby_id === currentBabyId ? feed : null);
  }

  async function loadDiaperData() {
    if (!currentBabyId) return;
    const request = ++diaperRequest.current;
    const [change] = await getRecentDiaperChanges(currentBabyId, 1);
    if (request === diaperRequest.current) setLastDiaper(change?.baby_id === currentBabyId ? change : null);
  }

  useEffect(() => {
    if (!currentBabyId) return;
    const report = (error: unknown) => console.error("Failed loading Home:", error);
    const refreshSleep = () => loadSleepData().catch(report);
    const refreshFeed = () => loadFeedData().catch(report);
    const refresh = () => {
      void refreshSleep().then(() => setLoading(false));
      void refreshFeed();
      void loadDiaperData().catch(report);
    };
    const refreshIfVisible = () => { if (document.visibilityState === "visible") refresh(); };
    refresh();
    const unsubscribeSleep = subscribeToSleepChanges(currentBabyId, refreshSleep);
    const unsubscribeFeed = subscribeToFeedChanges(currentBabyId, refreshFeed);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("focus", refreshIfVisible);
    return () => {
      unsubscribeSleep();
      unsubscribeFeed();
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("focus", refreshIfVisible);
    };
    // These readers close over the baby ID. The parent remounts this view on a baby switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBabyId]);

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

  function openDiaper(change: DiaperChange | null = null) {
    setDiaperSaved(false);
    setDiaperEditor({ change });
  }

  function feedDescription(feed: FeedRecord) {
    const typeLabel = feedTypeLabel(feed.feedtype, lang);

    if (feed.feedtype === "bottle") {
      return feed.amountml != null ? `${typeLabel} \u00b7 ${feed.amountml} ml` : typeLabel;
    }

    if (feed.feedtype === "breast") {
      const side = sideLabel(feed.side, lang);
      return side ? `${typeLabel} \u00b7 ${side}` : typeLabel;
    }

    return typeLabel;
  }

  const completedSleepEnd = lastSleep?.endtime;
  const clock = (timestamp: number) => formatClock(timestamp, lang);
  const recentSleep = lastSleep && completedSleepEnd ? {
    record: lastSleep,
    timestamp: completedSleepEnd,
    start: Date.parse(lastSleep.starttime),
    end: Date.parse(completedSleepEnd),
  } : null;
  const recentSleepDuration = recentSleep
    ? formatHomeDuration(recentSleep.record.durationminutes ?? (recentSleep.end - recentSleep.start) / 60000, lang)
    : null;
  const recentRows: RecentRowProps[] = [];
  if (recentSleep) {
    const endsToday = sameDay(recentSleep.end, now);
    const crossesMidnight = !sameDay(recentSleep.start, recentSleep.end);
    const offsetChanges = new Date(recentSleep.start).getTimezoneOffset() !== new Date(recentSleep.end).getTimezoneOffset();
    const day = endsToday ? "" : new Intl.DateTimeFormat(LOCALES[lang], { day: "numeric", month: "short" }).format(recentSleep.end);
    recentRows.push({
      kind: "sleep", label: t("common.sleep"), editLabel: t("sleep.editTitle"),
      timestamp: recentSleep.timestamp, time: [day, clock(recentSleep.end)].filter(Boolean).join(" "),
      detail: <>
        {recentSleepDuration}
        {offsetChanges ? <> · {formatSleepRange(recentSleep.start, recentSleep.end, now, lang)}</> :
          (crossesMidnight || !endsToday) && <> · <span className="home-recent-range">{clock(recentSleep.start)}–{clock(recentSleep.end)}</span></>}
      </>,
      onEdit: () => setEditingSleep(recentSleep.record),
    });
  }
  if (lastFeed) recentRows.push({
    kind: "feed", label: t("diaper.feed"), editLabel: t("feeding.editTitle"),
    timestamp: lastFeed.starttime, time: clock(Date.parse(lastFeed.starttime)), detail: feedDescription(lastFeed),
    onEdit: () => setFeedEditor({ feed: lastFeed }),
  });
  if (lastDiaper) recentRows.push({
    kind: "diaper", label: t("diaper.label"), editLabel: t("diaper.edit"), timestamp: lastDiaper.changed_at,
    time: clock(Date.parse(lastDiaper.changed_at)),
    detail: t(lastDiaper.type === "both" ? "diaper.historyBoth" : `diaper.${lastDiaper.type}`),
    onEdit: () => openDiaper(lastDiaper),
  });
  recentRows.sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp));

  const timelineEvents: HomeTimelineEvent[] = [];
  if (timelineEnabled && currentBabyId) {
    const recordedSleeps = new Map(sleepRows.map(row => [row.id, row]));
    const activeId = activeSleep?.id ?? active?.id;
    if (lastSleep) recordedSleeps.set(lastSleep.id, lastSleep);
    if (activeSleep) recordedSleeps.set(activeSleep.id, activeSleep);
    for (const sleep of recordedSleeps.values()) {
      if (sleep.baby_id !== currentBabyId || sleep.deleted_at || (!sleep.endtime && activeId && sleep.id !== activeId)) continue;
      const start = Date.parse(sleep.starttime);
      const end = sleep.endtime ? Date.parse(sleep.endtime) : now;
      const span = clipTimelineSpan(start, Math.min(end, now), day.start, day.end);
      if (!span) continue;
      const time = sleep.endtime ? formatSleepRange(start, end, now, lang) :
        t("home.startedAt", { time: clock(start) });
      timelineEvents.push({ id: `sleep-${sleep.id}`, kind: "sleep", ...span,
        label: `${t(sleep.endtime ? "common.sleep" : "common.sleeping")} · ${time}`, onOpen: () => setEditingSleep(sleep) });
    }
    const recordedFeeds = new Map(feedRows.map(row => [row.id, row]));
    if (lastFeed) recordedFeeds.set(lastFeed.id, lastFeed);
    for (const feed of recordedFeeds.values()) {
      const start = Date.parse(feed.starttime);
      if (feed.baby_id !== currentBabyId || feed.deleted_at || !(start >= day.start && start <= now && start < day.end)) continue;
      timelineEvents.push({ id: `feed-${feed.id}`, kind: "feed", start, end: start,
        label: `${feedDescription(feed)} · ${clock(start)}`, onOpen: () => setFeedEditor({ feed }) });
    }
    for (const diaper of timelineDiapers) {
      const start = Date.parse(diaper.changed_at);
      if (!(start >= day.start && start <= now && start < day.end)) continue;
      timelineEvents.push({ id: `diaper-${diaper.id}`, kind: "diaper", start, end: start,
        label: `${t("diaper.label")} · ${t(`diaper.${diaper.type}`)} · ${clock(start)}`, onOpen: () => openDiaper(diaper) });
    }
    if (!yesterday && forecast) {
      const span = clipTimelineSpan(forecast.opensAt, forecast.expiresAt, day.start, day.end);
      if (span) timelineEvents.push({ id: "forecast", kind: "forecast", ...span,
        label: t("home.estimatedOnset", { range: `${clock(forecast.opensAt)}–${clock(forecast.expiresAt)}` }),
        openWindow: forecast.phase === "underway", onOpen: () => setForecastOpen("next") });
    }
    for (const nap of timelineContinuationOnsets(yesterday ? null : dayForecast, now)) {
      const { earliestMs, latestMs } = nap.onset;
      const span = clipTimelineSpan(earliestMs, latestMs, day.start, day.end);
      if (!span) continue;
      const id = `forecast-${nap.id}`;
      timelineEvents.push({ id, kind: "forecast", ...span,
        label: t("home.estimatedOnset", { range: `${clock(earliestMs)}–${clock(latestMs)}` }),
        onOpen: () => setForecastOpen(id) });
    }
  }
  const selectedOnset = timelineEvents.find(event => event.kind === "forecast" && event.id === forecastOpen);

  const sleepActionBusy = useRef(false);
  async function handleSleep(minutesAgo = 0): Promise<boolean> {
    if (sleepActionBusy.current || saving || loading) return false;
    sleepActionBusy.current = true;
    const restoreActionFocus = Boolean(document.activeElement?.closest(".home-sleep-actions"));
    try {
      setSleepActionError(null);
      setUndo(null);
      setSaving(true);

      if (activeSleep) {
        await stopSleep(
          activeSleep.id,
          activeSleep.starttime,
          minutesAgo, setUndo
        );
      } else {
        if (!currentBabyId) {
          return false;
        }

        await startSleep(
          currentBabyId,
          minutesAgo, setUndo
        );
      }

      await loadSleepData();
      if (restoreActionFocus) requestAnimationFrame(() => {
        if (!document.hidden) document.querySelector<HTMLButtonElement>(".home-sleep-actions > .sleep-action")?.focus({ preventScroll: true });
      });
      return true;
    } catch (error) {
      const safeMessages = [t("sleepStart.overlap"), t("sleepStart.invalid"), t("errors.endTimeAfterStart")];
      setSleepActionError(error instanceof Error && safeMessages.includes(error.message) ? error.message : t("errors.couldNotSaveSleep"));
      console.error(
        "Sleep action failed:",
        error
      );
      return false;
    } finally {
      sleepActionBusy.current = false;
      setSaving(false);
    }
  }

  async function handleUndo() {
    if (!undo || sleepActionBusy.current) return;
    sleepActionBusy.current = true;
    setSaving(true);
    setUndo(null);
    try {
      await undoSleepAction(undo);
    } catch {
      setSleepActionError(t("care.failed"));
    } finally {
      try { await loadSleepData(); }
      catch { setSleepActionError(t("log.loadError")); }
      sleepActionBusy.current = false;
      setSaving(false);
    }
  }

  return <>
    {timelineEnabled && <div className="home-timeline-panel" hidden={!timelineVisible}>
      <HomeDayTimeline yesterday={yesterday} onDayChange={setYesterday} {...day} now={now} visible={timelineVisible} events={timelineEvents} />
    </div>}
    {!timelineVisible && <section className="home-current" data-sleeping={Boolean(activeSleep)} data-forecast={Boolean(forecast && !loading)} aria-labelledby="home-current-title">
      {isDefault && <div className="home-orb-visual">
        <svg className="home-orb-ring" aria-hidden="true" viewBox="0 0 200 200">
          <defs>
            <path id="home-ring-arc" d="M 28 163 A 96 96 0 1 1 172 163" />
            <linearGradient id="home-ring-base" x2="1" y2="1">
              <stop stopColor="#ad94d3" /><stop offset=".55" stopColor="#c9a8ce" /><stop offset="1" stopColor="#e6b6c6" />
            </linearGradient>
            <linearGradient id="home-ring-warm" x2="1" y2="1">
              <stop stopColor="var(--orb-warm)" /><stop offset=".6" stopColor="var(--orb-pink)" /><stop offset="1" stopColor="var(--orb-warm)" />
            </linearGradient>
          </defs>
          <g fill="none" strokeWidth="2.6" strokeLinecap="round">
            <use href="#home-ring-arc" stroke="url(#home-ring-base)" />
            <use className="home-ring-cool" href="#home-ring-arc" stroke="var(--orb-cool)" />
            <use className="home-ring-pulse" href="#home-ring-arc" stroke="url(#home-ring-warm)" />
          </g>
          <circle className="home-orb-now" cx="183" cy="148" r="3.4" />
        </svg>
        <RecentOrbMarkers now={now} sleep={completedSleepEnd} feed={lastFeed?.starttime} diaper={lastDiaper?.changed_at} />
        <AnimatedSleepyFox sleeping={Boolean(activeSleep)} />
      </div>}
      {isDefault && !loading && !activeSleep && completedSleepEnd && <div className="home-awake-summary">
        <span className="home-awake-label">{t("home.awakeFor")}</span>
        <strong className="home-awake-duration">{formatHomeDuration(Math.floor(Math.max(0, now - Date.parse(completedSleepEnd)) / 60000), lang)}</strong>
      </div>}
      {!loading && forecast?.phase === "underway" ? (
        <h2 id="home-current-title" className="home-window-underway">
          <SleepyIcon name="sleep" />
          {t("home.nextSleepUnderway")}
        </h2>
      ) : (
        <h2 id="home-current-title">{t(activeSleep ? (isDefault ? "home.sleepingFor" : "common.sleeping") :
          forecast?.phase === "upcoming" && !loading ? "home.nextSleepIn" : "home.nextSleepTitle")}</h2>
      )}
      {loading ? <p>{t("common.loading")}</p> : activeSleep ? <>
        <p className="home-current-value">{formatHomeDuration(Math.floor(Math.max(0, now - Date.parse(activeSleep.starttime)) / 60000), lang)}</p>
        <button type="button" className="home-started" onClick={() => setEditingSleep(activeSleep)}>
          {t("home.startedAt", { time: clock(Date.parse(activeSleep.starttime)) })} <SleepyIcon name="edit" />
        </button>
      </> : forecast ? <>
        {forecast.phase === "upcoming" && <p className="home-current-value">{t("home.nextSleepMinutes", { minutes: forecast.minutes })}</p>}
        <p className="home-onset-range">{t("home.estimatedOnset", { range: `${clock(forecast.opensAt)}–${clock(forecast.expiresAt)}` })}</p>
        {forecast.phase === "upcoming" && forecast.preparing && <p className="home-preparation">{t("home.sleepPreparation")}</p>}
      </> : <p>{t(windowEstimate && windowEstimate.phase === "expired" ? "home.nextSleepExpired" : "home.nextSleepLearning")}</p>}
      {!loading && !activeSleep && !active && <button type="button" className="forecast-trigger" aria-haspopup="dialog"
        aria-label={t("care.forecast")} onClick={() => setForecastOpen("next")} />}
    </section>}
    {forecastOpen && <CareSheet title={t("care.forecast")} onClose={() => setForecastOpen(null)}>
      {selectedOnset ? <>
        <p>{selectedOnset.label}</p>
        <p>{t("sleepWave.onsetNote")}</p>
        <p>{t("sleepWave.forecastNote")}</p>
      </> : forecastOpen === "next" && forecast ? <>
        {timelineVisible && <p>{t("home.estimatedOnset", { range: `${clock(forecast.opensAt)}–${clock(forecast.expiresAt)}` })}</p>}
        {timelineVisible && <p>{t("sleepWave.onsetNote")}</p>}
        <p>{t("care.basis", { count: nextSleep.sampleSize })}</p>
        {nextSleep.peak && <p>{t("home.mostLikely", { time: clock(nextSleep.peak.peakTime) })}</p>}
        {nextSleep.typicalAwakeMinutes && <p>{t("care.typical")} · {formatHomeDuration(nextSleep.typicalAwakeMinutes.min, lang)}
          {nextSleep.typicalAwakeMinutes.max !== nextSleep.typicalAwakeMinutes.min && <>–{formatHomeDuration(nextSleep.typicalAwakeMinutes.max, lang)}</>}</p>}
      </> : <p>{t(nextSleep.status === "sleeping" ? "analysis.prediction.sleepingNowDescription" : "analysis.prediction.unavailableDescription")}</p>}
    </CareSheet>}
    <div className="home-quick-actions">
      <SleepPrimaryAction key={`${currentBabyId}:${activeSleep?.id ?? "awake"}:${activeSleep?.starttime ?? lastSleep?.endtime ?? ""}`} ending={Boolean(activeSleep)}
        after={activeSleep ? Date.parse(activeSleep.starttime) : completedSleepEnd ? Date.parse(completedSleepEnd) : null}
        babyName={currentBaby?.name ?? t("common.appName")} disabled={loading || saving || !currentBabyId || Boolean(activeSleep && activeSleep.baby_id !== currentBabyId)}
        saving={saving} awakeActions={<>
          <button type="button" className="secondary-button" disabled={loading || !currentBabyId} onClick={() => openDiaper()}>
            <SleepyIcon name="diaper" />
            {t("diaper.label")}
          </button>
          <button type="button" className="secondary-button" disabled={loading || !currentBabyId} onClick={() => setFeedEditor({ feed: null })}>
            <SleepyIcon name="feed" />
            {t("diaper.feed")}
          </button>
        </>} onCommit={handleSleep} />
      {sleepActionError && <p role="alert">{sleepActionError}</p>}
      {undo && <div className="sleep-undo"><span role="status">{t(undo.endtime ? "care.ended" : "care.started")}</span>
        <button type="button" disabled={saving} onClick={handleUndo}>{t("care.undo")}</button></div>}
      {diaperSaved && <p role="status">{t("diaper.saved")}</p>}
    </div>

    {!timelineVisible && <section className="home-recent" aria-labelledby="home-recent-title">
      <h2 id="home-recent-title">{t("common.recent")}</h2>
      {recentRows.length ? <ul className="home-recent-list" role="list">
        {recentRows.map(row => <RecentRow key={row.kind} {...row} />)}
      </ul> : <p className="home-recent-empty">{t(loading ? "common.loading" : "log.empty")}</p>}
    </section>}

    <SoundMonitorPanel sleep={activeSleep} showControls={false} />

    {editingSleep && <SleepModal allowDelete sleep={editingSleep} onClose={() => setEditingSleep(null)} onSaved={loadSleepData}
      activeDetails={activeSleep?.id === editingSleep.id && <CurrentSleepEstimate sleep={activeSleep} now={now} />}
      completedDetails={recentSleep?.record.id === editingSleep.id && <dl className="home-sleep-record-details">
        <div><dt>{t("home.recordedSleepDuration")}</dt><dd>{recentSleepDuration}</dd></div>
        {editingSleep.note?.trim() && <div><dt>{t("home.recordedSleepNote")}</dt><dd>{editingSleep.note}</dd></div>}
      </dl>} />}
    {diaperEditor && currentBabyId && <DiaperModal allowDelete babyId={currentBabyId} change={diaperEditor.change ?? undefined}
      onClose={() => setDiaperEditor(null)} onSaved={() => {
        setDiaperEditor(null);
        setDiaperSaved(true);
        void loadDiaperData().catch(error => console.error("Failed loading latest diaper:", error));
        void refreshTimelineDiapers();
      }} />}
    {feedEditor && <FeedModal allowDelete feed={feedEditor.feed} nextSide={nextFeedSide} onClose={() => setFeedEditor(null)} onSaved={async () => {
      await loadFeedData();
      if (timelineVisible) void reloadFeeds().catch(error => console.warn("Could not refresh Home timeline feeds", error));
    }} />}
  </>;
}

function RecentOrbMarkers({ now, sleep, feed, diaper }: {
  now: number;
  sleep?: string | null;
  feed?: string | null;
  diaper?: string | null;
}) {
  const latest = { sleep, feed, diaper };
  const recent = (["sleep", "feed", "diaper"] as const)
    .map(kind => ({ kind, time: Date.parse(latest[kind] ?? "") }))
    .filter(event => event.time <= now && now - event.time <= 24 * 60 * 60 * 1000)
    .sort((a, b) => a.time - b.time);

  if (recent.length < 2) return null;
  return <div className="home-orb-markers" aria-hidden="true">
    {recent.map(event => <SleepyIcon key={event.kind} name={event.kind} />)}
  </div>;
}

type RecentRowProps = {
  kind: "sleep" | "feed" | "diaper";
  label: string;
  editLabel: string;
  timestamp: string;
  time: string;
  detail: ReactNode;
  onEdit: () => void;
};

function RecentRow({ kind, label, editLabel, timestamp, time, detail, onEdit }: RecentRowProps) {
  return <li data-kind={kind}>
    <button type="button" className="home-recent-row" aria-haspopup="dialog" onClick={onEdit}>
      <span className="home-recent-icon"><SleepyIcon name={kind} /></span>
      <strong className="home-recent-label"><span className="sr-only">{editLabel}. </span>{label}</strong>
      <time className="home-recent-time" dateTime={timestamp}>{time}</time>
      <span className="home-recent-detail">{detail}</span>
      <SleepyIcon className="home-recent-chevron" name="chevron" />
    </button>
  </li>;
}

function CurrentSleepEstimate({ sleep, now }: { sleep: SleepRecord; now: number }) {
  const revision = useSyncExternalStore(subscribeSleepEstimateHistory, sleepEstimateHistoryRevision, sleepEstimateHistoryRevision);
  const [estimate, setEstimate] = useState<{ sleep: SleepRecord; presentation: SleepEstimatePresentation } | null>(null);
  useEffect(() => {
    let current = true;
    void getActiveSleepEstimate(sleep).then(presentation => {
      if (current) setEstimate({ sleep, presentation });
    }).catch(error => console.error("Failed loading current sleep estimate:", error));
    return () => { current = false; };
  }, [sleep, revision]);
  if (estimate?.sleep !== sleep) return null;
  return <ActiveSleepEstimate presentation={estimate.presentation} sleepStartedAt={sleep.starttime} now={now} />;
}
