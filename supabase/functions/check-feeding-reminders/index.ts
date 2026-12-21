import { dispatch } from "../_shared/nativePush.ts";
import { reminderAuthorized } from "../_shared/reminderAuth.ts";
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

export default {
  async fetch(req: Request): Promise<Response> {
    if (!await reminderAuthorized(req, Deno.env.get("FEEDING_REMINDER_KEY"))) {
      return new Response(null, {status: 401});
    }
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const serviceRoleKey =
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

      const vapidPublicKey =
        Deno.env.get("VAPID_PUBLIC_KEY");

      const vapidPrivateKey =
        Deno.env.get("VAPID_PRIVATE_KEY");

      const vapidSubject =
        Deno.env.get("VAPID_SUBJECT") ??
        "mailto:sleepy@example.com";

      if (
        !supabaseUrl ||
        !serviceRoleKey ||
        !vapidPublicKey ||
        !vapidPrivateKey
      ) {
        throw new Error(
          "Missing server configuration",
        );
      }

      webpush.setVapidDetails(
        vapidSubject,
        vapidPublicKey,
        vapidPrivateKey,
      );

      const supabase = createClient(
        supabaseUrl,
        serviceRoleKey,
      );

      /*
       * Get all enabled feeding reminders.
       *
       * Sleepy 3.0:
       * - baby_id identifies the baby
       * - user_id identifies who owns the notification setting
       */
      const {
        data: settings,
        error: settingsError,
      } = await supabase
        .from("notification_settings")
        .select(
          `
          id,
          baby_id,
          user_id,
          feeding_reminder_enabled,
          feeding_reminder_minutes,
          last_feeding_notification_for,
          updated_at
          `,
        )
        .eq("feeding_reminder_enabled", true)
        .not("baby_id", "is", null)
        .not("user_id", "is", null);

      if (settingsError) {
        throw settingsError;
      }

      let notificationsSent = 0;
      let settingsChecked = 0;

      for (const setting of settings ?? []) {
        settingsChecked++;

        /*
         * Safety check.
         */
        if (!setting.baby_id || !setting.user_id) {
          console.warn("Skipping notification setting without baby_id/user_id");

          continue;
        }

        const {data: member, error: membershipError} = await supabase.rpc(
          "feeding_reminder_member", {p_user: setting.user_id, p_baby: setting.baby_id}
        );
        if (membershipError) throw membershipError;
        if (member !== true) continue;

        /*
         * Find latest feed for this baby.
         *
         * Sleepy 3.0:
         * use baby_id instead of legacy bbyid.
         */
        const {
          data: feeds,
          error: feedError,
        } = await supabase
          .from("feed")
          .select(
            "id, starttime, endtime",
          )
          .eq("baby_id", setting.baby_id)
          .is("deleted_at", null)
          .order("starttime", {
            ascending: false,
          })
          .limit(1);

        if (feedError) {
          console.error("Could not load feed for baby");

          continue;
        }

        const latestFeed = feeds?.[0];

        if (!latestFeed) {
          console.log("No feed found for baby");

          continue;
        }

        /*
         * Already notified for this feeding.
         */
        if (
          setting.last_feeding_notification_for ===
          latestFeed.id
        ) {
          continue;
        }

        /*
         * For completed feeds use endtime.
         * If there is no endtime, fall back to starttime.
         */
        const feedTimeValue =
          latestFeed.endtime ??
          latestFeed.starttime;

        if (!feedTimeValue) {
          console.warn("Feed has no usable timestamp");

          continue;
        }

        const feedTime = new Date(
          feedTimeValue,
        );

        if (
          Number.isNaN(
            feedTime.getTime(),
          )
        ) {
          console.warn("Invalid feed timestamp");

          continue;
        }

        const elapsedMinutes =
          (Date.now() - feedTime.getTime()) /
          1000 /
          60;

        /*
         * Feeding is not old enough yet.
         */
        if (
          elapsedMinutes <
          setting.feeding_reminder_minutes
        ) {
          continue;
        }

        const { delivered: sentForSetting } = await dispatch(supabase, [setting.user_id],
          "feeding:" + setting.baby_id + ":" + latestFeed.id, "feeding");
        notificationsSent += sentForSetting;
        if (sentForSetting > 0) {
          const {
            error: updateError,
          } = await supabase
            .from(
              "notification_settings",
            )
            .update({
              last_feeding_notification_for:
                latestFeed.id,

              updated_at:
                new Date().toISOString(),
            })
            .eq(
              "id",
              setting.id,
            );

          if (updateError) {
            console.error("Could not update notification state");
          }
        }
      }

      console.log(
        "Feeding reminder check complete:",
        {
          settingsChecked,
          notificationsSent,
        },
      );

      return new Response(
        JSON.stringify({
          success: true,

          settingsChecked,

          notificationsSent,
        }),
        {
          headers: {
            "Content-Type":
              "application/json",
          },
        },
      );
    } catch {
      console.error("Feeding reminder check failed");

      return new Response(
        JSON.stringify({
          success: false,

          error: "Reminder processing failed",
        }),
        {
          status: 500,

          headers: {
            "Content-Type":
              "application/json",
          },
        },
      );
    }
  },
};
