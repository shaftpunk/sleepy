export const SLEEP_PRESENTATION_CHANGED = "sleepy:sleep-presentation-changed";
export type SleepPresentationChange = { endedSleepId?: string;
  snapshot?: { babyId: string; activeSleepId: string | null; generation: number };
  /** Rows exactly as returned by the confirmed write, so caches can patch instead of refetching. */
  rows?: ReadonlyArray<{ id: string; baby_id: string }>;
  /** Ids soft-deleted by the confirmed write. */
  removedIds?: readonly string[] };
let revision = 0;
export const sleepPresentationRevision = () => revision;

// Optional companion UI, invoked only after successful sleep writes. Never let
// a listener/bridge failure alter the result of a database operation.
export function notifySleepPresentationChanged(change: SleepPresentationChange = {}): void {
  if (!change.snapshot) revision++;
  try { window.dispatchEvent(Object.assign(new Event(SLEEP_PRESENTATION_CHANGED), { sleepChange: change })); }
  catch { /* Presentation is optional, including outside a browser. */ }
}

// Remote (Realtime) sleep changes per baby. Shared in-flight reads are keyed by
// this, so a read started before another device's write is never reused by a
// reader reacting to that write.
const remoteRevisions = new Map<string, number>();
const seenChanges = new WeakSet<object>();
export const remoteSleepRevision = (babyId: string) => remoteRevisions.get(babyId) ?? 0;
export function noteRemoteSleepChange(babyId: string, change?: object): void {
  if (change) {
    if (seenChanges.has(change)) return;
    seenChanges.add(change);
  }
  remoteRevisions.set(babyId, remoteSleepRevision(babyId) + 1);
}
