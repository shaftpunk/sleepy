import PendingPanel from "../offline/PendingPanel";
import { usePending } from "../offline/usePending";
import {useQuestion} from "../useQuestion";
import {Summary} from "../Breaks";
import {episode} from "../episodes";
import { useSettling } from "../settling/useSettling";
import { minutes, type Command } from "../settling/attempt";
import SleepTimeSheet from "../components/SleepTimeSheet";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useAppStore } from "../stores/appStore";
import { getActiveSleep, getLastCompletedSleep, startSleep, stopSleep, undoSleepAction, type SleepRecord } from "../services/sleepService";
import { getLastFeed, getLastSidedBreastFeed, type FeedRecord } from "../services/feedService";
import { normalizeFeedRows } from "../analytics/normalize";
import { ANALYTICS_WINDOW_DAYS } from "../services/sleepHistoryCache";
import { onAppActive } from "../lib/appLifecycle";
import { getRecentDiaperChanges, type DiaperChange } from "../services/diaperService";
import { subscribeToSleepChanges } from "../services/sleepRealtime";
import { subscribeToFeedChanges } from "../services/feedRealtime";
import { subscribeHomeDiapers } from "../hooks/subscribeHomeDiapers";
import SleepyIcon from "../components/SleepyIcon";
import FeedModal from "../components/FeedModal";
import SleepModal from "../components/SleepModal";
import DiaperModal from "../components/DiaperModal";
import ActiveSleepEstimate from "../components/ActiveSleepEstimate";
import { getActiveSleepEstimate, sleepEstimateHistoryRevision, subscribeSleepEstimateHistory, type SleepEstimatePresentation } from "../services/sleepEstimateService";
import {useFeatureAccess} from "../entitlements/preview"
import {useSoundStore} from "../stores/soundStore"
import SoundMonitorPanel from "../components/SoundMonitorPanel";
import GuardianConsentPrompt from "../components/GuardianConsentPrompt";
import { useAuth } from "../auth/AuthProvider";
import SleepPrimaryAction from "../components/SleepPrimaryAction";
import { useAnalyticsData } from "../hooks/useAnalyticsData";
import { computeNextFeedSide } from "../analytics/home";
import { useNextSleepPrediction } from "../hooks/useNextSleepPrediction";
import { sessionGeneration } from "../auth/sessionLifecycle";
import { getNextSleepWindow } from "../analytics/nextSleep";
import { calculateDailySleepForecast } from "../analytics/dailySleepForecast";
import { ageInDays } from "../analytics/localDate";
import { feedTypeLabel, formatClock, formatSleepRange, sameDay, sideLabel } from "../lib/format";
import { formatHomeDuration } from "../lib/homePresentation";
import { LOCALES, useTranslation } from "../i18n";
import { Link } from "react-router-dom";
import SleepClock from "../components/home-clock/SleepClock";
import "./SleepButton.css";
import "./Home.css";
import "../components/home-clock/SleepClock.css";

const noHistory: never[] = [];

export default function Home() {
  const currentBabyId = useAppStore(state => state.currentBabyId);
  const babies = useAppStore(state => state.babies);
  const setCurrentBabyId = useAppStore(state => state.setCurrentBabyId);
  const { t } = useTranslation();
  const { user } = useAuth();
  return <main className="home-page home-minimal clock-home">
    <div className="home-top">
      <header className={babies.length > 0 ? "home-header home-header-profile" : "home-header"}>
        <h1>{t("common.appName")}</h1>
        {babies.length > 0 && <label className="home-baby-select">
          <span className="sr-only">{t("home.changeBaby", { name: babies.find(baby => baby.id === currentBabyId)?.name ?? "" })}</span>
          <span className="home-baby-avatar"><SleepyIcon name="baby" /></span>
          <select value={currentBabyId ?? ""} onChange={event => setCurrentBabyId(event.target.value)}>
            {!currentBabyId && <option value="" disabled>&mdash;</option>}
            {babies.map(baby => <option key={baby.id} value={baby.id}>{baby.name}</option>)}
          </select>
          <SleepyIcon name="chevron" className="home-baby-chevron" />
        </label>}
      </header>
      <Link className="clock-bell" to="/settings/notifications" aria-label={t("settings.tabNotifications")}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
          <path d="M18 9a6 6 0 0 0-12 0c0 7-2.5 6-2.5 9h17C20.5 15 18 16 18 9ZM10 20a2.2 2.2 0 0 0 4 0M12 2v1"/>
        </svg>
      </Link>
    </div>
    {user && babies.length > 0 && <GuardianConsentPrompt userId={user.id} />}
    <HomeActivity key={currentBabyId} />
  </main>;
}

