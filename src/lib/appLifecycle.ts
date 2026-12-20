/* One coalesced "the app became active" signal.

   iOS (Capacitor) fires `resume`, then `visibilitychange`, often `focus`, and
   reconnect fires `online`; desktop browsers fire `visibilitychange` + `focus`.
   Wiring each of them separately to a refresh made one return to the app cost
   three or four identical refreshes per screen. Every data hook subscribes here
   instead and receives a single activation per burst, plus how long the page
   was hidden so it can skip work that a still-connected Realtime socket covers.

   No network work happens in this module. */

export type AppActivation = {
  /** Milliseconds the page was hidden before this activation (0 if it never was). */
  hiddenMs: number;
  /** The network came back after an observed offline period. */
  reconnected: boolean;
};

type Listener = (activation: AppActivation) => void;

const BURST_MS = 2000;
const listeners = new Set<Listener>();
let installed = false;
let hiddenSince: number | null = null;
let offlineSeen = false;
let lastEmit = -Infinity;
let pendingHidden = 0;
let pendingReconnect = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export const appHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

function flush() {
  timer = undefined;
  if (appHidden()) return;
  const activation = { hiddenMs: pendingHidden, reconnected: pendingReconnect };
  pendingHidden = 0;
  pendingReconnect = false;
  lastEmit = Date.now();
  for (const listener of [...listeners]) {
    try { listener(activation); } catch { /* One consumer must not break the others. */ }
  }
}

function signal(kind: "visible" | "resume" | "focus" | "online") {
  if (appHidden()) return;
  const now = Date.now();
  if (hiddenSince !== null) {
    // At least 1 ms: a pause/resume pair in the same millisecond is still a real return.
    pendingHidden = Math.max(pendingHidden, now - hiddenSince, 1);
    hiddenSince = null;
  }
  if (kind === "online" && offlineSeen) {
    offlineSeen = false;
    pendingReconnect = true;
  }
  // A reconnect or a real return from the background always gets through;
  // repeated focus/resume/visibility events inside one burst do not.
  const important = pendingReconnect || pendingHidden > 0;
  if (!important && now - lastEmit < BURST_MS) return;
  if (timer === undefined) timer = setTimeout(flush, 0);
}

function install() {
  if (installed || typeof window === "undefined" || typeof document === "undefined") return;
  installed = true;
  if (appHidden()) hiddenSince = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (appHidden()) { hiddenSince ??= Date.now(); return; }
    signal("visible");
  });
  // Capacitor's `pause`/`resume` arrive on document.
  document.addEventListener("pause", () => { hiddenSince ??= Date.now(); });
  document.addEventListener("resume", () => signal("resume"));
  window.addEventListener("focus", () => signal("focus"));
  window.addEventListener("offline", () => { offlineSeen = true; });
  window.addEventListener("online", () => signal("online"));
}

/** Subscribe to coalesced activations. Returns an unsubscribe function. */
export function onAppActive(listener: Listener): () => void {
  install();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** An interval that only runs its callback while the page is visible. */
export function visibleInterval(callback: () => void, ms: number): () => void {
  const id = setInterval(() => { if (!appHidden()) callback(); }, ms);
  return () => clearInterval(id);
}

/** Test hook: forget coalescing state. */
export function resetAppLifecycleForTests() {
  listeners.clear();
  hiddenSince = null; offlineSeen = false; lastEmit = -Infinity;
  pendingHidden = 0; pendingReconnect = false;
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}
