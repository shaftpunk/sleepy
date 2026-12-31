import { ageInDays } from "../analytics/localDate";
import {
  bedtimeRange,
  FORECAST_RULES,
  type ForecastInterval,
} from "../analytics/dailySleepForecast";
import { resolveSleepType } from "../analytics/sleepType";
import { sameDay } from "../analytics/time";
import { computePersonalSleepProfile } from "../analytics/recentSleepProfile";
import type { SleepSession } from "../analytics/types";
import { minute, project } from "./forecast";

export type Input = {
  sessions: SleepSession[];
  now: number;
  birth: string;
  activeStart?: number;
  activeEnd?: number;
};
export type Choice = {
  mode: "base" | "wake" | "skip" | "move" | "duration" | "tomorrow";
  value: number;
  index: number;
};
function add(rows: SleepSession[], startMs: number, endMs: number) {
  if (!(endMs > startMs) || rows.some((r) => r.endMs > startMs)) return false;
  rows.push({
    id: "scenario-" + startMs,
    startMs,
    endMs,
    durationMin: (endMs - startMs) / minute,
    rate: null,
    note: null,
    sleepTypeRaw: "sleep",
  });
  return true;
}
function plan(rows: SleepSession[], at: number, birth: string) {
  const forecast = project(rows, at, birth);
  const naps = forecast.predictedNaps.filter(
    (n) => n.durationMinutes && n.onset.earliestMs >= at,
  );
  const bed = bedtimeRange(rows, at, ageInDays(birth, at), naps.length);
  const end = naps.at(-1)?.wakeTime?.typicalMs ?? at;
  return { naps, bed: bed && bed.earliestMs > end ? bed : undefined };
}
export function simulate(input: Input, choice: Choice) {
  const { now, birth, activeStart, activeEnd } = input;
  const { mode, value, index } = choice;
  const rows = input.sessions.filter((r) => r.endMs <= now);
  let at = now;
  if (activeStart != null) {
    const end = mode === "wake" ? now + value * minute : activeEnd;
    if (
      !end ||
      end < now ||
      !sameDay(activeStart, end) ||
      end - activeStart >= FORECAST_RULES.nightMinutes * minute ||
      !add(rows, activeStart, end)
    )
      return;
    at = end;
  }
  const base = mode === "tomorrow" ? undefined : plan(rows, at, birth);
  const fixed: ForecastInterval[] = [];
  if (mode === "tomorrow") {
    const profile = computePersonalSleepProfile(
      input.sessions,
      now,
      null,
      ageInDays(birth, now),
    );
    const wake = new Date(now);
    wake.setDate(wake.getDate() + 1);
    wake.setHours(0, value, 0, 0);
    const start = new Date(now);
    if (profile.typicalBedtime == null || profile.typicalBedtime < 12 * 60)
      return;
    start.setHours(0, profile.typicalBedtime, 0, 0);
    if (start.getTime() <= at || !add(rows, start.getTime(), wake.getTime()))
      return;
    at = wake.getTime();
  } else if (mode !== "base" && mode !== "wake") {
    if (!base?.naps[index]) return;
    for (let i = 0; i <= index; i++) {
      const n = base.naps[i];
      if (i === index && mode === "skip") {
        at = n.onset.latestMs + minute;
        break;
      }
      const offset = i === index && mode === "move" ? value * minute : 0;
      const duration =
        i === index && mode === "duration"
          ? value
          : n.durationMinutes!.typicalMin;
      const start = n.onset.typicalMs + offset;
      const end = start + duration * minute;
      if (
        start < at ||
        n.onset.earliestMs + offset < at ||
        !sameDay(now, end) ||
        duration >= FORECAST_RULES.nightMinutes ||
        !add(rows, start, end)
      )
        return;
      fixed.push({
        earliestMs: n.onset.earliestMs + offset,
        latestMs: n.onset.latestMs + offset,
        typicalMs: start,
      });
      at = end;
    }
  }
  const result =
    mode === "base" || mode === "wake" ? base! : plan(rows, at, birth);
  const logged = rows
    .filter(
      (s) =>
        sameDay(s.startMs, at) &&
        s.durationMin < FORECAST_RULES.nightMinutes &&
        resolveSleepType(s) === "nap",
    )
    .reduce((n, s) => n + s.durationMin, 0);
  return {
    ...result,
    windows: [...fixed, ...result.naps.map((n) => n.onset)],
    total: result.bed
      ? Math.round(
          logged +
            result.naps.reduce((n, s) => n + s.durationMinutes!.typicalMin, 0),
        )
      : undefined,
  };
}
