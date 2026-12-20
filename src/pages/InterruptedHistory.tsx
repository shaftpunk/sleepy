import { useState, useEffect, useMemo } from "react";
import type { Gap } from "../episodes";
import { fetchShortWakes } from "../services/shortWakesService";
import { subscribeRows } from "../services/realtimeHub";
import type { SleepSession, ActiveSleep } from "../analytics/types";
import { interruptedEpisodes } from "../analytics/weekProfile";
import { completedLocalDays } from "../analytics/sleepHistory";
import { useTranslation } from "../i18n";
import { formatDuration } from "../lib/format";

export default function InterruptedHistory({
  babyId,
  sessions,
  active,
  now,
}: {
  babyId: string;
  sessions: SleepSession[];
  active: ActiveSleep | null;
  now: number;
}) {
  const { t, locale, lang } = useTranslation();
  const [links, setLinks] = useState<Gap[]>([]);
  const from = completedLocalDays(now).at(-1)!.startMs;
  // Re-read when the sleep data really changes (an edit can move a linked
  // gap without touching sleep_breaks), not when an equal list is re-delivered.
  const sessionsKey = useMemo(() => sessions.map(s => s.id + ":" + s.startMs + ":" + s.endMs).join("|"), [sessions]);
  useEffect(() => {
    let live = true,
      version = 0;
    async function load() {
      const id = ++version;
      try {
        const { data, error } = await fetchShortWakes(babyId, new Date(from).toISOString(), { continuedOnly: true, limit: 500 });
        if (live && id === version)
          setLinks(!error && data && data.length < 500 ? (data as Gap[]) : []);
      } catch {
        if (live && id === version) setLinks([]);
      }
    }
    const refresh = () => void load();
    refresh();
    // Shared sleep_breaks channel (also used by the Home question flow).
    const offBreaks = subscribeRows("sleep_breaks", "baby_id", babyId, { change: refresh, resync: refresh });
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("sleepy:break", refresh);
    return () => {
      live = false;
      offBreaks();
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("sleepy:break", refresh);
    };
  }, [babyId, from, sessionsKey]);
  if (!links.length) return null;
  const groups = interruptedEpisodes(babyId, sessions, links, now, active);
  if (!groups) return null;
  const duration = (ms: number) => formatDuration(Math.round(ms / 60000), lang);
  const date = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return (
    <details
      className="sleep-insights-card longer-history"
      onToggle={(event) => {
        if (event.currentTarget.open)
          event.currentTarget.scrollIntoView({ block: "start" });
      }}
    >
      <summary>{t("sleepInsights.interrupted")}</summary>
      <p>{t("sleepInsights.linked", { count: groups.length })}</p>
      {groups.reverse().map((g) => (
        <section key={g.start}>
          <strong>
            {date.format(g.start)} ·{" "}
            {t("sleepInsights.interruptionCount", { count: g.interruptions })}
          </strong>
          <p>
            {t("sleepInsights.episodeLine", {
              sleep: duration(g.sleep),
              awake: duration(g.awake),
              span: duration(g.span),
            })}
          </p>
        </section>
      ))}
    </details>
  );
}
