// PROPOSED - NOT DEPLOYED. Lives outside supabase/functions so it cannot be
// deployed by accident. To adopt (after approval): apply
// supabase/proposed/20261223093000_due_feeding_reminders.sql, then replace
// supabase/functions/check-feeding-reminders/index.ts with this file and change
// the "../../../functions/_shared/" imports back to "../_shared/".
//
// Differences from the current function:
//   * One set-based call (public.claim_feeding_reminders) returns only the
//     reminders that are due and atomically claims each (setting, feed) with a
//     token, instead of loading every enabled setting and making two
//     sequential requests per setting.
//   * Overlapping or retried runs cannot send the same reminder twice: a
//     claimed reminder is not returned to another run until its lease
//     (15 min) expires. complete_feeding_reminder records the delivery, or
//     releases the claim when nothing was delivered so the next run retries.
//   * Push subscriptions for all due users are read in one query.
//   * If the SQL function is not installed yet (PGRST202) it falls back to the
//     previous per-setting rule, so the deploy order does not matter.
// Unchanged: authorization, payload privacy, endpoint allow-list, removal of
// expired subscriptions, native push, and marking a feed as notified only
// after at least one delivery. No reminder is disabled for inactive users.
import { privateNotification } from "../../../functions/_shared/privateNotification.ts";
import { reminderAuthorized, allowedPushEndpoint } from "../../../functions/_shared/reminderAuth.ts";
import webpush from "npm:web-push@3.6.7";
import { sendNativeNotifications } from "../../../functions/_shared/nativePush.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";

type Due = { setting_id: string; user_id: string; baby_id: string; feed_id: string; token?: string };

async function dueReminders(supabase: SupabaseClient): Promise<Due[]> {
  const { data, error } = await supabase.rpc("claim_feeding_reminders", { p_limit: 1000 });
  if (!error) return (data ?? []) as Due[];
  if (error.code !== "PGRST202") throw error;
  // Fallback: the previous rule, evaluated per setting (functions not installed
  // yet). It has the previous function's overlap behaviour.
  const { data: settings, error: settingsError } = await supabase.from("notification_settings")
    .select("id, baby_id, user_id, feeding_reminder_minutes, last_feeding_notification_for")
    .eq("feeding_reminder_enabled", true).not("baby_id", "is", null).not("user_id", "is", null);
  if (settingsError) throw settingsError;
  const due: Due[] = [];
  for (const setting of settings ?? []) {
    const { data: member, error: membershipError } = await supabase.rpc("feeding_reminder_member", { p_user: setting.user_id, p_baby: setting.baby_id });
    if (membershipError) throw membershipError;
    if (member !== true) continue;
    const { data: feeds, error: feedError } = await supabase.from("feed").select("id, starttime, endtime")
      .eq("baby_id", setting.baby_id).is("deleted_at", null).order("starttime", { ascending: false }).limit(1);
    if (feedError || !feeds?.[0]) continue;
    const latest = feeds[0];
    if (setting.last_feeding_notification_for === latest.id) continue;
    const time = new Date(latest.endtime ?? latest.starttime).getTime();
    if (!Number.isFinite(time) || (Date.now() - time) / 60000 < setting.feeding_reminder_minutes) continue;
    due.push({ setting_id: setting.id, user_id: setting.user_id, baby_id: setting.baby_id, feed_id: latest.id });
  }
  return due;
}

export default {
  async fetch(req: Request): Promise<Response> {
    if (!await reminderAuthorized(req, Deno.env.get("FEEDING_REMINDER_KEY"))) {
      return new Response(null, { status: 401 });
    }
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
      const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
      const vapidSubject = Deno.env.get("VAPID_SUBJECT") ?? "mailto:sleepy@example.com";
      if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) throw new Error("Missing server configuration");
      webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
      const supabase = createClient(supabaseUrl, serviceRoleKey);

      const due = await dueReminders(supabase);
      const users = [...new Set(due.map(row => row.user_id))];
      const subscriptionsByUser = new Map<string, { id: string; endpoint: string; p256dh: string; auth: string }[]>();
      if (users.length) {
        const { data: subscriptions, error } = await supabase.from("push_subscriptions")
          .select("id, endpoint, p256dh, auth, user_id").in("user_id", users);
        if (error) console.error("Could not load subscriptions");
        for (const row of subscriptions ?? []) {
          const list = subscriptionsByUser.get(row.user_id) ?? [];
          list.push(row);
          subscriptionsByUser.set(row.user_id, list);
        }
      }

      const notice = privateNotification("feeding");
      const payload = JSON.stringify({ ...notice, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png" });
      let notificationsSent = 0;
      for (const reminder of due) {
        let sentForSetting = 0;
        for (const subscription of subscriptionsByUser.get(reminder.user_id) ?? []) {
          try {
            if (!allowedPushEndpoint(subscription.endpoint)) continue;
            await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, payload);
            sentForSetting++;
          } catch (error: unknown) {
            const statusCode = error && typeof error === "object" && "statusCode" in error ? (error as { statusCode?: number }).statusCode : undefined;
            console.error("Push failed");
            if (statusCode === 404 || statusCode === 410) {
              const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", subscription.id);
              if (deleteError) console.error("Could not remove expired push subscription");
            }
          }
        }
        const native = await sendNativeNotifications(supabase, [reminder.user_id], notice);
        sentForSetting += native.sent;
        notificationsSent += sentForSetting;
        if (reminder.token) {
          const { error: completeError } = await supabase.rpc("complete_feeding_reminder", {
            p_setting: reminder.setting_id, p_feed: reminder.feed_id, p_token: reminder.token, p_delivered: sentForSetting > 0,
          });
          if (completeError) console.error("Could not record reminder outcome");
        } else if (sentForSetting > 0) {
          // Only the feed that was due is marked; a newer feed is evaluated next run.
          const { error: updateError } = await supabase.from("notification_settings")
            .update({ last_feeding_notification_for: reminder.feed_id, updated_at: new Date().toISOString() })
            .eq("id", reminder.setting_id);
          if (updateError) console.error("Could not update notification state");
        }
      }
      console.log("Feeding reminder check complete:", { due: due.length, notificationsSent });
      return new Response(JSON.stringify({ success: true, settingsChecked: due.length, notificationsSent }), { headers: { "Content-Type": "application/json" } });
    } catch {
      console.error("Feeding reminder check failed");
      return new Response(JSON.stringify({ success: false, error: "Reminder processing failed" }), { status: 500, headers: { "Content-Type": "application/json" } });
    }
  },
};
