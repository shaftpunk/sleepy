import { recentSleepEvidence } from "../analytics/recentSleepProfile";
import { classifyRecentSleep } from "../analytics/recentSleepClassification";
import { resolveSleepType } from "../analytics/sleepType";
import { dayKeyOf, median, minutesSinceLocalMidnight } from "../analytics/time";
import type { SleepSession, ActiveSleep } from "../analytics/types";

const center = (values: number[]) =>
  values.length >= 5 ? Math.round(median(values)) : null;
export function compareWeeks(
  sessions: SleepSession[],
  active: ActiveSleep | null,
  now: number,
) {
  const { cleaned, days, windows } = recentSleepEvidence(sessions, now, active);
  const records = classifyRecentSleep(cleaned, now, null);
  function week(offset: number) {
    const dates = days.filter(
      (d) => d.daysAgo > offset && d.daysAgo <= offset + 7,
    );
    const rows = dates.map((d) => {
      const total = d.fragments.reduce(
        (n, f) => n + (f.endMs - f.startMs) / 60000,
        0,
      );
      const naps = records.filter(
        (s) =>
          resolveSleepType(s) === "nap" &&
          dayKeyOf(s.startMs) === d.localDate &&
          s.endMs <= d.endMs,
      );
      const day = naps.reduce((n, s) => n + s.durationMin, 0);
      const awake = windows
        .filter((w) => w.dayKey === d.localDate)
        .map((w) => w.minutes);
      const night = records.filter(
        (s) =>
          resolveSleepType(s) === "night" &&
          dayKeyOf(s.startMs) === d.localDate,
      );
      const bed = night.find((s) => new Date(s.startMs).getHours() >= 12);
      return {
        total,
        day,
        night: total - day,
        naps: naps.length,
        length: naps.length ? median(naps.map((n) => n.durationMin)) : null,
        wake: awake.length ? median(awake) : null,
        bed: bed ? minutesSinceLocalMidnight(bed.startMs) : null,
        gaps: night.filter(
          (s) =>
            new Date(s.startMs).getHours() < 6 &&
            new Date(s.startMs).getTime() > d.startMs,
        ).length,
      };
    });
    const values = (key: keyof (typeof rows)[number]) =>
      rows.flatMap((r) => r[key] ?? []);
    const beds = values("bed");
    return {
      count: rows.length,
      total: center(values("total")),
      day: center(values("day")),
      night: center(values("night")),
      length: center(values("length")),
      wake: center(values("wake")),
      naps: center(values("naps")),
      spread: center(beds.map((v) => Math.abs(v - median(beds)))),
      gaps: center(values("gaps")),
      counts: values("naps"),
      bed: center(beds),
    };
  }
  const old = week(7),
    recent = week(0);
  const consistent = (w: typeof old) =>
    w.count >= 6 && w.counts.filter((n) => n === w.naps).length >= 5;
  return {
    old,
    recent,
    transition:
      consistent(old) && consistent(recent) && old.naps !== recent.naps,
  };
}
