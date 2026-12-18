import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from "npm:jose@6.1.3";
import { revokeAppleAuthorization } from "../_shared/appleErasure.ts";

const appleKeys = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { headers });
    const reply = (status: number, result: object) => Response.json(result, { status, headers });
    if (req.method !== "POST") return reply(405, { error: "method" });
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return reply(401, { error: "session" });
    try {
      const url = Deno.env.get("SUPABASE_URL")!;
      const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: { user }, error } = await caller.auth.getUser(authorization.slice(7));
      if (error || !user) return reply(401, { error: "session" });
      const body = await req.text();
      if (body.length > 4096) return reply(400, { error: "request" });
      const { code, nonce, expectedUser } = JSON.parse(body);
      if (expectedUser !== user.id) return reply(403, { error: "identity" });
      const identity = user.identities?.find(item => item.provider === "apple");
      const subject = identity?.identity_data?.sub;
      if (typeof subject !== "string" || !subject) return reply(403, { error: "identity" });

      const clientId = Deno.env.get("APPLE_DELETE_CLIENT_ID");
      const team = Deno.env.get("APPLE_DELETE_TEAM_ID");
      const keyId = Deno.env.get("APPLE_DELETE_KEY_ID");
      const pem = Deno.env.get("APPLE_DELETE_PRIVATE_KEY");
      if (!clientId || !team || !keyId || !pem) return reply(503, { error: "configuration" });
      const key = await importPKCS8(pem.replace(/\\n/g, "\n"), "ES256");
      const secret = await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: keyId })
        .setIssuer(team).setSubject(clientId).setAudience("https://appleid.apple.com")
        .setIssuedAt().setExpirationTime("5m").sign(key);

      await revokeAppleAuthorization({ code, nonce, subject, clientId, secret }, {
        fetch,
        async verify(token) {
          const { payload } = await jwtVerify(token, appleKeys, {
            issuer: "https://appleid.apple.com", audience: clientId,
            algorithms: ["RS256"], maxTokenAge: "5m",
          });
          return payload;
        },
      });
      const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error: recordError } = await admin.rpc("record_apple_erasure", { p_subject: user.id });
      if (recordError || typeof data !== "string") return reply(503, { error: "retry" });
      return reply(200, { ticket: data });
    } catch {
      // Provider errors can contain authorization codes or tokens.
      return reply(400, { error: "reauthenticate" });
    }
  },
};
