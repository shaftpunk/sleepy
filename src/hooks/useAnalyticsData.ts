import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  getSleepsOverlappingPeriod,
  type SleepRecord,
} from "../services/sleepService";

import {
  getFeedsFromDate,
  type FeedRecord,
} from "../services/feedService";

import {
  subscribeToSleepChanges,
} from "../services/sleepRealtime";

import {
  subscribeToFeedChanges,
} from "../services/feedRealtime";

import {
  normalizeFeedRows,
  normalizeSleepRows,
} from "../analytics";
import { SLEEP_PRESENTATION_CHANGED, type SleepPresentationChange } from "../services/sleepPresentationEvents";
import { publishSleepEstimateHistory } from "../services/sleepEstimateService";
import { sessionGeneration, isSessionGenerationCurrent } from "../auth/sessionLifecycle";

// 30 days for the Month tab + a small buffer.
const ANALYTICS_WINDOW_DAYS = 35;
const HEARTBEAT_MS = 60000;

export function useAnalyticsData(
  babyId: string | null,
  onReminderSleepChange?: () => void,
) {
  const [sleepData, setSleepData] = useState<{
    babyId: string | null; rows: SleepRecord[]; lastKnownRows?: SleepRecord[]; revision?: number; generation?: number; request?: number;
    freshness?: "fresh" | "unavailable" | "sleeping";
  }>({ babyId: null, rows: [] });
  const requestEpoch = useRef({ value: 0 });
  const sleepRequest = useRef(0);
  const sleepRevision = useRef(0);
  const appliedSleepRequest = useRef(0);
  const confirmedActive = useRef<string | null>(null);
  const lastActiveSnapshot = useRef<string | null>(null);
  const rawSleeps = useMemo(() => sleepData.babyId === babyId ? sleepData.rows : [], [sleepData, babyId]);
  const isSleepHistoryCurrent = useCallback(() => sleepData.babyId === babyId &&
    sleepData.revision === sleepRevision.current && sleepData.generation === sessionGeneration() &&
    sleepData.request === appliedSleepRequest.current && sleepData.freshness === "fresh" && !confirmedActive.current, [sleepData, babyId]);

  const [
    rawFeeds,
    setRawFeeds,
  ] = useState<FeedRecord[]>([]);

  const [
    loading,
    setLoading,
  ] = useState(true);

  const loadSessions =
    useCallback(async () => {
      if (!babyId) {
        setSleepData({ babyId, rows: [] });
        return;
      }

      const from = new Date(
        Date.now() -
          ANALYTICS_WINDOW_DAYS *
            24 *
            60 *
            60 *
            1000,
      );

      const epoch = requestEpoch.current.value;
      const request = ++sleepRequest.current;
      const revision = sleepRevision.current;
      const generation = sessionGeneration();
      const to = new Date();
      let data: SleepRecord[];
      try {
        data = await getSleepsOverlappingPeriod(
          babyId,
          from.toISOString(),
          to.toISOString(),
        );
      } catch (error) {
        if (isSessionGenerationCurrent(generation) && epoch === requestEpoch.current.value && request === sleepRequest.current) {
          appliedSleepRequest.current = request;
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
        console.error("Analytics sleep load failed:", error);
        return;
      }

      if (!isSessionGenerationCurrent(generation) || epoch !== requestEpoch.current.value || request !== sleepRequest.current) return;
      appliedSleepRequest.current = request;
      if (data.some(row => row.id === confirmedActive.current)) confirmedActive.current = null;
      publishSleepEstimateHistory(babyId, data, from.getTime(), to.getTime(), generation);
      setSleepData({ babyId, rows: data.filter(row => row.baby_id === babyId), revision, generation, request,
        freshness: confirmedActive.current ? "sleeping" : "fresh" });
    }, [babyId]);

  const loadFeeds =
    useCallback(async () => {
      if (onReminderSleepChange) return;
      if (!babyId) {
        setRawFeeds([]);
        return;
      }

      const from = new Date(
        Date.now() -
          ANALYTICS_WINDOW_DAYS *
            24 *
            60 *
            60 *
            1000,
      );

      const data =
        await getFeedsFromDate(
          babyId,
          from.toISOString(),
        );

      setRawFeeds(data);
    }, [babyId, onReminderSleepChange]);

  const onSleepChange = useCallback((sleepStarted?: boolean) => {
    if (onReminderSleepChange) {
      sleepRevision.current++;
      if (sleepStarted) onReminderSleepChange();
    }
    return loadSessions();
  }, [loadSessions, onReminderSleepChange]);

  useEffect(() => {
    let mounted = true;
    const lifecycle = requestEpoch.current;
    lifecycle.value++;

    async function init() {
      if (!babyId) {
        setSleepData({ babyId, rows: [] });
        setRawFeeds([]);
        setLoading(false);
        return;
      }

      setLoading(true);

      try {
        await Promise.all([
          loadSessions(),
          loadFeeds(),
        ]);
      } catch (error) {
        console.error(
          "Analytics load failed:",
          error,
        );
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void init();

    if (!babyId) {
      return () => {
        mounted = false;
        lifecycle.value++;
      };
    }

    const heartbeat =
      window.setInterval(() => {
        void loadSessions();
        void loadFeeds();
      }, HEARTBEAT_MS);

    const offSleep =
      subscribeToSleepChanges(
        babyId,
        onSleepChange,
      );

    const offFeed = onReminderSleepChange ? null :
      subscribeToFeedChanges(
        babyId,
        loadFeeds,
      );

    return () => {
      mounted = false;
      lifecycle.value++;

      window.clearInterval(
        heartbeat,
      );

      offSleep();
      offFeed?.();
    };
  }, [
    babyId,
    loadSessions,
    loadFeeds,
    onSleepChange,
    onReminderSleepChange,
  ]);

  // The heartbeat above bounds staleness to 60s while the app stays in the
  // foreground, but backgrounding (locked screen, app-switch) can silently
  // drop the realtime connection for much longer than that, and Supabase
  // does not replay missed events on reconnect. Force a fresh fetch as soon
  // as the page is visible again instead of waiting out the heartbeat.
  useEffect(() => {
    if (!babyId) return;

    function refetchIfVisible() {
      if (document.visibilityState === "visible") {
        if (onReminderSleepChange) sleepRevision.current++;
        void loadSessions();
        void loadFeeds();
      }
    }

    document.addEventListener("visibilitychange", refetchIfVisible);
    window.addEventListener("focus", refetchIfVisible);
    window.addEventListener("online", refetchIfVisible);
    document.addEventListener("resume", refetchIfVisible);
    const onSleepWrite = (event: Event) => {
      const change = (event as Event & { sleepChange?: SleepPresentationChange }).sleepChange;
      const snapshot = change?.snapshot;
      if (!snapshot) {
        if (confirmedActive.current === change?.endedSleepId) confirmedActive.current = null;
        void onSleepChange(true);
      } else if (onReminderSleepChange && snapshot.babyId === babyId && isSessionGenerationCurrent(snapshot.generation) &&
        lastActiveSnapshot.current !== snapshot.activeSleepId) {
        lastActiveSnapshot.current = snapshot.activeSleepId;
        confirmedActive.current = snapshot.activeSleepId;
        void onSleepChange(Boolean(snapshot.activeSleepId));
      }
    };
    window.addEventListener(SLEEP_PRESENTATION_CHANGED, onSleepWrite);

    return () => {
      document.removeEventListener("visibilitychange", refetchIfVisible);
      window.removeEventListener("focus", refetchIfVisible);
      window.removeEventListener("online", refetchIfVisible);
      document.removeEventListener("resume", refetchIfVisible);
      window.removeEventListener(SLEEP_PRESENTATION_CHANGED, onSleepWrite);
    };
  }, [babyId, loadSessions, loadFeeds, onSleepChange, onReminderSleepChange]);

  const normalizedSleep =
    useMemo(
      () =>
        normalizeSleepRows(
          rawSleeps,
        ),
      [rawSleeps],
    );

  const feeds =
    useMemo(
      () =>
        normalizeFeedRows(
          rawFeeds,
        ),
      [rawFeeds],
    );

  const reload =
    useCallback(async () => {
      await Promise.all([
        loadSessions(),
        loadFeeds(),
      ]);
    }, [
      loadSessions,
      loadFeeds,
    ]);

  return {
    sleepRows: sleepData.babyId === babyId ? sleepData.lastKnownRows ?? rawSleeps : rawSleeps,
    feedRows: rawFeeds,
    reloadFeeds: loadFeeds,
    sessions:
      normalizedSleep.sessions,

    active:
      normalizedSleep.active,

    feeds,

    loading,

    isSleepHistoryCurrent,
    sleepHistoryFreshness: sleepData.babyId === babyId ? sleepData.freshness ?? "unavailable" : "unavailable",

    reload,
  };
}
