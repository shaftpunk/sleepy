import { supabase } from "../../lib/supabase";
import { minute, type Residual } from "../../shadow/model";
import { onSessionInvalidated, registerBeforeSignOut, sessionGeneration } from "../../auth/sessionLifecycle";

/* The query below only reads outcomes created and last updated before `wake`,
   so for one wake its result can only shrink (a deleted outcome) and never
   gains rows. It used to be re-run every 5 minutes, plus on each visibility
   change, for as long as Home was open. Results are now kept per session for
   30 minutes; pilot enrolment (an operator switch) for one hour. */
const PILOT_TTL_MS = 60 * 60000;
const OUTCOME_TTL_MS = 30 * 60000;
const pilots = new Map<string, { at: number; household: string | null }>();
const outcomes = new Map<string, { at: number; rows: Residual[] }>();
let cleanup = false;
function fresh<T extends { at: number }>(map: Map<string, T>, key: string, ttl: number) {
  const hit = map.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit;
  map.delete(key);
  return undefined;
}
export function clearEvidenceCache() { pilots.clear(); outcomes.clear(); }

// Only the signed-in parent's RLS-visible memberships can qualify.
// A shared baby with two matching pilots has no unambiguous cohort.
export async function evidence(
  baby: string,
  wake: number,
  signal: AbortSignal,
  anchor: number,
): Promise<Residual[]> {
  if (!cleanup) { cleanup = true; registerBeforeSignOut(async () => clearEvidenceCache()); onSessionInvalidated(clearEvidenceCache); }
  const generation = sessionGeneration();
  const hour = new Date(anchor).getHours();
  const daytime = hour >= 6 && hour < 18;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const outcomeKey = [generation, baby, wake, zone, daytime].join(":");
  const cached = fresh(outcomes, outcomeKey, OUTCOME_TTL_MS);
  if (cached) return cached.rows;
  const pilotKey = generation + ":" + baby;
  let household = fresh(pilots, pilotKey, PILOT_TTL_MS)?.household;
  if (household === undefined) {
    household = await enrolledHousehold(baby, signal);
    if (household === undefined) return [];
    if (generation === sessionGeneration()) pilots.set(pilotKey, { at: Date.now(), household });
  }
  if (!household) return [];
  const rows = await outcomeRows(baby, wake, signal, household, daytime, zone);
  if (rows && generation === sessionGeneration()) outcomes.set(outcomeKey, { at: Date.now(), rows });
  return rows ?? [];
}

/** undefined: could not tell (error, abort). null: not enrolled. */
async function enrolledHousehold(baby: string, signal: AbortSignal): Promise<string | null | undefined> {
  const links = await supabase
    .from("baby_households")
    .select("household_id")
    .eq("baby_id", baby)
    .abortSignal(signal);
  if (links.error) return undefined;
  if (!links.data?.length) return null;
  const pilot = await supabase
    .from("prediction_pilot")
    .select("household_id")
    .eq("enabled", true)
    .in(
      "household_id",
      links.data.map((x) => x.household_id),
    )
    .abortSignal(signal)
    .maybeSingle();
  if (pilot.error) return undefined;
  return pilot.data?.household_id ?? null;
}

async function outcomeRows(baby: string, wake: number, signal: AbortSignal, household: string,
  daytime: boolean, zone: string): Promise<Residual[] | null> {
  const end = new Date(wake).toISOString();
  const { data, error } = await supabase
    .from("prediction_outcomes")
    .select("wake_at,production_at,actual_at,previous_minutes,previous_nap")
    .eq("household_id", household)
    .eq("baby_id", baby)
    .eq("checkpoint", 0)
    .eq("outcome_status", "resolved")
    .eq("production_version", "187073b77024")
    .eq("experimental_version", "conditional-f-v1")
    .eq("timezone", zone)
    .lt("elapsed_seconds", 60)
    .lt("created_at", end)
    .lte("outcome_updated_at", end)
    .gt("actual_at", new Date(wake - 35 * 86400000).toISOString())
    .lte("actual_at", end)
    .not("production_at", "is", null)
    .order("actual_at", { ascending: false })
    .limit(250)
    .abortSignal(signal);
  if (error || !data) return null;
  return data.flatMap((r) => {
    const actual = Date.parse(r.actual_at),
      start = new Date(r.wake_at),
      h = new Date(actual).getHours();
    const w = (actual - +start) / minute,
      delta = (actual - Date.parse(r.production_at)) / minute;
    if (
      !(
        (h >= 6 && h < 18) === daytime &&
        w > 0 &&
        actual <= wake &&
        Number.isFinite(delta)
      ) ||
      r.previous_nap == null
    )
      return [];
    return [
      {
        w,
        error: delta,
        tod: start.getHours() + start.getMinutes() / 60,
        duration: r.previous_minutes,
        nap: r.previous_nap,
      },
    ];
  });
}
