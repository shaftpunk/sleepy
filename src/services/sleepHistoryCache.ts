import { getSleepsOverlappingPeriod, type SleepRecord } from "./sleepService";
import { subscribeToSleepChanges } from "./sleepRealtime";
import type { RowChange } from "./realtimeHub";
import { SLEEP_PRESENTATION_CHANGED, type SleepPresentationChange } from "./sleepPresentationEvents";
import { publishSleepEstimateHistory } from "./sleepEstimateService";
import { onSessionInvalidated, registerBeforeSignOut, sessionGeneration } from "../auth/sessionLifecycle";
import { onAppActive, visibleInterval } from "../lib/appLifecycle";

/* Shared per-baby sleep history for the analysis window (35 days).

   Before: every useAnalyticsData instance (Home, Insights, the iOS reminder)
   re-downloaded the full window every 60 s, also while hidden, and again on
   each focus/resume/online/visibility event and each Realtime event.

   Now one entry per (session, baby):
   - loads the window once, then keeps it current from confirmed write results
     and Realtime payloads (both carry the full row),
   - trims rows that age out of the window locally (no request),
   - re-reads the window only when an event could have been missed: Realtime
     reconnected, the app was hidden long enough for the socket to drop, a write
     whose result is not a complete patch, or a slow visible safety interval.

   The rows served are always the same set the original query returns at that
   moment, `baby_id = X, deleted_at is null, starttime < now and (endtime is
   null or endtime > now - 35 days)`, so predictions receive identical input.
   Isolation: entries are keyed by session generation and cleared before
   sign-out; RLS still governs every read and every Realtime event. */

export const ANALYTICS_WINDOW_DAYS = 35;
const WINDOW_MS = ANALYTICS_WINDOW_DAYS * 86400000;
/** Re-read after this much hidden time: suspended sockets miss events silently. */
const HIDDEN_RESYNC_MS = 5 * 60000;
/** Visible safety net for silently broken sockets (was a full read every 60 s). */
const SAFETY_RESYNC_MS = 15 * 60000;
/** Keep a subscription alive briefly after the last screen leaves (navigation). */
const LINGER_MS = 2 * 60000;
const PATCH_DEBOUNCE_MS = 250;

export type SleepHistoryCause =
  | { kind: "fetch" }
  | { kind: "error" }
  | { kind: "change"; sleepStarted: boolean; patched: boolean; local: boolean };

export type SleepHistorySnapshot = {
  babyId: string;
  generation: number;
  rows: SleepRecord[];
  from: number;
  to: number;
  /** revoked: access to the baby was lost; consumers must drop the rows they hold. */
  status: "loading" | "fresh" | "unavailable" | "revoked";
  version: number;
};

type Listener = (snapshot: SleepHistorySnapshot, cause: SleepHistoryCause) => void;

type Entry = {
  babyId: string;
  generation: number;
  rows: SleepRecord[];
  signature: string;
  from: number;
  to: number;
  status: SleepHistorySnapshot["status"];
  version: number;
  listeners: Set<Listener>;
  inflight: Promise<void> | null;
  queued: boolean;
  lastFetch: number;
  stopRealtime: () => void;
  linger?: ReturnType<typeof setTimeout>;
  debounce?: ReturnType<typeof setTimeout>;
  fetchCount: number;
};

const entries = new Map<string, Entry>();
const keyOf = (babyId: string, generation = sessionGeneration()) => generation + ":" + babyId;

function signatureOf(rows: SleepRecord[]) {
  return JSON.stringify(rows.map(row => [row.id, row.starttime, row.endtime, row.durationminutes, row.sleep_type,
    row.rate, row.note ?? null, row.updated_at ?? null, row.updated_by_user_id ?? null]));
}

function snapshotOf(entry: Entry): SleepHistorySnapshot {
  return { babyId: entry.babyId, generation: entry.generation, rows: entry.rows, from: entry.from, to: entry.to,
    status: entry.status, version: entry.version };
}

function emit(entry: Entry, cause: SleepHistoryCause) {
  const snapshot = snapshotOf(entry);
  for (const listener of [...entry.listeners]) {
    try { listener(snapshot, cause); } catch { /* One consumer must not break the others. */ }
  }
}

/** Same predicate as the window query at time `now`. A device clock can trail the
    server by a few seconds, so a just-started sleep is admitted up to 60 s early. */
const START_SKEW_MS = 60000;
function inWindow(row: SleepRecord, now: number) {
  const start = Date.parse(row.starttime);
  if (!(start < now + START_SKEW_MS)) return false;
  if (row.endtime == null) return true;
  return Date.parse(row.endtime) > now - WINDOW_MS;
}

