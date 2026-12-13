import { shortGap, type Gap } from "../episodes";
import {
  completedLocalDays,
  isUsableSleepRecord,
  usableCompletedDays,
} from "./sleepHistory";
import type { ActiveSleep, SleepSession } from "./types";

// Choose the earliest tied half hour. This describes past registrations only.
export function recurringSlot(
  sessions: SleepSession[],
  active: ActiveSleep | null,
  now: number,
) {
  const days = usableCompletedDays(sessions, now, active).filter(
    (d) => d.daysAgo <= 7 && d.endMs - d.startMs === 86400000,
  );
  let best = null;
  for (let minute = 480; minute < 1080; minute += 30) {
    let count = 0;
    for (const day of days) {
      const begin = day.startMs + minute * 60000;
      if (
        day.fragments.some(
          (f) => f.startMs <= begin && f.endMs >= begin + 1800000,
        )
      )
        count++;
    }
    if (count >= 5 && (!best || count > best.count))
      best = { count, minute, total: days.length };
  }
  return best;
}

export function weekProfile(
  sessions: SleepSession[],
  active: ActiveSleep | null,
  now: number,
) {
  const days = usableCompletedDays(sessions, now, active).filter(
    (d) => d.daysAgo <= 7 && d.endMs - d.startMs === 86400000,
  );
  const totals = days
    .map(
      (d) =>
        d.fragments.reduce((sum, f) => sum + f.endMs - f.startMs, 0) / 60000,
    )
    .sort((a, b) => a - b);
  const count = totals.length;
  if (count < 5) return null;
  return {
    count,
    median: Math.round(
      (totals[Math.floor(count / 2)] + totals[Math.floor((count - 1) / 2)]) / 2,
    ),
    low: Math.round(totals[0]),
    high: Math.round(totals[count - 1]),
  };
}

// Only complete, confirmed chains within the reporting period. Never bridge by proximity.
export function interruptedEpisodes(
  baby: string,
  sessions: SleepSession[],
  gaps: Gap[],
  now: number,
  active: ActiveSleep | null,
) {
  const days = completedLocalDays(now);
  const start = days.at(-1)!.startMs,
    end = days[0].endMs;
  const sorted = sessions
    .filter((s) => s.endMs > start && s.startMs < end)
    .sort((a, b) => a.startMs - b.startMs);
  if (
    new Set(sorted.map((s) => s.id)).size !== sorted.length ||
    sorted.some(
      (s, i) =>
        !isUsableSleepRecord(s, now) ||
        s.startMs < sorted[i - 1]?.endMs ||
        (active && s.endMs > active.startMs),
    )
  )
    return null;
  const links = gaps.filter((g) => g.baby_id === baby && g.continued);
  const byId = new Map(links.map((g) => [g.sleep_id, g]));
  if (
    byId.size !== links.length ||
    new Set(links.map((g) => g.previous_id)).size !== links.length
  )
    return null;
  const result = [];
  for (let i = 0; i < sorted.length;) {
    const first = sorted[i];
    let last = first,
      sleep = last.endMs - last.startMs,
      interruptions = 0;
    i++;
    while (i < sorted.length) {
      const next = sorted[i],
        g = byId.get(next.id);
      if (!g) break;
      if (
        g.previous_id !== last.id ||
        !shortGap(g.wake, g.onset) ||
        Date.parse(g.began) !== last.startMs ||
        Date.parse(g.wake) !== last.endMs ||
        Date.parse(g.onset) !== next.startMs ||
        !g.endtime ||
        Date.parse(g.endtime) !== next.endMs
      )
        return null;
      sleep += next.endMs - next.startMs;
      last = next;
      interruptions++;
      i++;
    }
    if (
      !interruptions ||
      first.startMs < start ||
      last.endMs > end ||
      byId.has(first.id) ||
      links.some((g) => g.previous_id === last.id)
    )
      continue;
    const span = last.endMs - first.startMs;
    result.push({
      start: first.startMs,
      span,
      sleep,
      awake: span - sleep,
      interruptions,
    });
  }
  return result.length ? result : null;
}
