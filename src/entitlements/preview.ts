import { canUseFeature, type Feature } from "./features";

// Tab-local design review only. Never confer a server entitlement.
export function previewAllows(feature: Feature) {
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
