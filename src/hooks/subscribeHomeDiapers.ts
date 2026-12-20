import { subscribeRows } from "../services/realtimeHub";

// Reuse the baby-scoped subscription for the latest activity row only.
export function subscribeHomeDiapers(babyId: string, reload: () => void) {
  return subscribeRows("diaper_changes", "baby_id", babyId, { change: () => reload(), resync: () => reload() });
}
