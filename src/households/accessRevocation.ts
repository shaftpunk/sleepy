// Loss of access to a baby (removed from the household, baby unlinked,
// transferred or deleted).
//
// The server already enforces this immediately: RLS returns no rows and
// Realtime stops delivering changes for the baby. This module handles what the
// device still holds: rows already on screen, in-memory caches, and data
// waiting on the device that can never be uploaded any more.
//
// Two steps: a suspicion (the household context resolved to no membership for
// the baby) is reported here; BabyLoader confirms it against the RLS-filtered
// baby list and only then purges, so a transient read can never delete an
// unsynced entry.
import { revokeSleepHistory } from "../services/sleepHistoryCache";
import { clearEvidenceCache } from "../components/home-clock/evidence";

type Listener = (babyId: string) => void;
const listeners = new Set<Listener>();

export function onBabyAccessSuspect(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function reportBabyAccessSuspect(babyId: string): void {
  for (const listener of [...listeners]) {
    try { listener(babyId); } catch { /* One listener must not block the others. */ }
  }
}

// Device-stored entries that carry a baby's records or answers. Keys contain
// the baby id; ids are UUIDs, so a substring match cannot hit another baby.
const BABY_SCOPED_PREFIXES = ["break:", "sleepy:settle:1:", "sleepy:prediction:v1:", "sleepy.onset."];

type Confirm<Baby extends { id: string }> = {
  getBabies: () => Promise<Baby[]>;
  currentBabyId: () => string | null;
  setBabies: (babies: Baby[]) => void;
  select: (babyId: string | null) => void;
};
/** Confirm a suspicion against the RLS-filtered baby list. Only a successful
    read that no longer contains the baby purges; a failed read changes nothing
    (RLS still hides new data, and the next check repeats this). */
export async function confirmBabyAccessRevoked<Baby extends { id: string }>(babyId: string, deps: Confirm<Baby>): Promise<boolean> {
  let babies: Baby[];
  try { babies = await deps.getBabies(); } catch { return false; }
  if (babies.some(baby => baby.id === babyId)) return false;
  purgeBabyData(babyId);
  deps.setBabies(babies);
  if (deps.currentBabyId() === babyId) deps.select(babies[0]?.id ?? null);
  return true;
}

/** Confirmed revocation: drop everything this device holds for the baby. */
export function purgeBabyData(babyId: string): void {
  revokeSleepHistory(babyId);
  clearEvidenceCache();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.includes(babyId) && BABY_SCOPED_PREFIXES.some(prefix => key.startsWith(prefix))) localStorage.removeItem(key);
    }
  } catch { /* Storage unavailable: nothing persisted to remove. */ }
}
