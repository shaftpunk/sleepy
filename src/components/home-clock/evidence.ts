import { supabase } from "../../lib/supabase";
import { minute, type Residual } from "../../shadow/model";

// Only the signed-in parent's RLS-visible memberships can qualify.
// A shared baby with two matching pilots has no unambiguous cohort.
export async function evidence(
  baby: string,
  wake: number,
  signal: AbortSignal,
  anchor: number,
): Promise<Residual[]> {
  const links = await supabase
    .from("baby_households")
    .select("household_id")
    .eq("baby_id", baby)
    .abortSignal(signal);
  if (links.error || !links.data?.length) return [];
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
  if (pilot.error || !pilot.data) return [];
  const hour = new Date(anchor).getHours();
  const daytime = hour >= 6 && hour < 18;
  const end = new Date(wake).toISOString();
  const { data, error } = await supabase
    .from("prediction_outcomes")
    .select("wake_at,production_at,actual_at,previous_minutes,previous_nap")
    .eq("household_id", pilot.data.household_id)
    .eq("baby_id", baby)
    .eq("checkpoint", 0)
    .eq("outcome_status", "resolved")
    .eq("production_version", "187073b77024")
    .eq("experimental_version", "conditional-f-v1")
    .eq("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone)
    .lt("elapsed_seconds", 60)
    .lt("created_at", end)
    .lte("outcome_updated_at", end)
    .gt("actual_at", new Date(wake - 35 * 86400000).toISOString())
    .lte("actual_at", end)
    .not("production_at", "is", null)
    .order("actual_at", { ascending: false })
    .limit(250)
    .abortSignal(signal);
  if (error || !data) return [];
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
