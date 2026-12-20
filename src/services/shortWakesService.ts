import { supabase } from "../lib/supabase";
import type { Gap } from "../episodes";

/* Interrupted-sleep gaps since a point in time.

   The `short_wakes` view computes lag() over a baby's entire sleep history on
   every read, so its cost grows with the child's age. The proposed migration
   `public.recent_short_wakes(p_baby, p_since)` (supabase/proposed/) returns the
   identical rows for onset >= p_since while reading only the recent window.
   Until that function is installed this falls back to the view; a missing
   function is remembered for a day so it costs at most one probe per device. */

const MISSING_KEY = "sleepy.recentShortWakes.missingUntil";
let missingUntil: number | null = null;

function functionMissing() {
  if (missingUntil === null) {
    try { missingUntil = Number(localStorage.getItem(MISSING_KEY)) || 0; } catch { missingUntil = 0; }
  }
  return Date.now() < missingUntil;
}

function rememberMissing() {
  missingUntil = Date.now() + 86400000;
  try { localStorage.setItem(MISSING_KEY, String(missingUntil)); } catch { /* storage unavailable */ }
}

type Result = { data: Gap[] | null; error: { code?: string } | null };

export async function fetchShortWakes(babyId: string, since: string, options: { continuedOnly?: boolean; limit?: number } = {}): Promise<Result> {
  if (!functionMissing()) {
    let query = supabase.rpc("recent_short_wakes", { p_baby: babyId, p_since: since });
    if (options.continuedOnly) query = query.eq("continued", true);
    if (options.limit) query = query.limit(options.limit);
    const { data, error } = await query;
    if (!error) return { data: Array.isArray(data) ? data as Gap[] : [], error: null };
    // PGRST202: function not exposed yet. Anything else is a real error.
    if (error.code !== "PGRST202" && error.code !== "42883") return { data: null, error };
    rememberMissing();
  }
  let query = supabase.from("short_wakes").select("*").eq("baby_id", babyId).gte("onset", since);
  if (options.continuedOnly) query = query.eq("continued", true);
  if (options.limit) query = query.limit(options.limit);
  const { data, error } = await query;
  return { data: (data ?? null) as Gap[] | null, error };
}
