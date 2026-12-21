// Temporary self-test, closed by default. Never accept message text, arbitrary
// URLs, household IDs, user IDs, tokens or subscription material as a destination.
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import webpush from "npm:web-push@3.6.7";
import { privateNotification } from "../_shared/privateNotification.ts";
import { deliver, type Routes } from "../_shared/nativePush.ts";

const headers = { "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store" };
const kinds = { feeding: "feeding", family: "family", "sleep-start": "sleep", "sleep-end": "sleep", test: "test" } as const;
const fail = (status: number) => new Response(null, { status, headers });

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return fail(204);
    if (req.method !== "POST") return fail(405);
    try {
      const until = Date.parse(Deno.env.get("NOTIFICATION_LAB_UNTIL") ?? "");
      if (!(until > Date.now())) return fail(403);
      const url = Deno.env.get("SUPABASE_URL")!;
      const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      });
      const { data: { user }, error } = await caller.auth.getUser();
      if (error || !user || user.app_metadata?.notification_tester !== true) return fail(403);
      const scope = Deno.env.get("NOTIFICATION_LAB_USERS");
      const selfOnly = scope === "self-only" &&
        user.app_metadata.notification_test_until === Deno.env.get("NOTIFICATION_LAB_UNTIL");
      if (!selfOnly && !scope?.split(",").map(s => s.trim()).includes(user.id)) return fail(403);

      // Build 59 local probes carry no installation ID. Pin the verified login
      // session as well as the destination. A second login must be re-approved.
      const jwt = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
      if (!jwt) return fail(403);
      const verified = await caller.auth.getClaims(jwt);
      const claims = verified.data?.claims;
      if (verified.error || !claims?.session_id || claims.sub !== user.id) return fail(403);
      const native = claims.session_id === Deno.env.get("NOTIFICATION_LAB_IOS_SESSION");
      const web = claims.session_id === Deno.env.get("NOTIFICATION_LAB_WEB_SESSION");
      if (!selfOnly && native === web) return fail(403);
      const input = await req.json();
      if (input.check === true) return Response.json({ authorized: true }, { headers });
      const { channel, type, eventId, installationId, endpointHash } = input;
      if (!["apns","web","local","preview"].includes(channel) ||
          typeof eventId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(eventId) ||
          typeof type !== "string" || !(Object.hasOwn(kinds,type) || (type === "onset" && channel === "local") ||
            (["activity","island","wake-error"].includes(type) && channel === "preview"))) return fail(400);
      if (!selfOnly && channel === "web") {
        if (!web || !endpointHash || endpointHash !== Deno.env.get("NOTIFICATION_LAB_WEB_HASH")) return fail(403);
      } else if (!selfOnly && !native) return fail(403);
      if (!selfOnly && channel === "apns" && (!installationId ||
          installationId !== Deno.env.get("NOTIFICATION_LAB_INSTALLATION"))) return fail(409);
      const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const quota = await db.rpc("reserve_notification_test", {p_user:user.id,p_event:eventId});
      if (quota.error || quota.data !== true) return fail(429);
      const pref = await db.from("notification_languages").select("language").eq("user_id",user.id).maybeSingle();
      if (pref.error || !pref.data) return fail(409);
      const language = pref.data.language;
      const notice = { ...privateNotification(kinds[type as keyof typeof kinds] ?? "test", language), eventId };
      // Fixed one-shot delay lets the tester lock the phone. Resolve ownership
      // after the delay, so revoked installations cannot receive a queued alert.
      if (input.delay === true && (channel === "apns" || channel === "web")) {
        await new Promise(resolve => setTimeout(resolve,12000));
        if (Date.now() >= until) return fail(403);
      }
      // A visible short ID maps to the full UUID retained in the private test receipt.
      notice.title = "Sleepy · " + channel.toUpperCase() + " · " + eventId.slice(0,8);
      const route: Routes = { recipient:user.id,locale:language,devices:[],browsers:[] };
      if (channel === "apns") {
        if (typeof installationId !== "string") return fail(400);
        const row = await db.from("native_push_tokens").select("installation_id,device_token,revision")
          .eq("user_id",user.id).eq("installation_id",installationId).eq("enabled",true)
          .eq("topic","no.strandeconsulting.sleepy").eq("environment","production").maybeSingle();
        if (!row.data || row.error) return fail(409);
        route.devices.push(row.data);
      } else if (channel === "web") {
        const rows = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id",user.id);
        if (rows.error) return fail(409);
        for (const row of rows.data) {
          const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(row.endpoint));
          const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
          if (hash === endpointHash) route.browsers.push(row);
        }
        if (route.browsers.length !== 1) return fail(409);
        webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:sleepy@example.com",
          Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!);
      }
      const result = channel === "local" || channel === "preview" ? "authorized" :
        (await deliver(db,route,notice)).sent === 1 ? "provider accepted" : "not confirmed";
      return Response.json({eventId,channel,type,language,title:notice.title,body:notice.body,
        timestamp:new Date().toISOString(),result},{headers});
    } catch { return fail(503); }
  },
};
