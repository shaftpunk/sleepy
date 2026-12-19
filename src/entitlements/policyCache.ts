// Last server-verified enforcement decision per user and household, for offline or
// failed refreshes only. Never a tier or grant. A live resolution always replaces it,
// and every Plus-protected server operation is enforced independently of it.
const KEY = "sleepy.plusPolicy.v1";

function read(): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function cachedEnforcement(userId: string, householdId: string): boolean | null {
  const value = read()[userId + ":" + householdId];
  return typeof value === "boolean" ? value : null;
}

export function rememberEnforcement(userId: string, householdId: string, enforced: boolean) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [userId + ":" + householdId]: enforced }));
  } catch {
    /* Storage unavailable: an unknown policy stays enforced. */
  }
}

export function forgetEnforcement() {
  try { localStorage.removeItem(KEY); } catch { /* nothing cached */ }
}
