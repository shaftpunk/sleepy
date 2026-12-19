import { supabase } from "../lib/supabase";
import { useAppStore } from "../stores/appStore";
import { translate, type TranslationKey } from "../i18n";

function t(key: TranslationKey, params?: Record<string, string | number>): string {
  return translate(useAppStore.getState().language, key, params);
}

export async function getNotificationSettings(userId: string, babyId: string) {
  const { data, error } = await supabase.from("notification_settings")
    .select("feeding_reminder_enabled,feeding_reminder_minutes")
    .eq("user_id", userId).eq("baby_id", babyId).maybeSingle();
  if (error) throw new Error(t("notifications.errorCouldNotLoadDetailed", { error: error.message }));
  return data ?? { feeding_reminder_enabled: false, feeding_reminder_minutes: 180 };
}

export interface SleepEventNotificationSettings {
  notify_sleep_started: boolean;
  notify_sleep_ended: boolean;
}

const DEFAULT_SLEEP_EVENT_SETTINGS: SleepEventNotificationSettings = {
  notify_sleep_started: false,
  notify_sleep_ended: false,
};

export async function getSleepEventNotificationSettings(
  userId: string,
  babyId: string,
): Promise<SleepEventNotificationSettings> {
  const { data, error } = await supabase
    .from("notification_settings")
    .select("notify_sleep_started, notify_sleep_ended")
    .eq("user_id", userId)
    .eq("baby_id", babyId)
    .maybeSingle();

  if (error) {
    throw new Error(
      t("notifications.errorCouldNotLoadDetailed", { error: error.message }),
    );
  }

  return data
    ? {
        notify_sleep_started: data.notify_sleep_started,
        notify_sleep_ended: data.notify_sleep_ended,
      }
    : DEFAULT_SLEEP_EVENT_SETTINGS;
}

export async function updateSleepEventNotificationSettings(
  userId: string,
  babyId: string,
  updates: Partial<SleepEventNotificationSettings & { feeding_reminder_enabled: boolean; feeding_reminder_minutes: number }>,
): Promise<void> {
  const { error } = await supabase.from("notification_settings").upsert(
    {
      user_id: userId,
      baby_id: babyId,
      ...updates,
      updated_at: new Date().toISOString(),
    },
    {
      onConflict: "user_id,baby_id",
    },
  );

  if (error) {
    throw new Error(
      t("notifications.errorCouldNotUpdateDetailed", { error: error.message }),
    );
  }
}