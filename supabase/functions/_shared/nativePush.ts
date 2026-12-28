import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import webpush from "npm:web-push@3.6.7";
import { allowedPushEndpoint } from "./reminderAuth.ts";
import { eventNotification, privateNotification } from "./privateNotification.ts";
import { sendApns } from "./apns.ts";

type Device = { installation_id: string; device_token: string; revision: number };
type Browser = { id: string; endpoint: string; p256dh: string; auth: string; paired?: string };
export type Routes = { event_previews?: boolean; recipient: string; locale: string; devices: Device[]; browsers: Browser[] };
type Notice = ReturnType<typeof privateNotification> & { eventId?: string };

// Suppress paired web destinations on acceptance OR uncertain APNs outcome.
// Only a definite rejection permits a fallback for the same installation.
export async function deliver(db: SupabaseClient, route: Routes, notice: Notice) {
  const result = { attempted: 0, sent: 0, uncertain: false, failed: 0, pushStatuses: [] as number[] };
  const covered = new Set<string>();
  if (Deno.env.get("APNS_PRIVATE_KEY")) for (const device of route.devices) {
    covered.add(device.installation_id);
    result.attempted++;
    try {
      const status = await sendApns(device.device_token, notice);
      if (status === 200) { result.sent++; continue; }
      result.failed++;
      covered.delete(device.installation_id);
      if (status === 410) {
        const { error } = await db.from("native_push_tokens").update({ enabled: false, device_token: null })
          .eq("user_id", route.recipient).eq("installation_id", device.installation_id).eq("revision", device.revision);
        if (error) console.warn("Expired native registration cleanup failed");
      }
    } catch { result.uncertain = true; result.failed++; }
  }
  const endpoints = new Set<string>();
  for (const sub of route.browsers) {
    if ((sub.paired && covered.has(sub.paired)) || endpoints.has(sub.endpoint) || !allowedPushEndpoint(sub.endpoint)) continue;
    endpoints.add(sub.endpoint);
    if (sub.paired) covered.add(sub.paired);
    result.attempted++;
    try {
      const response = await webpush.sendNotification({
        endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth },
      }, JSON.stringify({ ...notice, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png" }), { timeout: 15000 });
      result.sent++;
      result.pushStatuses.push(response.statusCode);
    } catch (error) {
      result.failed++;
      const status = (error as {statusCode?: number} | null)?.statusCode;
      if (status) result.pushStatuses.push(status);
      else result.uncertain = true;
      if (status === 404 || status === 410) {
        if (sub.paired) covered.delete(sub.paired);
        const { error: cleanup } = await db.from("push_subscriptions").delete()
          .eq("user_id", route.recipient).eq("id", sub.id).eq("p256dh", sub.p256dh);
        if (cleanup) console.warn("Expired web registration cleanup failed");
      }
    }
  }
  return result;
}

export async function dispatch(db: SupabaseClient, users: string[], event: string, kind: "feeding" | "sleep" | "family") {
  const { data, error } = await db.rpc("claim_notification_previews", { p_users: users, p_event: event });
  if (error) throw new Error("Notification reservation unavailable");
  const summary = { subscriptions: 0, attempted: 0, delivered: 0, failed: 0, pushStatuses: [] as number[] };
  for (const route of (data ?? []) as Routes[]) {
    const result = await deliver(db, route, eventNotification(kind, route.locale, route.event_previews, event));
    if (kind === "feeding" && result.attempted && !result.sent && !result.uncertain) {
      const retry = await db.rpc("retry_rejected_reminder", { p_user: route.recipient, p_event: event });
      if (retry.error) console.warn("Could not record rejected reminder");
    }
    summary.subscriptions += route.browsers.length;
    summary.attempted += result.attempted;
    summary.delivered += result.sent;
    summary.failed += result.failed;
    summary.pushStatuses.push(...result.pushStatuses);
  }
  return summary;
}
