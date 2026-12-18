type RequestInput = { code: unknown; nonce: unknown; subject: string; clientId: string; secret: string };
type Dependencies = {
  fetch: typeof fetch;
  verify: (token: string) => Promise<{ sub?: string; nonce?: unknown }>;
};

export async function revokeAppleAuthorization(input: RequestInput, deps: Dependencies) {
  if (typeof input.code !== "string" || !input.code || input.code.length > 2048 ||
      typeof input.nonce !== "string" || !/^[a-f0-9]{64}$/.test(input.nonce)) {
    throw new Error("Invalid Apple authorization");
  }

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.nonce));
  const expectedNonce = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const post = (path: string, params: Record<string, string>) =>
    deps.fetch("https://appleid.apple.com/auth/" + path, {
      method: "POST",
      body: new URLSearchParams({ client_id: input.clientId, client_secret: input.secret, ...params }),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });

  const exchange = await post("token", { grant_type: "authorization_code", code: input.code });
  if (!exchange.ok) throw new Error("Apple exchange failed");
  const { id_token, refresh_token } = await exchange.json();
  if (typeof id_token !== "string" || typeof refresh_token !== "string" || !refresh_token) {
    throw new Error("Apple tokens missing");
  }
  const claims = await deps.verify(id_token);
  if (claims.sub !== input.subject || claims.nonce !== expectedNonce) {
    throw new Error("Apple account mismatch");
  }
  const result = await post("revoke", { token: refresh_token, token_type_hint: "refresh_token" });
  if (!result.ok) throw new Error("Apple revocation failed");
}
