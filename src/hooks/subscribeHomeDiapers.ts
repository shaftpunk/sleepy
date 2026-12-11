import { supabase } from "../lib/supabase";

let channelSequence = 0;

// Reuse the baby-scoped subscription for the latest activity row only.
export function subscribeHomeDiapers(babyId: string, reload: () => void) {
  const channel = supabase.channel(`home-diapers-${babyId}-${++channelSequence}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "diaper_changes", filter: `baby_id=eq.${babyId}` }, reload)
    .subscribe();
  return () => { void supabase.removeChannel(channel); };
}
