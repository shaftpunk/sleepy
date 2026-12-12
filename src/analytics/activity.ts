import { usableCompletedDays } from "./sleepHistory";
import {
  localClockInstant,
  MIN_SLEEP_PROBABILITY_DAYS,
} from "./sleepProbability";
import type { ActiveSleep, SleepSession } from "./types";

export function activityWindows(
  sessions: SleepSession[],
  now: number,
  active: ActiveSleep | null,
  time: string,
  duration: number,
) {
  const days = usableCompletedDays(sessions, now, active);
  const [h, m] = time.split(":").map(Number);
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    ![15, 30, 45, 60, 90, 120].includes(duration)
  )
    return [];
  return [-60, -30, 0, 30, 60].flatMap((offset) => {
    const minute = h * 60 + m + offset;
    if (minute < 0 || minute + duration > 1440) return [];
    const at =
      String(Math.floor(minute / 60)).padStart(2, "0") +
      ":" +
      String(minute % 60).padStart(2, "0");
    const samples = days.flatMap((day) => {
      if (day.endMs - day.startMs !== 86400000) return [];
      const start = localClockInstant(day.localDate, at);
      if (start === null) return [];
      const end = start + duration * 60000;
      if (
        start < day.fragments[0].startMs ||
        end > day.fragments[day.fragments.length - 1].endMs
      )
        return [];
      return [day.fragments.some((f) => f.startMs < end && f.endMs > start)];
    });
    return [
      {
        at,
        total: samples.length,
        clear:
          samples.length >= MIN_SLEEP_PROBABILITY_DAYS
            ? samples.filter((x) => !x).length
            : null,
      },
    ];
  });
}

// Compare matched weekdays only. Never bridge a wake gap or add duplicate minutes.
export function continuity(
  sessions: SleepSession[],
  now: number,
  active: ActiveSleep | null,
) {
  const days = usableCompletedDays(sessions, now, active).filter(
    (d) => d.endMs - d.startMs === 86400000,
  );
  const pairs = days.flatMap((day) => {
    const before = days.find((d) => d.daysAgo === day.daysAgo + 7);
    if (day.daysAgo > 7 || !before) return [];
    return [
      [day, before].map((d) =>
        Math.max(...d.fragments.map((f) => (f.endMs - f.startMs) / 60000)),
      ),
    ];
  });
  if (pairs.length < 5) return null;
  const median = (values: number[]) => {
    values.sort((a, b) => a - b);
    return Math.round(
      (values[Math.floor(values.length / 2)] +
        values[Math.floor((values.length - 1) / 2)]) /
        2,
    );
  };
  return {
    count: pairs.length,
    recent: median(pairs.map((p) => p[0])),
    prior: median(pairs.map((p) => p[1])),
  };
}
