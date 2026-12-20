import { useFeatureAccess, usePaidUntil } from "../entitlements/preview";
import { useEffect } from "react";
import { useAuth } from "../auth/AuthProvider";
import { useAppStore } from "../stores/appStore";
import { configureSleepLiveActivities, refreshSleepLiveActivities, clearSleepLiveActivities, liveActivitiesSupported, liveActivityBridge, applySleepPresentationChange } from "../services/liveActivityService";
import { SLEEP_PRESENTATION_CHANGED, type SleepPresentationChange } from "../services/sleepPresentationEvents";
import { subscribeToSleepChanges } from "../services/sleepRealtime";
import { onAppActive } from "../lib/appLifecycle";

export default function SleepLiveActivityLifecycle() {
  const { user, loading } = useAuth();
  const until = usePaidUntil();
  const smart = useFeatureAccess()("smart_live_activity");
  const babies = useAppStore(state => state.babies);
  const babyId = useAppStore(state => state.currentBabyId);
  useEffect(() => {
    if (!loading) void configureSleepLiveActivities(user?.id ?? null, babies.filter(baby => baby.id === babyId), smart, until);
  }, [loading, user?.id, babies, babyId, smart, until]);
  useEffect(() => {
    if (!liveActivitiesSupported()) return;
    // Coalesce bursts (native foreground + web activation, start + settle events)
    // into one snapshot read; that read is shared with Home (getActiveSleep).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(() => { void refreshSleepLiveActivities(); }, 150); };
    const changed = (event: Event) => { void applySleepPresentationChange((event as Event & { sleepChange?: SleepPresentationChange }).sleepChange ?? {}); };
    // Capacitor's document resume fires on willEnterForeground, which can still
    // be hidden/inactive. The native didBecomeActive event runs afterward.
    const foreground = liveActivityBridge.addListener("foreground", refresh).catch(() => null);
    window.addEventListener(SLEEP_PRESENTATION_CHANGED, changed);
    const off = [onAppActive(refresh), ...(babyId ? [subscribeToSleepChanges(babyId, refresh)] : [])];
    return () => {
      clearTimeout(timer);
      off.forEach(unsubscribe => unsubscribe());
      void foreground.then(handle => handle?.remove());
      window.removeEventListener(SLEEP_PRESENTATION_CHANGED, changed);
    };
  }, [babyId]);
  useEffect(() => () => { void clearSleepLiveActivities(); }, []);
  return null;
}
