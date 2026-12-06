import { useMemo } from "react";
import { ageInDays } from "../analytics/localDate";
import { calculateNextSleep } from "../analytics/nextSleep";
import type { ActiveSleep, SleepSession } from "../analytics/types";

export function useNextSleepPrediction(sessions: SleepSession[], active: ActiveSleep | null, now: number,
  birthDate?: string | null, stableWindow = false) {
  const predictionMinute = Math.ceil(now / 60000) * 60000;
  const ageDays = ageInDays(birthDate, predictionMinute);
  // The model uses local clock time internally, including after travel or DST.
  const offset = new Date(now).getTimezoneOffset();
  return useMemo(
    () => calculateNextSleep({
      sessions, active, now: predictionMinute, ageDays, wakeWindow: stableWindow ? { birthDate } : undefined,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessions, active, predictionMinute, ageDays, stableWindow, birthDate, offset],
  );
}
