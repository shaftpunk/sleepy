import { supabase } from "../lib/supabase";
import { useAppStore, type BabyId } from "../stores/appStore";
import { translate, type TranslationKey } from "../i18n";
import { isNativeIOS, enableNativePush, disableNativePush, nativePushState } from "./nativePushService";

function t(key: TranslationKey, params?: Record<string, string | number>): string {
  return translate(useAppStore.getState().language, key, params);
}

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY;

/**
 * Converts the URL-safe Base64 VAPID public key
 * into an ArrayBuffer accepted by PushManager.
 */
function urlBase64ToArrayBuffer(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);

  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);

  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }

  return outputArray.buffer;
}

/**
 * Check whether the current browser/device supports Web Push.
 */
export function pushSupported(): boolean {
  if (isNativeIOS()) return true;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/**
 * Returns the browser's current notification permission.
 */
export function getNotificationPermission(): NotificationPermission {
  if (!("Notification" in window)) {
    return "denied";
  }

  return Notification.permission;
}

/**
 * Enable push notifications and store the subscription in Supabase.
 */
export async function enablePushNotifications(
  bbyid: BabyId,
): Promise<PushSubscription | void> {
  if (isNativeIOS()) return enableNativePush();
  if (!pushSupported()) {
    throw new Error(
      t("notifications.errorPushNotSupported"),
    );
  }

  if (!VAPID_PUBLIC_KEY) {
    throw new Error(
      t("notifications.errorVapidKeyMissing"),
    );
  }

  /*
   * Important for iPhone:
   * Notification.requestPermission() must ultimately be triggered
   * by a user action, such as pressing the Enable notifications button.
   */
  const permission = await Notification.requestPermission();

  if (permission !== "granted") {
    throw new Error(
      t("notifications.errorPermissionDenied"),
    );
  }

  /*
   * Wait until the PWA service worker is active.
   */
  const registration = await navigator.serviceWorker.ready;

  /*
   * Check if this device already has a subscription.
   */
  let subscription =
    await registration.pushManager.getSubscription();

  /*
   * If not, create one using our VAPID public key.
   */
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey:
        urlBase64ToArrayBuffer(VAPID_PUBLIC_KEY),
    });
  }

  const subscriptionJson = subscription.toJSON();

  if (
    !subscriptionJson.endpoint ||
    !subscriptionJson.keys?.p256dh ||
    !subscriptionJson.keys?.auth
  ) {
    throw new Error(
      t("notifications.errorInvalidPushSubscription"),
    );
  }

  /*
   * user_id attributes this device's subscription to the signed-in user -
   * required for both the existing feeding reminders and the new sleep
   * start/wake-up notifications to find the right recipient's devices, and
   * for this row to remain reachable under this table's per-user RLS
   * policies (see the 20260921120000_sleep_event_notifications migration).
   */
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error("Authentication required");
  /*
   * Save/update the subscription in Supabase.
   *
   * endpoint is unique in push_subscriptions, so the same
   * device won't create duplicate rows.
   */
  const { error } = await supabase
    .from("push_subscriptions")
    .upsert(
      {
        bbyid,
        user_id: user.id,
        endpoint: subscriptionJson.endpoint,
        p256dh: subscriptionJson.keys.p256dh,
        auth: subscriptionJson.keys.auth,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: "endpoint",
      },
    );

  if (error) {
    throw new Error(
      t("notifications.errorCouldNotSaveSubscription", { error: error.message }),
    );
  }

  return subscription;
}

/**
 * Disable notifications for this device.
 *
 * Removes the subscription from Supabase first,
 * then unsubscribes the browser.
 */
export async function disablePushNotifications(): Promise<void> {
  if (isNativeIOS()) return disableNativePush();
  if (!pushSupported()) {
    return;
  }

  const registration = await navigator.serviceWorker.ready;

  const subscription =
    await registration.pushManager.getSubscription();

  if (!subscription) {
    return;
  }

  const endpoint = subscription.endpoint;

  const { error } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", endpoint);

  if (error) {
    throw new Error(
      t("notifications.errorCouldNotRemoveSubscription", { error: error.message }),
    );
  }

  const success = await subscription.unsubscribe();

  if (!success) {
    console.warn(
      "The browser did not confirm that the push subscription was removed.",
    );
  }
}

/**
 * Check whether this browser already has an active
 * push subscription.
 */
export async function hasPushSubscription(): Promise<boolean> {
  if (isNativeIOS()) return nativePushState() === "enabled";
  if (!pushSupported()) {
    return false;
  }

  if (Notification.permission !== "granted") {
    return false;
  }

  const registration = await navigator.serviceWorker.ready;

  const subscription =
    await registration.pushManager.getSubscription();

  return subscription !== null;
}

/**
 * Make sure this device's existing push subscription is attributed to the
 * signed-in user.
 *
 * Subscriptions registered before per-user attribution existed have
 * user_id = null, and every server-side delivery path looks devices up by
 * user_id (feeding reminders and sleep events both do). Such a device shows
 * as "enabled" in the UI but silently receives nothing. Re-upserting the
 * row it already has costs one write and repairs it without the user having
 * to toggle push off and on.
 *
 * Best-effort: failures are logged, never surfaced, and never block the
 * settings screen from loading.
 */
export async function attributePushSubscription(
  bbyid: BabyId,
): Promise<void> {
  if (isNativeIOS()) return;
  try {
    if (!pushSupported() || Notification.permission !== "granted") {
      return;
    }

    const registration = await navigator.serviceWorker.ready;

    const subscription =
      await registration.pushManager.getSubscription();

    if (!subscription) {
      return;
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return;
    }

    const subscriptionJson = subscription.toJSON();

    if (
      !subscriptionJson.endpoint ||
      !subscriptionJson.keys?.p256dh ||
      !subscriptionJson.keys?.auth
    ) {
      return;
    }

    const { error } = await supabase
      .from("push_subscriptions")
      .upsert(
        {
          bbyid,
          user_id: user.id,
          endpoint: subscriptionJson.endpoint,
          p256dh: subscriptionJson.keys.p256dh,
          auth: subscriptionJson.keys.auth,
          updated_at: new Date().toISOString(),
        },
        {
          onConflict: "endpoint",
        },
      );

    if (error) {
      console.warn(
        "Could not attribute this device's push subscription:",
        error.message,
      );
    }
  } catch (error) {
    console.warn(
      "Could not attribute this device's push subscription:",
      error,
    );
  }
}

/**
 * Ask the Supabase Edge Function to send a test push
 * to subscriptions belonging to the selected baby/profile.
 */
export async function sendTestNotification(
  bbyid: BabyId,
): Promise<void> {
  if (isNativeIOS()) {
    const { data, error } = await supabase.functions.invoke("send-native-push", { body: {} });
    if (error || !data?.sent) throw new Error("Could not send the native test notification. Check APNs server configuration.");
    return;
  }
  const { data, error } = await supabase.functions.invoke(
    "send-push",
    {
      body: {
        bbyid,
        title: t("notifications.testTitle"),
        body: t("notifications.testBody"),
        url: "/",
      },
    },
  );

  if (error) {
    throw new Error(
      t("notifications.errorCouldNotSendTestDetailed", { error: error.message }),
    );
  }

  if (data?.error) {
    throw new Error(
      t("notifications.errorCouldNotSendTestDetailed", { error: data.error }),
    );
  }

  console.log("Push test result:", data);
}
