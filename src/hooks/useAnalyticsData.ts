import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { SleepRecord } from "../services/sleepService";

import {
  getFeedsFromDate,
  type FeedRecord,
} from "../services/feedService";

import {
  subscribeToFeedChanges,
} from "../services/feedRealtime";

import {
  normalizeFeedRows,
  normalizeSleepRows,
} from "../analytics";
import { SLEEP_PRESENTATION_CHANGED, type SleepPresentationChange } from "../services/sleepPresentationEvents";
import { sessionGeneration, isSessionGenerationCurrent } from "../auth/sessionLifecycle";
import { ANALYTICS_WINDOW_DAYS, refreshSleepHistory, subscribeSleepHistory, type SleepHistorySnapshot } from "../services/sleepHistoryCache";
import { onAppActive } from "../lib/appLifecycle";

/* Analysis inputs for one baby: the 35-day sleep window (shared, cached and
   kept current by sleepHistoryCache) and, only for callers that ask for it,
   the 35-day feed list.

   The previous version re-downloaded both windows every 60 s (also while the
   page was hidden) and on every focus/resume/online/visibility event. The
   returned values and freshness semantics are unchanged. */

type Options = { feeds?: boolean };

export function useAnalyticsData(
  babyId: string | null,
  onReminderSleepChange?: () => void,
  options: Options = {},
) {
  const wantFeeds = Boolean(options.feeds) && !onReminderSleepChange;
  const [sleepData, setSleepData] = useState<{
    babyId: string | null; rows: SleepRecord[]; lastKnownRows?: SleepRecord[]; revision?: number; generation?: number; request?: number;
    freshness?: "fresh" | "unavailable" | "sleeping";
  }>({ babyId: null, rows: [] });
  const sleepRequest = useRef(0);
  const sleepRevision = useRef(0);
  const appliedSleepRequest = useRef(0);
  const confirmedActive = useRef<string | null>(null);
  const lastActiveSnapshot = useRef<string | null>(null);
  const latestSnapshot = useRef<SleepHistorySnapshot | null>(null);
  const rawSleeps = useMemo(() => sleepData.babyId === babyId ? sleepData.rows : [], [sleepData, babyId]);
  const isSleepHistoryCurrent = useCallback(() => sleepData.babyId === babyId &&
    sleepData.revision === sleepRevision.current && sleepData.generation === sessionGeneration() &&
    sleepData.request === appliedSleepRequest.current && sleepData.freshness === "fresh" && !confirmedActive.current, [sleepData, babyId]);

  // Loading is derived from which baby the state belongs to, so a baby switch
  // shows loading without a synchronous reset inside an effect.
  const [feedData, setFeedData] = useState<{ babyId: string | null; rows: FeedRecord[]; loaded: boolean }>({ babyId: null, rows: [], loaded: false });
  const [sleepLoadedFor, setSleepLoadedFor] = useState<string | null>(null);
  const rawFeeds = useMemo(() => wantFeeds && feedData.babyId === babyId ? feedData.rows : [], [wantFeeds, feedData, babyId]);
  const sleepLoading = Boolean(babyId) && sleepLoadedFor !== babyId;
  const feedLoading = wantFeeds && Boolean(babyId) && !(feedData.babyId === babyId && feedData.loaded);

  // Apply a cache snapshot as a new "request" so the existing freshness and
  // revision fences keep working for the reminder and shadow observers.
  const apply = useCallback((snapshot: SleepHistorySnapshot) => {
    if (!babyId || snapshot.babyId !== babyId || !isSessionGenerationCurrent(snapshot.generation)) return;
    latestSnapshot.current = snapshot;
    const request = ++sleepRequest.current;
    appliedSleepRequest.current = request;
    const revision = sleepRevision.current, generation = snapshot.generation;
    if (snapshot.status === "fresh") {
      if (snapshot.rows.some(row => row.id === confirmedActive.current)) confirmedActive.current = null;
      setSleepData({ babyId, rows: snapshot.rows, revision, generation, request,
        freshness: confirmedActive.current ? "sleeping" : "fresh" });
    } else if (snapshot.status === "revoked") {
      // Access was revoked: nothing already loaded may stay on screen.
      confirmedActive.current = null;
      setSleepData({ babyId, rows: [], revision, generation, request, freshness: "unavailable", lastKnownRows: undefined });
    } else if (snapshot.status === "unavailable") {
      setSleepData(previous => ({
        babyId,
        // Keep the same baby's last successful inputs for the UI, but mark
        // them unavailable so consumers cannot treat them as fresh evidence.
        rows: previous.babyId === babyId && previous.generation === generation ? previous.rows : [],
        revision, generation, request,
        freshness: confirmedActive.current ? "sleeping" : "unavailable",
        lastKnownRows: previous.babyId === babyId && previous.generation === generation
          ? previous.lastKnownRows ?? previous.rows : undefined,
      }));
    }
  }, [babyId]);

  useEffect(() => {
    if (!babyId) return;
    latestSnapshot.current = null;
    return subscribeSleepHistory(babyId, (snapshot, cause) => {
      if (cause.kind === "change") {
        if (onReminderSleepChange) {
          sleepRevision.current++;
          if (cause.sleepStarted) onReminderSleepChange();
        }
        // An unpatched change is followed by a re-read; until then the data is not current.
        if (!cause.patched) return;
      }
      apply(snapshot);
      if (snapshot.status !== "loading") setSleepLoadedFor(babyId);
    });
  }, [babyId, apply, onReminderSleepChange]);

  const loadFeeds = useCallback(async () => {
    if (!wantFeeds || !babyId) return;
    const from = new Date(Date.now() - ANALYTICS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const data = await getFeedsFromDate(babyId, from.toISOString());
    setFeedData({ babyId, rows: data, loaded: true });
  }, [babyId, wantFeeds]);

  useEffect(() => {
    if (!wantFeeds || !babyId) return;
    let mounted = true;
    const report = (error: unknown) => console.error("Analytics load failed:", error);
    const initial = async () => {
      try { await loadFeeds(); } catch (error) { report(error); }
      if (mounted) setFeedData(previous => previous.babyId === babyId ? { ...previous, loaded: true } : { babyId, rows: [], loaded: true });
    };
    void initial();
    const offFeed = subscribeToFeedChanges(babyId, () => void loadFeeds().catch(report));
    const offActive = onAppActive(({ hiddenMs, reconnected }) => {
      if (reconnected || hiddenMs >= 5 * 60000) void loadFeeds().catch(report);
    });
    return () => { mounted = false; offFeed(); offActive(); };
  }, [babyId, loadFeeds, wantFeeds]);

  // Home's authoritative active-sleep read publishes a snapshot. When it shows a
  // sleep the window does not contain yet, the reminder treats the history as
  // "sleeping" until the window catches up (unchanged behaviour).
  useEffect(() => {
    if (!babyId || !onReminderSleepChange) return;
    const onSnapshot = (event: Event) => {
      const change = (event as Event & { sleepChange?: SleepPresentationChange }).sleepChange;
      const snapshot = change?.snapshot;
      if (!snapshot) {
        // The confirmed end of the sleep we were waiting for clears the wait.
        if (change?.endedSleepId && confirmedActive.current === change.endedSleepId) {
          confirmedActive.current = null;
          // Re-apply only when the cached window already contains the confirmed end;
          // otherwise the pending re-read applies it.
          const cached = latestSnapshot.current;
          if (cached?.status === "fresh" && cached.rows.some(row => row.id === change.endedSleepId && row.endtime)) apply(cached);
        }
        return;
      }
      if (snapshot.babyId !== babyId || !isSessionGenerationCurrent(snapshot.generation) ||
        lastActiveSnapshot.current === snapshot.activeSleepId) return;
      lastActiveSnapshot.current = snapshot.activeSleepId;
      confirmedActive.current = snapshot.activeSleepId;
      sleepRevision.current++;
      if (snapshot.activeSleepId) onReminderSleepChange();
      const cached = latestSnapshot.current;
      if (cached?.status === "fresh" && (snapshot.activeSleepId === null || cached.rows.some(row => row.id === snapshot.activeSleepId))) {
        if (snapshot.activeSleepId === null) confirmedActive.current = null;
        apply(cached);
      } else {
        void refreshSleepHistory(babyId);
      }
    };
    window.addEventListener(SLEEP_PRESENTATION_CHANGED, onSnapshot);
    return () => window.removeEventListener(SLEEP_PRESENTATION_CHANGED, onSnapshot);
  }, [babyId, onReminderSleepChange, apply]);

  const normalizedSleep = useMemo(() => normalizeSleepRows(rawSleeps), [rawSleeps]);
  const feeds = useMemo(() => normalizeFeedRows(rawFeeds), [rawFeeds]);

  const reload = useCallback(async () => {
    await Promise.all([babyId ? refreshSleepHistory(babyId) : undefined, loadFeeds()]);
  }, [babyId, loadFeeds]);

  return {
    sleepRows: sleepData.babyId === babyId ? sleepData.lastKnownRows ?? rawSleeps : rawSleeps,
    feedRows: rawFeeds,
    reloadFeeds: loadFeeds,
    sessions: normalizedSleep.sessions,
    active: normalizedSleep.active,
    feeds,
    loading: sleepLoading || feedLoading,
    isSleepHistoryCurrent,
    sleepHistoryFreshness: sleepData.babyId === babyId ? sleepData.freshness ?? "unavailable" : "unavailable",
    reload,
  };
}
