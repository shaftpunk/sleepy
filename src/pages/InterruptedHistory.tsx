import { useState, useEffect } from "react";
import { supabase } from "../lib/supabase";
import type { Gap } from "../episodes";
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
  useEffect(() => {
    let live = true,
      version = 0;
    async function load() {
      const id = ++version;
      try {
        const { data, error } = await supabase
          .from("short_wakes")
          .select(
            "baby_id,sleep_id,previous_id,began,wake,onset,endtime,continued",
          )
          .eq("baby_id", babyId)
          .eq("continued", true)
          .gte("onset", new Date(from).toISOString())
          .limit(500);
        if (live && id === version)
          setLinks(!error && data && data.length < 500 ? (data as Gap[]) : []);
      } catch {
        if (live && id === version) setLinks([]);
      }
    }
    const refresh = () => void load();
    refresh();
    const channel = supabase
      .channel("insights-breaks:" + crypto.randomUUID())
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "sleep_breaks",
          filter: "baby_id=eq." + babyId,
        },
        refresh,
      )
      .subscribe();
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("sleepy:break", refresh);
    return () => {
      live = false;
      void supabase.removeChannel(channel);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("sleepy:break", refresh);
    };
  }, [babyId, from, sessions]);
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
