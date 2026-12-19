// Last server-verified enforcement decision per user and household, for offline or
// failed refreshes only. Not a grant: offline Plus is the separate, bounded entry below.
// A live resolution always replaces both, and every Plus-protected server operation is
// enforced independently of them.
const KEY = "sleepy.plusPolicy.v1";
// An unenforced decision is trusted offline for a bounded time only; enforced never lapses.
export const UNENFORCED_POLICY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function read(): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function cachedEnforcement(userId: string, householdId: string, now = Date.now()): boolean | null {
  const value = read()[userId + ":" + householdId] as { enforced?: unknown; at?: unknown } | undefined;
  if (!value || typeof value !== "object" || typeof value.enforced !== "boolean" || typeof value.at !== "number") return null;
  if (value.enforced) return true;
  return value.at <= now && now - value.at < UNENFORCED_POLICY_MAX_AGE_MS ? false : null;
}

export function rememberEnforcement(userId: string, householdId: string, enforced: boolean, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [userId + ":" + householdId]: { enforced, at: now } }));
  } catch {
    /* Storage unavailable: an unknown policy stays enforced. */
  }
}

export function forgetEnforcement() {
  try { localStorage.removeItem(KEY); } catch { /* nothing cached */ }
}

// Previously verified Plus, for local premium features while the resolver cannot be
// reached. Written only from a verified resolver row with tier plus for this exact user
// and household (the resolver never counts sandbox sources), and usable until the earlier
// of 24 hours after that verification and the paid end the server reported. A confirmed
// Free result or access denial removes it at once; sign-out removes every entry.
const PLUS_KEY = "sleepy.plusOffline.v1";
export const OFFLINE_PLUS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
type PlusEntry = { verifiedAt: number; validUntil: number | null };

function readPlus(): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PLUS_KEY) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}
function writePlus(entries: Record<string, unknown>) {
  try { localStorage.setItem(PLUS_KEY, JSON.stringify(entries)); } catch { /* not cached: offline stays Free */ }
}

/** End (epoch ms) of offline Plus for this user and household, or null when none applies. */
export function cachedPlusUntil(userId: string, householdId: string, now = Date.now()): number | null {
  const entry = readPlus()[userId + ":" + householdId] as Partial<PlusEntry> | undefined;
  if (!entry || typeof entry !== "object" || typeof entry.verifiedAt !== "number" || !Number.isFinite(entry.verifiedAt) ||
    !(entry.validUntil === null || (typeof entry.validUntil === "number" && Number.isFinite(entry.validUntil)))) return null;
  if (entry.verifiedAt > now) return null; // clock moved backwards: never extend
  const end = Math.min(entry.verifiedAt + OFFLINE_PLUS_MAX_AGE_MS, entry.validUntil ?? Infinity);
  return now < end ? end : null;
}

export function rememberPlus(userId: string, householdId: string, validUntil: string | null, now = Date.now()) {
  const until = validUntil === null ? null : Date.parse(validUntil);
  if (until !== null && !Number.isFinite(until)) return forgetPlus(userId, householdId);
  writePlus({ ...readPlus(), [userId + ":" + householdId]: { verifiedAt: now, validUntil: until } });
}

export function forgetPlus(userId: string, householdId: string) {
  const entries = readPlus();
  if (!(userId + ":" + householdId in entries)) return;
  delete entries[userId + ":" + householdId];
  writePlus(entries);
}

/** Sign-out: remove every cached policy and offline Plus entry. */
export function forgetEntitlementCache() {
  forgetEnforcement();
  try { localStorage.removeItem(PLUS_KEY); } catch { /* nothing cached */ }
}