function byStart(a: SleepRecord, b: SleepRecord) {
  return Date.parse(a.starttime) - Date.parse(b.starttime);
}

/** Replace rows (same order rules as the query) and keep the array identity when nothing changed. */
function commit(entry: Entry, rows: SleepRecord[], from: number, to: number) {
  const signature = signatureOf(rows);
  entry.from = from;
  entry.to = to;
  if (signature === entry.signature) return false;
  entry.rows = rows;
  entry.signature = signature;
  entry.version++;
  publishSleepEstimateHistory(entry.babyId, rows, from, to, entry.generation);
  return true;
}

function current(entry: Entry) {
  return entries.get(keyOf(entry.babyId, entry.generation)) === entry && entry.generation === sessionGeneration();
}

function fetchWindow(entry: Entry): Promise<void> {
  if (entry.inflight) {
    // A change arrived during a read: read again afterwards so it cannot be lost.
    entry.queued = true;
    return entry.inflight;
  }
  const run = async () => {
    do {
      entry.queued = false;
      const to = Date.now(), from = to - WINDOW_MS;
      entry.fetchCount++;
      try {
        const data = await getSleepsOverlappingPeriod(entry.babyId, new Date(from).toISOString(), new Date(to).toISOString());
        if (!current(entry)) return;
        entry.lastFetch = Date.now();
        const rows = data.filter(row => row.baby_id === entry.babyId);
        entry.status = "fresh";
        if (!commit(entry, rows, from, to)) publishSleepEstimateHistory(entry.babyId, entry.rows, from, to, entry.generation);
        emit(entry, { kind: "fetch" });
      } catch (error) {
        if (!current(entry)) return;
        entry.status = "unavailable";
        console.error("Analytics sleep load failed:", error);
        emit(entry, { kind: "error" });
      }
    } while (entry.queued && current(entry));
  };
  entry.inflight = run().finally(() => { entry.inflight = null; });
  return entry.inflight;
}

function scheduleFetch(entry: Entry) {
  clearTimeout(entry.debounce);
  entry.debounce = setTimeout(() => { if (current(entry)) void fetchWindow(entry); }, PATCH_DEBOUNCE_MS);
}

/** Apply confirmed rows (write result or Realtime payload). Returns false if a re-read is needed. */
function patch(entry: Entry, rows: ReadonlyArray<Partial<SleepRecord> & { id: string }>, removedIds: readonly string[] = []) {
  if (entry.status !== "fresh") return false;
  const now = Date.now();
  const next = new Map(entry.rows.map(row => [row.id, row]));
  for (const id of removedIds) next.delete(id);
  for (const incoming of rows) {
    const previous = next.get(incoming.id);
    // Merge so a Realtime UPDATE that omits unchanged TOASTed columns keeps them.
    const row = { ...(previous ?? {}), ...incoming } as SleepRecord;
    if (typeof row.starttime !== "string" || !("endtime" in row) || typeof row.baby_id !== "string") return false;
    if (row.baby_id !== entry.babyId || row.deleted_at || !inWindow(row, now)) next.delete(row.id);
    else next.set(row.id, row);
  }
  const rowsNow = [...next.values()].filter(row => inWindow(row, now)).sort(byStart);
  commit(entry, rowsNow, now - WINDOW_MS, Math.max(entry.to, now));
  return true;
}

function onRealtime(entry: Entry, sleepStarted: boolean | undefined, change: RowChange | undefined) {
  if (!current(entry)) return;
  const started = Boolean(sleepStarted);
  const row = change?.new as (Partial<SleepRecord> & { id?: string }) | null | undefined;
  let patched = false;
  if (change?.eventType === "DELETE") {
    const id = change.old?.id;
    patched = typeof id === "string" && patch(entry, [], [id]);
  } else if (row && typeof row.id === "string") {
    patched = patch(entry, [row as Partial<SleepRecord> & { id: string }]);
  }
  if (!patched) scheduleFetch(entry);
  emit(entry, { kind: "change", sleepStarted: started, patched, local: false });
}

function onLocalWrite(entry: Entry, change: SleepPresentationChange) {
  if (!current(entry) || change.snapshot) return;
  const rows = (change.rows ?? []).filter(row => row.baby_id === entry.babyId) as Array<Partial<SleepRecord> & { id: string }>;
  const removed = (change.removedIds ?? []).filter(id => entry.rows.some(row => row.id === id));
  const described = change.rows !== undefined || change.removedIds !== undefined;
  // A confirmed write for another baby (or a removal outside this window) changes nothing here.
  if (described && rows.length === 0 && removed.length === 0 && entry.status === "fresh") return;
  const patched = described && patch(entry, rows, removed);
  // Unknown write shape (offline settle, split, undo of a delete): re-read once.
  if (!patched) scheduleFetch(entry);
  emit(entry, { kind: "change", sleepStarted: true, patched, local: true });
}

