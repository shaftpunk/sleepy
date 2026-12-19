import { privateNotification } from "../_shared/privateNotification.ts";
import { allowedPushEndpoint } from "../_shared/reminderAuth.ts";
import webpush from "npm:web-push@3.6.7";
import { sendNativeNotifications } from "../_shared/nativePush.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import {
  validateFamilyMessageRequest,
} from "./validation.ts";

type DeliverySummary = {
  sent?: number;
  recipients: number;
  subscriptions: number;
  attempted: number;
  delivered: number;
  failed: number;
  pushStatuses: number[];
  reason?: string;
};

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") {
      return json({ ok: true });
    }

    if (req.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }

    try {
      const authorization = req.headers.get("Authorization");

      if (!authorization) {
        return json({ error: "Unauthorized" }, 401);
      }

      const payload = validateFamilyMessageRequest(
        await req.json(),
      );

      if (!payload) {
        return json({ error: "Invalid message" }, 400);
      }

      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
      const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
      const vapidSubject = Deno.env.get("VAPID_SUBJECT") ??
        "mailto:sleepy@example.com";

      if (
        !supabaseUrl ||
        !anonKey ||
        !serviceRoleKey ||
        !vapidPublicKey ||
        !vapidPrivateKey
      ) {
        throw new Error("Missing server configuration.");
      }

      // Authenticate using the caller's JWT before using the service role for
      // recipient resolution and push delivery.
      const callerClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authorization } },
      });
      const {
        data: { user: sender },
        error: authError,
      } = await callerClient.auth.getUser();

      if (authError || !sender) {
        return json({ error: "Unauthorized" }, 401);
      }

      const supabase = createClient(supabaseUrl, serviceRoleKey);
      const { babyId } = payload;

      const { data: householdRows, error: householdError } = await supabase
        .from("baby_households")
        .select("household_id")
        .eq("baby_id", babyId);

      if (householdError) throw householdError;

      const { data: eligible, error: scopeError } = await supabase.rpc("supported_plus_scopes", {
        p_client: req.headers.get("x-client-info") ?? "",
        p_user: sender.id, p_baby: babyId,
      });
      if (scopeError || !Array.isArray(eligible)) return json({ error: "Unavailable" }, 503);
      const householdIds = (householdRows ?? []).map(
        (row) => row.household_id as string,
      ).filter(id => eligible.includes(id));

      if (householdIds.length === 0) {
        return json({ error: "Not found" }, 404);
      }

      const { data: memberRows, error: memberError } = await supabase
        .from("household_members")
        .select("user_id")
        .in("household_id", householdIds);

      if (memberError) throw memberError;

      const memberIds = new Set(
        (memberRows ?? []).map((row) => row.user_id as string),
      );

      if (!memberIds.has(sender.id)) {
        return json({ error: "Forbidden" }, 403);
      }

      const recipientIds = [...memberIds].filter(
        (userId) => userId !== sender.id,
      );

      if (recipientIds.length === 0) {
        return json({
          sent: 0,
          recipients: 0,
          subscriptions: 0,
          attempted: 0,
          delivered: 0,
          failed: 0,
          pushStatuses: [],
          reason: "no_other_household_members",
        } satisfies DeliverySummary);
      }

      const { data: subscriptions, error: subscriptionError } = await supabase
        .from("push_subscriptions")
        .select("id, endpoint, p256dh, auth")
        .in("user_id", recipientIds);

      if (subscriptionError) throw subscriptionError;

      const summary: DeliverySummary = {
        recipients: recipientIds.length,
        subscriptions: subscriptions?.length ?? 0,
        attempted: 0,
        delivered: 0,
        failed: 0,
        pushStatuses: [],
      };

      webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

      const pushPayload = JSON.stringify({
        ...privateNotification("family"),
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
      });

      for (const subscription of subscriptions ?? []) {
        if (!allowedPushEndpoint(subscription.endpoint)) continue;
        summary.attempted++;

        try {
          const response = await webpush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: {
                p256dh: subscription.p256dh,
                auth: subscription.auth,
              },
            },
            pushPayload,
          );
          const statusCode = response.statusCode;

          summary.delivered++;
          summary.pushStatuses.push(statusCode);

          console.log("family-message push accepted:", {
            statusCode,
          });
        } catch (error) {
          const statusCode =
            error && typeof error === "object" && "statusCode" in error
              ? (error as { statusCode?: number }).statusCode
              : undefined;

          summary.failed++;

          if (typeof statusCode === "number") {
            summary.pushStatuses.push(statusCode);
          }

          console.error("family-message push failed:", {
            statusCode,
          });

          if (statusCode === 404 || statusCode === 410) {
            const { error: deleteError } = await supabase
              .from("push_subscriptions")
              .delete()
              .eq("id", subscription.id);

            if (deleteError) {
              console.error("family-message: could not remove expired subscription");
            }
          }
        }
      }

      const native = await sendNativeNotifications(supabase, recipientIds, privateNotification("family"));
      summary.attempted += native.attempted;
      summary.delivered += native.sent;
      summary.failed += native.failed;

      console.log("family-message complete:", {
        ...summary,
      });

      return json({
        // Keep the existing client contract while exposing the complete
        // delivery summary to diagnose zero-delivery outcomes.
        sent: summary.delivered,
        ...summary,
        reason: summary.delivered === 0
          ? "no_push_delivery_accepted"
          : undefined,
      });
    } catch {
      console.error("family-message failed");

      return json(
        {
          error: "Family message delivery failed",
        },
        500,
      );
    }
  },
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
      "Content-Type": "application/json",
    },
  });
}
