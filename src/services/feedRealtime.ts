import { subscribeRows } from "./realtimeHub";

/* Feed listeners for a baby share one channel (see realtimeHub). A lost and
   recovered connection is reported as a change so callers re-read. */
export function subscribeToFeedChanges(
  babyId: string,
  onChange: () => void,
) {
  return subscribeRows("feed", "baby_id", babyId, { change: () => onChange(), resync: () => onChange() });
}
