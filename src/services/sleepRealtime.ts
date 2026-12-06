import { supabase } from "../lib/supabase";

let subscriptionCounter = 0;

export function subscribeToSleepChanges(
  babyId: string,
  onChange: (sleepStarted?: boolean) => void,
) {
  // Each call gets its own channel topic so multiple subscribers
  // can listen to the same baby independently.
  const channel = supabase
    .channel(
      `sleep-${babyId}-${++subscriptionCounter}`,
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "sleep",
        filter: `baby_id=eq.${babyId}`,
      },
      (change) => {
        onChange(change.eventType !== "DELETE" && change.new.endtime === null && change.new.deleted_at == null);
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
