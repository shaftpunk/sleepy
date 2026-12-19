// Last server-verified enforcement decision per user and household, for offline or
// failed refreshes only. Never a tier or grant: Plus itself is never cached and lapses
// at the resolver's validUntil/recheck boundary. A live resolution always replaces this,
// and every Plus-protected server operation is enforced independently of it.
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
