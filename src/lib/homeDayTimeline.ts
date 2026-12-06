import { startOfLocalDay } from "../analytics/time";
import type { DailySleepForecast } from "../analytics/dailySleepForecast";

export const HOUR_MS = 60 * 60 * 1000;
export const TIMELINE_TOUCH_SIZE = 44;
export const TIMELINE_GUTTER = 24;

export function homeTimelineDay(now: number) {
  const start = startOfLocalDay(now);
  const next = new Date(start);
  next.setDate(next.getDate() + 1);
  return { start, end: next.getTime() };
}

export function clipTimelineSpan(start: number, end: number, dayStart: number, dayEnd: number) {
  const from = Math.max(start, dayStart), to = Math.min(end, dayEnd);
  return from < to ? { start: from, end: to } : null;
}

export function timelineContinuationOnsets(forecast: DailySleepForecast | null, now: number) {
  if (!forecast || (forecast.status !== "ready" && forecast.status !== "partial")) return [];
  return forecast.predictedNaps.filter((nap, index, naps) => {
    const { earliestMs, typicalMs, latestMs } = nap.onset;
    return !nap.isNext && earliestMs >= now && earliestMs <= typicalMs && typicalMs <= latestMs
      && (index === 0 || typicalMs > naps[index - 1].onset.typicalMs)
      && (!nap.wakeTime || nap.wakeTime.typicalMs > typicalMs);
  });
}

export function clusterTimelineTargets<T extends { start: number; end: number }>(
  events: readonly T[], position: (time: number) => number,
) {
  const targets = events.map(event => {
    const start = position(event.start), end = position(event.end);
    const padding = Math.max(0, (TIMELINE_TOUCH_SIZE - (end - start)) / 2);
    return { start: start - padding, end: end + padding, events: [event] };
  }).sort((a, b) => a.start - b.start);
  const clusters: typeof targets = [];
  for (const target of targets) {
    const previous = clusters.at(-1);
    if (previous && target.start < previous.end) {
      previous.end = Math.max(previous.end, target.end);
      previous.events.push(...target.events);
    } else {
      clusters.push(target);
    }
  }
  return clusters;
}
