import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { getDiaperChangesBetween, type DiaperChange } from "../services/diaperService";

let channelSequence = 0;

export function useHomeTimelineDiapers(babyId: string | null, start: number, end: number, enabled: boolean, visible: boolean) {
  const [data, setData] = useState<{ babyId: string; start: number; rows: DiaperChange[] } | null>(null);
  const generation = useRef({ request: 0 });
  const refresh = useCallback(async () => {
    if (!enabled || !babyId) return;
    const request = ++generation.current.request;
    try {
      const rows = await getDiaperChangesBetween(babyId, new Date(start).toISOString(), new Date(end).toISOString());
      if (request === generation.current.request) setData({ babyId, start, rows: rows.filter(row => row.baby_id === babyId) });
    } catch (error) {
      if (request === generation.current.request) console.warn("Could not refresh Home timeline diapers", error);
      // Keep the current day's cached rows when offline.
    }
  }, [babyId, start, end, enabled]);
  const refreshIfVisible = useEffectEvent(() => {
    if (visible && document.visibilityState === "visible") void refresh();
  });

  useEffect(() => {
    if (!enabled || !babyId) return;
    const lifecycle = generation.current;
    const reload = () => void refresh();
    const refreshForeground = () => refreshIfVisible();
    reload();
    const channel = supabase.channel(`home-timeline-diapers-${babyId}-${++channelSequence}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "diaper_changes", filter: `baby_id=eq.${babyId}` }, reload)
      .subscribe();
    // The foreground refresh also covers installations without diaper Realtime publication.
    const timer = window.setInterval(refreshForeground, 60000);
    document.addEventListener("visibilitychange", refreshForeground);
    document.addEventListener("resume", refreshForeground);
    window.addEventListener("online", refreshForeground);
    return () => {
      lifecycle.request++;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshForeground);
      document.removeEventListener("resume", refreshForeground);
      window.removeEventListener("online", refreshForeground);
      void supabase.removeChannel(channel);
    };
  }, [babyId, enabled, refresh]);

  const rows = data && data.babyId === babyId && data.start === start ? data.rows : [];
  return { rows, refresh };
}
