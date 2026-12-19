// This compatibility epoch is independent of the npm and iOS versions.
export const WEB_COMPATIBILITY = 1;
export type Policy = { min_ios: number; min_web: number; app_id: string | null };
export function readPolicy(value: unknown): Policy | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Policy;
  if (![row.min_ios, row.min_web].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647)) return null;
  if (row.app_id !== null && (typeof row.app_id !== "string" || !/^[1-9][0-9]{7,11}$/.test(row.app_id))) return null;
  return row.min_ios && !row.app_id ? null : row;
}
export function requiresUpdate(policy: Policy, client: string) {
  if (!policy.min_ios && !policy.min_web) return false;
  const match = /^sleepy-(ios|web)\/([1-9][0-9]{0,9})$/.exec(client);
  return !match || Number(match[2]) < (match[1] === "ios" ? policy.min_ios : policy.min_web);
}

let client = "sleepy-unknown";
export function setClient(platform: "ios" | "web", build: string) {
  client = /^[1-9][0-9]{0,9}$/.test(build) ? "sleepy-" + platform + "/" + build : "sleepy-unknown";
  return client;
}

// Reuse the CORS-allowed client info header. Never touch Auth or Storage.
export const compatibilityFetch: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!/^\/(rest|functions)\/v1\//.test(url.pathname)) return fetch(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set("x-client-info", client);
  return fetch(input, { ...init, headers });
};
