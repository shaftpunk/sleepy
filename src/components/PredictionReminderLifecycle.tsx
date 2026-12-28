import { useFeatureAccess, useFeatureLocked, usePaidUntil } from "../entitlements/preview";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useAuth } from "../auth/AuthProvider";
import { useAppStore } from "../stores/appStore";
import { useAnalyticsData } from "../hooks/useAnalyticsData";
import { calculateNextSleep } from "../analytics/nextSleep";
import { useTranslation } from "../i18n";
import { preferenceChanged, preservePendingReminder, reconcileReminder, reminderAvailable, reminderKey, requestReminderPermission } from "../services/predictionReminder";
import { sessionGeneration, isSessionGenerationCurrent } from "../auth/sessionLifecycle";

function subscribe(listener: () => void) {
  window.addEventListener(preferenceChanged, listener);
  return () => window.removeEventListener(preferenceChanged, listener);
}
function usePreference(key: string) {
  return useSyncExternalStore(subscribe, () => localStorage.getItem(key) === "1");
}

export function ReminderSetting({ user, baby }: { user: string; baby: string }) {
  const { t } = useTranslation();
  const allowed = useFeatureAccess()("smart_insights");
  const locked = useFeatureLocked()("smart_insights");
  const key = reminderKey(user, baby);
  const enabled = usePreference(key);
  const [denied, setDenied] = useState(false);
  if (!allowed) return locked ? <a className="settings-text-link" href="/settings/plus">{t("onsetReminder.setting")} · Sleepy Plus</a> : null;
  if (!reminderAvailable()) {
    return <div className="notification-settings__card">
      <div className="notification-setting-row">
        <div>
          <strong>{t("onsetReminder.setting")}</strong>
          <p>{t("onsetReminder.iphoneOnly")}</p>
        </div>
      </div>
    </div>;
  }
  return <div><label><input type="checkbox" checked={enabled} onChange={async event => {
    const checked = event.target.checked;
    if (checked && !await requestReminderPermission().catch(() => false)) { setDenied(true); return; }
    setDenied(false);
    localStorage.setItem(key, checked ? "1" : "0");
    window.dispatchEvent(new Event(preferenceChanged));
  }} /> {t("onsetReminder.setting")}</label>
    <p className="muted">{t(denied ? "onsetReminder.permission" : "onsetReminder.timing")}</p>
  </div>;
}

function cancelReminder() {
  void reconcileReminder(null);
}

function EnabledReminder({ user, baby }: { user: string; baby: { id: string; birth_date?: string | null } }) {
  const { sessions, active, loading, isSleepHistoryCurrent, sleepHistoryFreshness } = useAnalyticsData(baby.id, cancelReminder);
  const { t } = useTranslation();
  const generation = sessionGeneration();
  const until = usePaidUntil();
  const expires = until ? Date.parse(until) : Infinity;
  useLayoutEffect(() => cancelReminder, []);
  useEffect(() => {
    const isCurrent = () => isSessionGenerationCurrent(generation) && useAppStore.getState().currentBabyId === baby.id &&
      localStorage.getItem(reminderKey(user, baby.id)) === "1" && isSleepHistoryCurrent();
    const scopeIsCurrent = () => isSessionGenerationCurrent(generation) && useAppStore.getState().currentBabyId === baby.id &&
      localStorage.getItem(reminderKey(user, baby.id)) === "1";
    if (loading || !scopeIsCurrent()) return;
    if (sleepHistoryFreshness === "sleeping" || active) {
      void reconcileReminder(null, scopeIsCurrent);
      return;
    }
    if (sleepHistoryFreshness === "unavailable") {
      const wakeAnchor = sessions.reduce<typeof sessions[number] | null>((latest, session) =>
        !latest || session.endMs > latest.endMs ? session : latest, null);
      const expectedEvent = wakeAnchor ? [user, baby.id, wakeAnchor.id].join(".") : null;
      void preservePendingReminder(expectedEvent, scopeIsCurrent, expires);
      return;
    }
    if (!isCurrent()) return;
    const { peak } = calculateNextSleep({ sessions, active, now: Date.now(), wakeWindow: { birthDate: baby.birth_date } });
    const anchor = peak && sessions.find(s => s.endMs === peak.anchorEnd);
    void reconcileReminder(peak && anchor ? {
      event: [user, baby.id, anchor.id].join("."),
      peak: peak.peakTime, expires,
      title: t("onsetReminder.title"),
      body: t("onsetReminder.body"),
    } : null, isCurrent);
  }, [sessions, active, loading, user, baby, t, expires, generation, isSleepHistoryCurrent, sleepHistoryFreshness]);
  return null;
}

export default function PredictionReminderLifecycle() {
  const { user } = useAuth();
  const baby = useAppStore(s => s.babies.find(b => b.id === s.currentBabyId));
  const allowed = useFeatureAccess()("smart_insights");
  const enabled = usePreference(user && baby ? reminderKey(user.id,baby.id) : "") && allowed;
  useEffect(() => {
    if (reminderAvailable() && (!enabled || !user || !baby)) void reconcileReminder(null);
  }, [enabled,user,baby]);
  return reminderAvailable() && enabled && user && baby ? <EnabledReminder key={`${user.id}:${baby.id}`} user={user.id} baby={baby} /> : null;
}
