// Native push can register a synchronous invalidation plus an authenticated detach.
// Its registration callbacks must capture the generation and check it before saving.
let generation = 0;
const cleanup = new Set<() => Promise<void>>();

export const sessionGeneration = () => generation;
export const isSessionGenerationCurrent = (value: number) => value === generation;
const invalidated = new Set<() => void>();
/** Synchronous, in-memory cleanup on ANY session change: explicit sign-out,
    account switch, an ended or revoked session, account deletion. */
export function onSessionInvalidated(listener: () => void): () => void {
  invalidated.add(listener);
  return () => { invalidated.delete(listener); };
}
export function invalidateSessionWork() {
  generation++;
  for (const listener of [...invalidated]) {
    try { listener(); } catch { /* One cache must not block the others. */ }
  }
}
export function registerBeforeSignOut(handler: () => Promise<void>): () => void {
  cleanup.add(handler);
  return () => { cleanup.delete(handler); };
}
export async function prepareSignOut(): Promise<void> {
  invalidateSessionWork();
  // Fail before signOut if authenticated device-token removal fails; allow retry.
  await Promise.all(Array.from(cleanup, (handler) => handler()));
}