function offlineSleep(c: Command): SleepRecord {
  return {
    id:c.p_id, baby_id:c.p_baby, starttime:c.p_at, endtime:null,
    created_by_user_id:c.p_owner, updated_by_user_id:c.p_owner, deleted_at:null,
    deleted_by_user_id:null, sleep_type:"sleep", durationminutes:null, rate:null
  };
}

function HomeActivity() {
  const offline = usePending();
  const canUse = useFeatureAccess();
  const soundEnabled=useSoundStore(s=>s.enabled)
  const [soundFor,setSoundFor]=useState<string>()
  const { t, lang } = useTranslation();
  const currentBabyId = useAppStore(state => state.currentBabyId);
  const currentBaby = useAppStore(state => state.babies.find(baby => baby.id === currentBabyId));
  const breaks=useQuestion(currentBabyId,currentBaby?.name??"");
  const [serverSleep, setActiveSleep] = useState<SleepRecord | null>(null);
  const settling = useSettling(currentBabyId);
  const [adjust, setAdjust] = useState<string>();
  const attempt = settling.latest;
  const wake = settling.queue.findLast(c => c.p_action === "wake");
  const pending = settling.queue.findLast(c => c.p_action === "finish" && !settling.queue.some(w => w.p_id===c.p_id && w.p_action==="wake"));
  const activeSleep = useMemo<SleepRecord | null>(() => (serverSleep?.id === wake?.p_id ? null : serverSleep) ?? (pending ? offlineSleep(pending) : null), [serverSleep, pending, wake]);
  const underway = !activeSleep && attempt?.status === "active" ? attempt : null;
  const since = underway ? Date.parse(underway.started_at) : null;
  const took = attempt?.status === "success" && attempt.sleep_id === activeSleep?.id &&
    Date.parse(attempt.ended_at!) === Date.parse(activeSleep.starttime) ? minutes(attempt) : null;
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
  const [addingSleep, setAddingSleep] = useState(false);
  useEffect(() => {
    if (!undo) return;
    const timeout = window.setTimeout(() => setUndo(null), 12000);
    return () => window.clearTimeout(timeout);
  }, [undo]);
  const [now, setNow] = useState(Date.now);
  const { sessions, active, sleepRows, isSleepHistoryCurrent } = useAnalyticsData(currentBabyId);
  // Only the latest breast feed with a side in the analysis window feeds the
  // next-side suggestion; Home no longer downloads 35 days of feeds for it.
  const [sidedFeed, setSidedFeed] = useState<Pick<FeedRecord, "id" | "baby_id" | "starttime" | "feedtype" | "side"> | null>(null);
  const planning = canUse("advanced_analysis");
  const nextSleep = useNextSleepPrediction(planning ? sessions : noHistory, planning ? active : null, now, currentBaby?.birth_date, planning);
  const shadowMinute = import.meta.env.VITE_PREDICTION_SHADOW === "true" && lastSleep?.endtime
    ? Math.floor((now - Date.parse(lastSleep.endtime)) / 60000) : -1;
  useEffect(() => {
    if (!planning || import.meta.env.VITE_PREDICTION_SHADOW !== "true" || wake || loading || saving || active || activeSleep ||
        !currentBabyId || lastSleep?.baby_id !== currentBabyId || !lastSleep.endtime ||
        document.visibilityState !== "visible" || !isSleepHistoryCurrent()) return;
    const captured = Date.now();
    const elapsed = Math.floor((captured - Date.parse(lastSleep.endtime)) / 60000);
    if (!(elapsed >= 0) || elapsed !== shadowMinute) return;
    const snapshot = { baby: currentBabyId, id: lastSleep.id, start: lastSleep.starttime, end: lastSleep.endtime,
      birth: currentBaby?.birth_date ?? "", sessions, next: nextSleep, captured, generation: sessionGeneration() };
    void import("../shadow/observe").then(async ({ observe }) => {
      const checkpoints = [30, 60, 90, 120].includes(elapsed) ? [0, elapsed] : [0];
      for (const checkpoint of checkpoints) await observe({ ...snapshot, checkpoint });
    }).catch(() => { /* Optional observation must never interrupt Home. */ });
  }, [active, activeSleep, currentBabyId, currentBaby?.birth_date, isSleepHistoryCurrent, lastSleep,
    loading, saving, sessions, nextSleep, shadowMinute, wake, planning]);
  const windowEstimate = !activeSleep && getNextSleepWindow(nextSleep, now);
  const forecast = windowEstimate && windowEstimate.phase !== "expired" ? windowEstimate : null;
  const forecastMinute = Math.ceil(now / 60000) * 60000;
  const forecastAge = ageInDays(currentBaby?.birth_date, forecastMinute);
  const upcomingWindow = forecast?.phase === "upcoming";
  const dayForecast = useMemo(() => {
    if (!planning) return null;
    const current = activeSleep ? { id: activeSleep.id, startMs: Date.parse(activeSleep.starttime) } :
      active?.id === lastSleep?.id ? null : active;
    if (!current && !upcomingWindow) return null;
    return calculateDailySleepForecast({ sessions, active: current, now: forecastMinute, nextSleep, ageDays: forecastAge });
  }, [planning, activeSleep, active, lastSleep?.id, upcomingWindow, sessions, forecastMinute, nextSleep, forecastAge]);
  const nextFeedSide = useMemo(() => computeNextFeedSide(normalizeFeedRows(sidedFeed?.baby_id === currentBabyId ? [sidedFeed as FeedRecord] : [])),
    [sidedFeed, currentBabyId]);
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
    if (request !== feedRequest.current) return;
    setLastFeed(feed?.baby_id === currentBabyId ? feed : null);
    // The newest feed overall is also the newest sided breast feed when it is
    // one; only otherwise is the one-row breast-side lookup needed.
    const from = new Date(Date.now() - ANALYTICS_WINDOW_DAYS * 86400000).toISOString();
    const sided = feed?.baby_id === currentBabyId && feed.feedtype === "breast" && feed.side != null && Date.parse(feed.starttime) >= Date.parse(from)
      ? feed : await getLastSidedBreastFeed(currentBabyId, from);
    if (request === feedRequest.current) setSidedFeed(sided?.baby_id === currentBabyId ? sided : null);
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
    refresh();
    // A burst of Realtime events (start + settling update, split = two rows)
    // becomes one re-read per kind.
    const timers: number[] = [];
    const burst = (run: () => unknown) => {
      let timer: number | undefined;
      return () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { void run(); }, 200);
        timers.push(timer);
      };
    };
    function confirmed(event: Event) {
      const c = (event as CustomEvent<Command>).detail;
      if (c.p_baby !== currentBabyId) return;
      if (c.p_action === "finish") setActiveSleep(row => row ?? offlineSleep(c));
      if (c.p_action === "wake") setActiveSleep(row => row?.id === c.p_id ? null : row);
      void refreshSleep();
    }
    window.addEventListener("sleepy:settled", confirmed);
    const unsubscribeSleep = subscribeToSleepChanges(currentBabyId, burst(refreshSleep));
    const unsubscribeFeed = subscribeToFeedChanges(currentBabyId, burst(refreshFeed));
    const unsubscribeDiapers = subscribeHomeDiapers(currentBabyId, burst(() => loadDiaperData().catch(report)));
    // One coalesced activation instead of visibilitychange + resume + online + focus.
    const unsubscribeActive = onAppActive(refresh);
    return () => {
      window.removeEventListener("sleepy:settled", confirmed);
      unsubscribeSleep();
      unsubscribeFeed();
      unsubscribeDiapers();
      unsubscribeActive();
      timers.forEach(timer => window.clearTimeout(timer));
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
    const offsetChanges = new Date(recentSleep.start).getTimezoneOffset() !== new Date(recentSleep.end).getTimezoneOffset();
    const day = endsToday ? "" : new Intl.DateTimeFormat(LOCALES[lang], { day: "numeric", month: "short" }).format(recentSleep.end);
    recentRows.push({
      kind: "sleep", label: t("common.sleep"), editLabel: t("sleep.editTitle"),
      timestamp: recentSleep.timestamp, time: [day, clock(recentSleep.end)].filter(Boolean).join(" "),
      detail: <>
        {recentSleepDuration}
        {offsetChanges ? <> · {formatSleepRange(recentSleep.start, recentSleep.end, now, lang)}</> :
          <> · <span className="home-recent-range">{clock(recentSleep.start)}–{clock(recentSleep.end)}</span></>}
      </>,
      onEdit: () => setEditingSleep(recentSleep.record),
    });
  }
  if (lastFeed) recentRows.push({
    kind: "feed", label: t("home.clockFeed"), editLabel: t("feeding.editTitle"),
    timestamp: lastFeed.starttime, time: clock(Date.parse(lastFeed.starttime)), detail: feedDescription(lastFeed),
    onEdit: () => setFeedEditor({ feed: lastFeed }),
  });
  if (lastDiaper) recentRows.push({
    kind: "diaper", label: t("diaper.label"), editLabel: t("diaper.edit"), timestamp: lastDiaper.changed_at,
    time: clock(Date.parse(lastDiaper.changed_at)),
    detail: t(lastDiaper.type === "wet" ? "home.clockWet" : lastDiaper.type === "both" ? "diaper.historyBoth" : `diaper.${lastDiaper.type}`),
    onEdit: () => openDiaper(lastDiaper),
  });
  recentRows.sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp));

  const sleepActionBusy = useRef(false);
  function changeSettling(action: "start" | "cancel" | "finish" | "edit" | "wake", offset = 0) {
    try {
      const time = Date.now() - offset * 60000;
      if (completedSleepEnd && time < Date.parse(completedSleepEnd) && action !== "cancel") throw Error();
      settling.submit(action, time);
      if(action==="finish" && underway) breaks.offer(lastSleep,underway.id,new Date(time).toISOString());
      setNow(Date.now());
      if (action !== "edit") requestAnimationFrame(() => {
        if (!document.hidden && useAppStore.getState().currentBabyId === currentBabyId)
          document.querySelector<HTMLButtonElement>(".home-sleep-actions > .sleep-action")?.focus({preventScroll:true});
      });
      setSleepActionError(null);
      setUndo(null);
      return true;
    } catch {
      setSleepActionError(t("errors.couldNotSaveSleep"));
      return false;
    }
  }
  async function handleSleep(minutesAgo = 0): Promise<boolean> {
    if (sleepActionBusy.current || saving || loading) return false;
    sleepActionBusy.current = true;
    const restoreActionFocus = Boolean(document.activeElement?.closest(".home-sleep-actions"));
    try {
      setSleepActionError(null);
      setUndo(null);
      setSaving(true);

      if (!navigator.onLine && currentBabyId && !underway && !pending) {
        const stamp = new Date(Date.now()-minutesAgo*60000).toISOString();
        if (activeSleep && (activeSleep.baby_id!==currentBabyId || Date.parse(stamp)<=Date.parse(activeSleep.starttime)))
          throw Error(t("errors.endTimeAfterStart"));
        await offline.enqueue(currentBabyId,activeSleep ?
          {kind:"wake",id:activeSleep.id,start:activeSleep.starttime,end:stamp} :
          {kind:"sleep",start:stamp,end:null});
        return true;
      }
      if (activeSleep) {
        if (pending && pending.p_id === activeSleep.id) return changeSettling("wake", minutesAgo);
        await stopSleep(
          activeSleep.id,
          activeSleep.starttime,
          minutesAgo, setUndo
        );
      } else {
        if (!currentBabyId) {
          return false;
        }

        if (underway) return changeSettling("finish", minutesAgo);
        await startSleep(
          currentBabyId,
          minutesAgo, row=>{setUndo(row);breaks.offer(lastSleep,row.id,row.starttime)}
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
    {breaks.sheet}
    <PendingPanel refresh={kind=>kind==="feed"?loadFeedData():kind==="diaper"?loadDiaperData():loadSleepData()}/>
    <SleepClock gaps={breaks.rows} sessions={sessions} birth={currentBaby?.birth_date??""} summary={id=>{const item=episode(breaks.rows,id);return item?<Summary item={item}/>:null}} settlingSince={since} took={took} adjust={() => setAdjust(underway?.id)} now={now} babyId={currentBabyId} rows={sleepRows} latest={lastSleep} sleeping={activeSleep}
      loading={loading} next={nextSleep} daily={dayForecast} current={isSleepHistoryCurrent() && !activeSleep && !active}
      edit={row => { if (row.id !== pending?.p_id) setEditingSleep(row); }} add={() => setAddingSleep(true)} />
    <div className="home-quick-actions">
      <SleepPrimaryAction settling={!!underway} key={`${underway?.id ?? ""}:${currentBabyId}:${activeSleep?.id ?? "awake"}:${activeSleep?.starttime ?? lastSleep?.endtime ?? ""}`} ending={Boolean(activeSleep)}
        after={activeSleep ? Date.parse(activeSleep.starttime) : since ?? (completedSleepEnd ? Date.parse(completedSleepEnd) : null)}
        babyName={currentBaby?.name ?? t("common.appName")} disabled={loading || saving || !currentBabyId || Boolean(activeSleep && activeSleep.baby_id !== currentBabyId)}
        saving={saving} awakeActions={<>
          <button type="button" className="secondary-button" disabled={loading || !currentBabyId} onClick={() => openDiaper()}>
            <SleepyIcon name="diaper" />
            {t("diaper.label")}
          </button>
          <button type="button" className="secondary-button" disabled={loading || !currentBabyId} onClick={() => setFeedEditor({ feed: null })}>
            <SleepyIcon name="feed" />
            {t("home.clockFeed")}
          </button>
        </>} onCommit={handleSleep} />
      {!activeSleep && settling.available && !settling.conflict && <button type="button" className="settling-toggle"
        disabled={loading || saving} onClick={() => changeSettling(underway ? "cancel" : "start")}>
        {t(underway ? "settling.cancel" : "settling.start")}
      </button>}
      {adjust && adjust === underway?.id && <SleepTimeSheet settling babyName={currentBaby?.name ?? ""} ending={false}
        after={completedSleepEnd ? Date.parse(completedSleepEnd) : null} disabled={saving}
        onClose={() => setAdjust(undefined)} onCommit={async offset => changeSettling("edit",offset)} />}
      {!!settling.queue.length && <small role="status">{t("settling.pending")}</small>}
      {settling.denied && <p role="alert">{t("settling.denied")}</p>}
      {settling.conflict && <div role="alert">{t("settling.conflict")}
        {settling.conflict.map(c => <p key={c.p_revision}>{t(`settling.${c.p_action}`)} · {new Date(c.p_at).toLocaleString(LOCALES[lang])}</p>)}
        <button className="text-button" onClick={settling.dismiss}>{t("common.close")}</button></div>}
      {sleepActionError && <p role="alert">{sleepActionError}</p>}
      {undo && <div className="sleep-undo"><span role="status">{t(undo.endtime ? "care.ended" : "care.started")}</span>
        <button type="button" disabled={saving} onClick={handleUndo}>{t("care.undo")}</button></div>}
      {diaperSaved && <p role="status">{t("diaper.saved")}</p>}
    </div>

    {activeSleep && activeSleep.baby_id===currentBabyId && (soundEnabled || canUse("sound_monitoring")) &&
      <div className="sleep-sound-entry">
      {soundEnabled && <button type="button" className="text-button" aria-expanded={soundFor===activeSleep.id}
        onClick={()=>setSoundFor(soundFor===activeSleep.id?undefined:activeSleep.id)}>{t("sound.title")}</button>}
      <Link to="/settings/notifications/sound">{t(soundEnabled?"sleepInsights.preferences":"sound.title")} ›</Link>
      </div>}
    <SoundMonitorPanel inline sleep={activeSleep} showControls={!!activeSleep && soundFor===activeSleep.id && activeSleep.baby_id===currentBabyId} />

    <section className="home-recent" aria-labelledby="home-recent-title">
      <div className="activity-heading"><h2 id="home-recent-title">{t("home.activity")}</h2>
        <Link to="/log">{t("home.seeAll")} <SleepyIcon name="chevron" /></Link></div>
      {recentRows.length ? <ul className="home-recent-list" role="list">
        {recentRows.map(row => <RecentRow key={row.kind} {...row} />)}
      </ul> : <p className="home-recent-empty">{t(loading ? "common.loading" : "log.empty")}</p>}
    </section>



    {addingSleep && <SleepModal onClose={() => setAddingSleep(false)} onSaved={loadSleepData} />}
    {editingSleep && <SleepModal allowDelete sleep={editingSleep} onClose={() => setEditingSleep(null)} onSaved={loadSleepData}
      activeDetails={canUse("advanced_analysis") && activeSleep?.id === editingSleep.id && <CurrentSleepEstimate sleep={activeSleep} now={now} />}
      completedDetails={recentSleep?.record.id === editingSleep.id && <dl className="home-sleep-record-details">
        <div><dt>{t("home.recordedSleepDuration")}</dt><dd>{recentSleepDuration}</dd></div>
        {editingSleep.note?.trim() && <div><dt>{t("home.recordedSleepNote")}</dt><dd>{editingSleep.note}</dd></div>}
      </dl>} />}
    {diaperEditor && currentBabyId && <DiaperModal allowDelete babyId={currentBabyId} change={diaperEditor.change ?? undefined}
      onClose={() => setDiaperEditor(null)} onSaved={() => {
        setDiaperEditor(null);
        setDiaperSaved(true);
        void loadDiaperData().catch(error => console.error("Failed loading latest diaper:", error));
      }} />}
    {feedEditor && <FeedModal allowDelete feed={feedEditor.feed} nextSide={nextFeedSide} onClose={() => setFeedEditor(null)} onSaved={async () => {
      await loadFeedData();
    }} />}
  </>;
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