function trim(entry: Entry) {
  if (entry.status !== "fresh") return;
  const now = Date.now();
  const kept = entry.rows.filter(row => inWindow(row, now));
  if (kept.length !== entry.rows.length && commit(entry, kept, now - WINDOW_MS, Math.max(entry.to, now))) {
    emit(entry, { kind: "fetch" });
  }
}

function dispose(entry: Entry) {
  clearTimeout(entry.linger);
  clearTimeout(entry.debounce);
  entry.stopRealtime();
  if (entries.get(keyOf(entry.babyId, entry.generation)) === entry) entries.delete(keyOf(entry.babyId, entry.generation));
}

function create(babyId: string): Entry {
  const entry: Entry = { babyId, generation: sessionGeneration(), rows: [], signature: "", from: 0, to: 0,
    status: "loading", version: 0, listeners: new Set(), inflight: null, queued: false, lastFetch: 0,
    stopRealtime: () => {}, fetchCount: 0 };
  entries.set(keyOf(babyId), entry);
  entry.stopRealtime = subscribeToSleepChanges(babyId,
    (started, change) => onRealtime(entry, started, change),
    () => { if (current(entry)) void fetchWindow(entry); });
  void fetchWindow(entry);
  return entry;
}

let installed = false;
function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener(SLEEP_PRESENTATION_CHANGED, event => {
    const change = (event as Event & { sleepChange?: SleepPresentationChange }).sleepChange ?? {};
    for (const entry of [...entries.values()]) onLocalWrite(entry, change);
  });
  onAppActive(({ hiddenMs, reconnected }) => {
    for (const entry of [...entries.values()]) {
      if (!current(entry) || entry.listeners.size === 0) continue;
      if (reconnected || hiddenMs >= HIDDEN_RESYNC_MS || entry.status !== "fresh") void fetchWindow(entry);
    }
  });
  visibleInterval(() => {
    for (const entry of [...entries.values()]) {
      if (!current(entry) || entry.listeners.size === 0) continue;
      trim(entry);
      if (Date.now() - entry.lastFetch >= SAFETY_RESYNC_MS) void fetchWindow(entry);
    }
  }, 60000);
  registerBeforeSignOut(async () => { clearSleepHistory(); });
  onSessionInvalidated(() => clearSleepHistory());
}

/** Subscribe to a baby's analysis window. The listener is called immediately when data is cached. */
export function subscribeSleepHistory(babyId: string, listener: Listener): () => void {
  install();
  let entry = entries.get(keyOf(babyId));
  if (entry && !current(entry)) { dispose(entry); entry = undefined; }
  if (!entry) entry = create(babyId);
  clearTimeout(entry.linger);
  entry.listeners.add(listener);
  const target = entry;
  if (target.status !== "loading") {
    // Cached: serve immediately; re-read only if the cache could be stale.
    queueMicrotask(() => { if (target.listeners.has(listener)) listener(snapshotOf(target), { kind: "fetch" }); });
    if (target.status !== "fresh") void fetchWindow(target);
  }
  return () => {
    target.listeners.delete(listener);
    if (target.listeners.size === 0) target.linger = setTimeout(() => { if (target.listeners.size === 0) dispose(target); }, LINGER_MS);
  };
}

/** Force a re-read (explicit reload, or a consumer that knows the cache is behind). */
export function refreshSleepHistory(babyId: string): Promise<void> {
  const entry = entries.get(keyOf(babyId));
  return entry && current(entry) ? fetchWindow(entry) : Promise.resolve();
}

export function getSleepHistorySnapshot(babyId: string): SleepHistorySnapshot | null {
  const entry = entries.get(keyOf(babyId));
  return entry && current(entry) ? snapshotOf(entry) : null;
}

/** Drop every cached row (sign-out, account switch, access revocation). */
export function clearSleepHistory(babyId?: string) {
  for (const entry of [...entries.values()]) if (!babyId || entry.babyId === babyId) dispose(entry);
}

/** Access to the baby was revoked: screens still subscribed are given an empty,
    unavailable window at once (they must not keep showing the rows), then the
    entry is dropped. */
export function revokeSleepHistory(babyId: string) {
  for (const entry of [...entries.values()]) {
    if (entry.babyId !== babyId) continue;
    entry.status = "revoked";
    commit(entry, [], 0, 0);
    emit(entry, { kind: "error" });
    entry.listeners.clear();
    dispose(entry);
  }
}

/** Diagnostics and tests. */
export const sleepHistoryFetchCount = (babyId: string) => entries.get(keyOf(babyId))?.fetchCount ?? 0;
