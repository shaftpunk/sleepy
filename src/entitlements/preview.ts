import { canUseFeature, type Feature } from "./features";

import { useEntitlements } from "./EntitlementProvider";
// Tab-local design review only. Never confer a server entitlement.
function previewAllows(feature: Feature) {
  if (import.meta.env.DEV) {
    try {
      const tier = sessionStorage.getItem("sleepy.review");
      if (tier === "free" || tier === "expired")
        return canUseFeature(feature, "free", true);
    } catch {
      /* Storage may be disabled. Keep the release experience. */
    }
  }
  return true;
}

export function usePaidUntil() {
  const { enforcementEnabled, validUntil } = useEntitlements();
  return enforcementEnabled ? validUntil : null;
}

// Review mode may narrow access, never override the resolved household.
export function useFeatureAccess() {
  const { canUse } = useEntitlements();
  return (feature: Feature) => canUse(feature) && previewAllows(feature);
}

// Whether to show a lock or upgrade prompt. While the first resolution for the
// household is loading, access stays denied but no prompt is shown, so a Plus
// household never sees a temporary paywall. A failed request ends loading.
export function useFeatureLocked() {
  const { canUse, loading } = useEntitlements();
  return (feature: Feature) => previewAllows(feature) ? !loading && !canUse(feature) : true;
}
