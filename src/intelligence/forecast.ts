import { calculateNextSleep } from "../analytics/nextSleep";
import {
  calculateDailySleepForecast,
  FORECAST_RULES,
} from "../analytics/dailySleepForecast";
import { ageInDays } from "../analytics/localDate";
import { sameDay } from "../analytics/time";
import type { SleepSession } from "../analytics/types";

export const minute = 60000;
export function project(sessions: SleepSession[], now: number, birth: string) {
  const input = { sessions, now, active: null, ageDays: ageInDays(birth, now) };
  const nextSleep = calculateNextSleep(input);
  return calculateDailySleepForecast({ ...input, nextSleep });
}
// Historical replay of the previous wake, never a claim about a saved forecast.
export function revised(sessions: SleepSession[], now: number, birth: string) {
  const sorted = sessions
    .filter((s) => s.endMs <= now)
    .sort((a, b) => a.endMs - b.endMs);
  const last = sorted.pop(),
    prev = sorted.at(-1);
  if (
    !prev ||
    !last ||
    !sameDay(prev.endMs, now) ||
    last.durationMin >= FORECAST_RULES.nightMinutes ||
    last.startMs - prev.endMs < FORECAST_RULES.joinGapMinutes * minute
  )
    return;
  const prior = project(sorted, prev.endMs, birth).predictedNaps;
  if (
    prior.length < 2 ||
    last.startMs < prior[0].onset.earliestMs ||
    last.startMs > prior[0].onset.latestMs
  )
    return;
  return prior[1].onset.typicalMs;
}
