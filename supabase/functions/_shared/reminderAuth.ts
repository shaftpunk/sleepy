// Only the scheduled job receives this credential. Never accept a user JWT.
export async function reminderAuthorized(req: Request, key?: string) {
  if (req.method !== "POST" || !key || !/^[a-f0-9]{64}$/.test(key)) return false;
  const supplied = req.headers.get("x-sleepy-reminder-key");
  if (!supplied || !/^[a-f0-9]{64}$/.test(supplied)) return false;
  const digest = async (s: string) => new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
  );
  const [expected, actual] = await Promise.all([digest(key), digest(supplied)]);
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected[i] ^ actual[i];
  return mismatch === 0;
}

export function allowedPushEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.port && !url.username && !url.password &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(url.hostname);
  } catch { return false; }
}
