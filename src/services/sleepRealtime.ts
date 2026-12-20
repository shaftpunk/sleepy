import { subscribeRows, type RowChange } from "./realtimeHub";
import { noteRemoteSleepChange } from "./sleepPresentationEvents";

/* All `sleep` listeners for a baby share one channel (see realtimeHub). The
   callback keeps its original first argument; the payload and a resync
   callback are optional additions so existing callers are unchanged. */
export function subscribeToSleepChanges(
  babyId: string,
  onChange: (sleepStarted?: boolean, change?: RowChange) => void,
  onResync?: () => void,
) {
  return subscribeRows("sleep", "baby_id", babyId, {
    change: change => {
      noteRemoteSleepChange(babyId, change);
      const row = change?.new;
      onChange(Boolean(change && change.eventType !== "DELETE" && row && row.endtime === null && row.deleted_at == null), change);
    },
    resync: () => { noteRemoteSleepChange(babyId); (onResync ?? (() => onChange(false)))(); },
  });
}
