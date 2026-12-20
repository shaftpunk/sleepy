import { supabase } from "../lib/supabase";
import { sessionGeneration } from "../auth/sessionLifecycle";

/* One Realtime channel per (table, filter) per session, shared by every screen
   and lifecycle component that listens to it. Previously Home, analytics, the
   interrupted-sleep question, Live Activity and the reminder each opened their
   own `sleep` channel for the same baby, so one write fanned out into five
   subscriptions and five refetches.

   RLS is unchanged: postgres_changes still authorizes each event for this
   session's JWT. Listeners get the change payload (so they can patch instead
   of refetch) and a `resync` call when the channel re-subscribes after a lost
   connection, because Supabase does not replay events missed while offline. */

export type RowChange = {
  eventType?: "INSERT" | "UPDATE" | "DELETE";
  new?: Record<string, unknown> | null;
  old?: Record<string, unknown> | null;
};
export type RowListener = { change: (change: RowChange | undefined) => void; resync?: () => void };

type Entry = {
  channel: ReturnType<typeof supabase.channel> | null;
  listeners: Set<RowListener>;
  subscribed: boolean;
  lost: boolean;
  createdAt: number;
};

/** Screens read their data when they mount. If the channel only joins later
    (slow socket, first attempt failed), events in between were not delivered,
    so that first join is treated like a recovery. A fast join is not. */
const LATE_JOIN_MS = 3000;

const entries = new Map<string, Entry>();
let sequence = 0;

function notify(entry: Entry, call: (listener: RowListener) => void) {
  for (const listener of [...entry.listeners]) {
    try { call(listener); } catch { /* A failing consumer must not stop the others. */ }
  }
}

export function subscribeRows(table: string, column: string, value: string, listener: RowListener): () => void {
  const key = `${sessionGeneration()}:${table}:${column}=${value}`;
  let entry = entries.get(key);
  if (!entry) {
    const created: Entry = { channel: null, listeners: new Set(), subscribed: false, lost: false, createdAt: Date.now() };
    entry = created;
    entries.set(key, created);
    try {
      created.channel = supabase.channel(`rt-${table}-${value}-${++sequence}`)
        .on("postgres_changes", { event: "*", schema: "public", table, filter: `${column}=eq.${value}` },
          (payload: RowChange) => notify(created, item => item.change(payload)))
        .subscribe((status: string) => {
          if (status === "SUBSCRIBED") {
            const recovered = created.lost || (!created.subscribed && Date.now() - created.createdAt > LATE_JOIN_MS);
            created.subscribed = true;
            created.lost = false;
            if (recovered) notify(created, item => item.resync?.());
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            created.lost = true;
          }
        });
    } catch {
      // Realtime is best effort; foreground and safety refreshes still apply.
      created.channel = null;
    }
  }
  const current = entry;
  current.listeners.add(listener);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      if (entries.get(key) === current) entries.delete(key);
      if (current.channel) void supabase.removeChannel(current.channel);
    }
  };
}

/** Diagnostics and tests: number of open shared channels. */
export const realtimeChannelCount = () => entries.size;
