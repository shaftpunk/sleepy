import { previewLabels } from "../i18n/previewLabels";
import EventPreviews from "./EventPreviews";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { BabyId } from "../stores/appStore";
import SleepyIcon from "./SleepyIcon";

import {
  attributePushSubscription,
  disablePushNotifications,
  enablePushNotifications,
  hasPushSubscription,
} from "../services/pushService";

import {
  getNotificationSettings,
  updateSleepEventNotificationSettings,
} from "../services/notificationSettingsService";

import { useTranslation } from "../i18n";
import { isNativeIOS, nativePushState, subscribeNativePush } from "../services/nativePushService";

interface NotificationSettingsProps {
  userId: string;
  babyId: string;
  bbyid: BabyId;
  children?: ReactNode;
}

export default function NotificationSettings({
  userId, babyId, bbyid,
  children,
}: NotificationSettingsProps) {
  const { t, lang } = useTranslation();
  const nativeState = useSyncExternalStore(subscribeNativePush, nativePushState);

  function formatMinutes(totalMinutes: number): string {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    if (hours === 0) {
      return t("notifications.durationMin", { minutes });
    }

    if (minutes === 0) {
      return t(
        hours === 1
          ? "notifications.durationHourSingular"
          : "notifications.durationHourPlural",
        { hours },
      );
    }

    return t("notifications.durationHoursMinutes", { hours, minutes });
  }

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [webPushEnabled, setPushEnabled] =
    useState(false);
  const pushEnabled = isNativeIOS() ? nativeState === "enabled" : webPushEnabled;

  const [
    feedingReminderEnabled,
    setFeedingReminderEnabled,
  ] = useState(false);

  const [
    feedingReminderMinutes,
    setFeedingReminderMinutes,
  ] = useState(180);

  const [message, setMessage] = useState<
    string | null
  >(null);

  const reminderOptions = useMemo(() => {
    const values: number[] = [];

    for (let minutes = 30; minutes <= 720; minutes += 30) {
      values.push(minutes);
    }

    return values;
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setMessage(null);

        const [
          pushSubscriptionEnabled,
          settings,
        ] = await Promise.all([
          hasPushSubscription(),
          getNotificationSettings(userId, babyId),
        ]);

        if (cancelled) return;

        setPushEnabled(
          pushSubscriptionEnabled,
        );

        /*
         * Repair a device that subscribed before subscriptions carried a
         * user_id - otherwise it looks enabled here but is skipped by every
         * server-side delivery path.
         */
        if (pushSubscriptionEnabled) {
          void attributePushSubscription(bbyid);
        }

        setFeedingReminderEnabled(
          settings.feeding_reminder_enabled,
        );

        setFeedingReminderMinutes(
          settings.feeding_reminder_minutes,
        );
      } catch (error) {
        console.error(error);

        if (!cancelled) {
          setMessage(
            t("notifications.errorCouldNotLoad"),
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
    // `t` is only read inside the catch block to word a fallback error
    // message — it doesn't affect what to fetch, so it's intentionally not
    // a dependency (translations are looked up fresh each call regardless).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bbyid, userId, babyId]);

  async function handleEnablePush() {
    try {
      setSaving(true);
      setMessage(null);

      await enablePushNotifications(bbyid);

      setPushEnabled(true);

      setMessage(
        t("notifications.messageEnabled"),
      );
    } catch (error) {
      console.error(error);

      setMessage(
        t("notifications.errorCouldNotEnable"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDisablePush() {
    try {
      setSaving(true);
      setMessage(null);

      await disablePushNotifications();

      setPushEnabled(false);

      setMessage(
        t("notifications.messageDisabled"),
      );
    } catch (error) {
      console.error(error);

      setMessage(
        t("notifications.errorCouldNotDisable"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleFeedingReminderChange(
    enabled: boolean,
  ) {
    const previousValue =
      feedingReminderEnabled;

    setFeedingReminderEnabled(enabled);

    try {
      setSaving(true);
      setMessage(null);

      await updateSleepEventNotificationSettings(userId, babyId, { feeding_reminder_enabled: enabled });

      setMessage(
        enabled
          ? t("notifications.messageFeedingReminderEnabled")
          : t("notifications.messageFeedingReminderDisabled"),
      );
    } catch (error) {
      console.error(error);

      setFeedingReminderEnabled(
        previousValue,
      );

      setMessage(
        t("notifications.errorCouldNotUpdateFeedingReminder"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleReminderMinutesChange(
    minutes: number,
  ) {
    const previousValue =
      feedingReminderMinutes;

    setFeedingReminderMinutes(minutes);

    try {
      setSaving(true);
      setMessage(null);

      await updateSleepEventNotificationSettings(userId, babyId, { feeding_reminder_minutes: minutes });

      setMessage(
        t("notifications.messageReminderSetTo", { duration: formatMinutes(minutes) }),
      );
    } catch (error) {
      console.error(error);

      setFeedingReminderMinutes(
        previousValue,
      );

      setMessage(
        t("notifications.errorCouldNotUpdateReminderInterval"),
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="notification-settings">
        <h2>{t("notifications.pushNotifications")}</h2>

        <p>{t("notifications.loadingSettings")}</p>
      </section>
    );
  }

  return (
    <section className="notification-settings">
      {(isNativeIOS() ? nativeState === "denied" : typeof Notification !== "undefined" && Notification.permission === "denied") &&
        <p role="status"><SleepyIcon name="warning" className="notification-feature-icon" />{t(isNativeIOS() ? "notifications.native_denied" : "settings.webNotificationDenied")}</p>}
      <div className="notification-settings__card">
        <div className="notification-setting-row">
          <div>
            <strong><SleepyIcon name="notification" className="notification-feature-icon" />{t("notifications.pushNotifications")}</strong>
            <div className={pushEnabled ? "notification-status notification-status--enabled" : "notification-status"}>
              <span className="notification-status__dot" aria-hidden="true" />
              {t(pushEnabled ? "notifications.enabled" : "notifications.disabled")}
            </div>
          </div>

          {pushEnabled ? (
            <button
              type="button"
              disabled={saving}
              onClick={handleDisablePush}
            >
              {t("notifications.disableButton")}
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleEnablePush}
            >
              {t("notifications.enableButton")}
            </button>
          )}
        </div>
      </div>

      {Object.hasOwn(previewLabels, lang) && <EventPreviews key={userId} userId={userId} />}
      {children}

      <div className="notification-settings__section-title">
        {t("common.feeding")}
      </div>

      <div className="notification-settings__card">
        <div className="notification-setting-row">
          <div>
            <strong><SleepyIcon name="feed" className="notification-feature-icon" />{t("notifications.feedingReminderTitle")}</strong>

            <p>
              {t("notifications.feedingReminderDescription")}
            </p>
          </div>

          <label className="notification-toggle">
            <input
              type="checkbox"
              aria-label={t("notifications.feedingReminderTitle")}
              checked={
                feedingReminderEnabled
              }
              disabled={saving}
              onChange={(event) =>
                void handleFeedingReminderChange(
                  event.target.checked,
                )
              }
            />

            <span className="notification-toggle__slider" />
          </label>
        </div>

        {feedingReminderEnabled && (
          <div className="notification-reminder-time">
            <label htmlFor="feeding-reminder-time">
              {t("notifications.remindMeAfter")}
            </label>

            <select
              id="feeding-reminder-time"
              value={
                feedingReminderMinutes
              }
              disabled={saving}
              onChange={(event) =>
                void handleReminderMinutesChange(
                  Number(
                    event.target.value,
                  ),
                )
              }
            >
              {reminderOptions.map(
                (minutes) => (
                  <option
                    key={minutes}
                    value={minutes}
                  >
                    {formatMinutes(
                      minutes,
                    )}
                  </option>
                ),
              )}
            </select>

            <p>
              {t("notifications.oneReminderNote")}
            </p>
          </div>
        )}
      </div>

      {!pushEnabled &&
        feedingReminderEnabled && (
          <div className="notification-settings__warning">
            <SleepyIcon name="warning" className="notification-feature-icon" />
            {t("notifications.warningPushDisabled")}
          </div>
        )}

      {message && (
        <p className="notification-settings__message" role="status">
          <SleepyIcon name="notification" className="notification-feature-icon" />
          {message}
        </p>
      )}
    </section>
  );
}
