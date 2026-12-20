import { FEATURES, isFeature, wouldAllowFeature, canUseFeature, type Feature, type Tier } from "./features";
import type { HouseholdContext } from "../households/context";

export type EntitlementResolution = { householdId: string; tier: Tier; isPlus: boolean; features: Feature[];
  verificationState: "verified"; verifiedAt: string; validUntil: string | null; recheckAt: string; policyVersion: 1;
  enforced: boolean;
  // Plus that exists only through verified sandbox evidence in an approved test household.
  sandboxTest: boolean };
// Purchase reconciliation reports tier only (its server allowlist omits the policy):
// pass requirePolicy=false there. Its result is never used as the enforcement decision.
export function parseEntitlementResolution(value: unknown, householdId: string, requirePolicy = true): EntitlementResolution {
  if (!value || typeof value !== "object") throw new Error("Invalid entitlement resolution");
  const row = value as Record<string, unknown>;
  const date = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
  if (row.household_id !== householdId || !["free", "plus"].includes(String(row.tier)) ||
    row.is_plus !== (row.tier === "plus") || row.verification_state !== "verified" || row.policy_version !== 1 ||
    (requirePolicy && typeof row.enforced !== "boolean") ||
    !date(row.verified_at) || !date(row.recheck_at) || (row.valid_until !== null && !date(row.valid_until)) ||
    !Array.isArray(row.features) || row.features.some(feature => typeof feature !== "string" || !isFeature(feature))) {
    throw new Error("Invalid entitlement scope or policy");
  }
  const expected = Object.keys(FEATURES).filter(key => wouldAllowFeature(key as Feature, row.tier as Tier)).sort();
  if (JSON.stringify([...row.features].sort()) !== JSON.stringify(expected)) throw new Error("Entitlement feature policy mismatch");
  return { householdId, tier: row.tier as Tier, isPlus: row.is_plus as boolean, features: row.features as Feature[],
    verificationState: "verified", verifiedAt: row.verified_at, validUntil: row.valid_until as string | null,
    recheckAt: row.recheck_at, policyVersion: 1, enforced: row.enforced === false ? false : true,
    sandboxTest: row.tier === "plus" && row.sandbox_test === true };
}
export function sameHouseholdContext(a: HouseholdContext | null, b: HouseholdContext | null): boolean {
  return Boolean(a && b && a.userId === b.userId && a.babyId === b.babyId && a.householdId === b.householdId);
}
const VERIFIED_GRANT_MS = 300_000;
/** A confirmed Free result under an enforced policy grants nothing, so keeping it
    longer can only keep the device more restricted; it is re-verified after
    15 min while visible, and at once on return from the background, reconnect,
    purchase, restore, reconciliation or a household change. */
export const ENFORCED_FREE_MS = 900_000;
// Never rely on a successful refresh to expire a previous authorization.
export function accessDeadline(row: EntitlementResolution, received: number) {
  const server = Date.parse(row.verifiedAt);
  const recheck = Date.parse(row.recheckAt);
  if (row.tier === "free" && row.enforced === true) {
    // Honour a scheduled server boundary (an override starting or ending) that
    // is earlier than the server's routine 5-minute recheck.
    const scheduled = recheck - server < VERIFIED_GRANT_MS - 1000 ? recheck : Infinity;
    return Math.min(scheduled, received + ENFORCED_FREE_MS);
  }
  const boundary = Math.min(recheck, row.validUntil === null ? Infinity : Date.parse(row.validUntil));
  return Math.min(boundary, received + Math.min(VERIFIED_GRANT_MS, boundary - server));
}

// Without a current verified resolution the household's last verified policy applies,
// and an unknown policy is enforced: a failed request never unlocks Plus features.
export function effectiveEnforcement(resolution: EntitlementResolution | null, lastVerified: boolean | null) {
  return resolution ? resolution.enforced : lastVerified ?? true;
}
// Plus features computed on the device from records the user may already read. Features
// that need the server (family sharing, sound monitoring and its timeline) are never
// unlocked offline; the server would refuse them regardless.
export const OFFLINE_PLUS_FEATURES: readonly Feature[] = ["advanced_analysis", "full_history", "smart_insights", "smart_live_activity", "export"];
// offlinePlus applies only without a live resolution, which always takes precedence.
export function entitlementAccess(resolution: EntitlementResolution | null, enforced: boolean, offlinePlus = false) {
  const tier = resolution?.tier ?? null;
  return { tier, isPlus: resolution?.isPlus ?? false,
    canUse: (feature: Feature) => canUseFeature(feature, tier, enforced) ||
      (!resolution && offlinePlus && isFeature(feature) && OFFLINE_PLUS_FEATURES.includes(feature)),
    wouldAllow: (feature: Feature) => wouldAllowFeature(feature, tier) };
}
