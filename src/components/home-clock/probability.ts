import { bands, feature, minute, type Residual } from "../../shadow/model";
import { calculateNextSleep } from "../../analytics/nextSleep";
import { ageInDays } from "../../analytics/localDate";
import type { SleepSession } from "../../analytics/types";

export function baseline(
  sessions: SleepSession[],
  birthDate: string,
  wake: number,
) {
  const now = Math.ceil(wake / minute) * minute;
  if (sessions.at(-1)?.endMs !== wake || !birthDate) return;
  // Evaluate the fixed wake-time baseline once. Never re-centre residuals
  // on the moving, already conditional countdown estimate.
  const initial = calculateNextSleep({
    sessions,
    active: null,
    now,
    ageDays: ageInDays(birthDate, now),
    wakeWindow: { birthDate },
  });
  if (!initial.likelyStart || initial.confidence === "low") return;
  return { anchor: initial.likelyStart, f: feature(sessions, birthDate) };
}
export function validBounds(bounds: number[] | null, now: number, end: number) {
  if (!bounds || bounds.length !== 4 || !bounds.every(Number.isFinite)) return;
  const [lo, hi, left, right] = bounds;
  if (now <= left && left <= lo && lo < hi && hi <= right && right <= end)
    return { lo, hi, left, right };
}
export function interval(
  past: Residual[],
  base: ReturnType<typeof baseline>,
  wake: number,
  now: number,
  end: number,
) {
  if (!base || base.anchor <= now || now < wake || now - wake >= 120 * minute)
    return;
  const { anchor, f } = base;
  if (f.duration < 30) return;
  const elapsed = (now - wake) / minute;
  // Require recent support in addition to the frozen 25-survivor rule.
  // Rows arrive newest first. Decline a material shift in median error.
  const pool = past.filter((x) => x.w > elapsed);
  if (pool.length < 25) return;
  const median = (xs: Residual[]) =>
    xs.map((x) => x.error).sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  if (Math.abs(median(pool.slice(0, 10)) - median(pool.slice(10))) > 20) return;
  const result = bands(past, f, elapsed, (anchor - wake) / minute);
  return validBounds(
    result.bounds?.map((v) => Math.max(now, wake + v * minute)) ?? null,
    now,
    end,
  );
}
