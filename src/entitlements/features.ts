import registry from "./features.json";

export type Tier = "free" | "plus";
export type Feature = keyof typeof registry;
export const FEATURES = registry;
export function isFeature(value: string): value is Feature {
  return Object.hasOwn(FEATURES, value);
}
export function wouldAllowFeature(feature: Feature, tier: Tier | null): boolean {
  return isFeature(feature) && (FEATURES[feature].requiredTier === "free" || tier === "plus");
}
// `enforce` is the server-resolved household policy (resolve_household_entitlements.enforced).
// It is not a Plus grant and never replaces membership or role authorization.
export function canUseFeature(feature: Feature, tier: Tier | null, enforce: boolean): boolean {
  return isFeature(feature) && (!enforce || wouldAllowFeature(feature, tier));
}
