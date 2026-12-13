import { createHash } from "node:crypto";

type Env = Record<string, string | undefined>;
export function isolated(mode: string, env: Env) {
  return mode === "isolated" || env.SLEEPY_TEST_REF !== undefined || env.SLEEPY_TARGET === "test" ||
    env.VERCEL_ENV === "preview" || env.VITE_VERCEL_ENV === "preview" ||
    env.VERCEL_GIT_COMMIT_REF === "feat/restore-premium-analysis" ||
    (mode === "native" && env.GITHUB_ACTIONS === "true" && env.GITHUB_REF !== "refs/heads/main");
}

export async function testBackend(env: Env, request = fetch) {
  const ref = env.SLEEPY_TEST_REF ?? "";
  const key = env.SLEEPY_TEST_PUBLISHABLE_KEY ?? "";
  // Fingerprint of the linked live project. Never accept arbitrary URLs.
  if (!/^[a-z]{20}$/.test(ref) ||
    createHash("sha256").update(ref).digest("hex") === "168074141fcde6e54fc3d2cb5c361870fbdb72a914ba21d8800b4545c1dd6e0c" ||
    !/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key) || env.VERCEL_ENV === "production") {
    throw new Error("Expected an isolated Sleepy project ref and publishable key.");
  }
  const url = "https://" + ref + ".supabase.co";
  try {
    const result = await request(url + "/rest/v1/rpc/sleepy_test_marker", {
      method: "POST", headers: { apikey: key, "Content-Type": "application/json" },
      body: "{}", redirect: "error", signal: AbortSignal.timeout(10000),
    });
    if (result.ok && await result.json() === "sleepy-isolated-v2") return { url, key };
  } catch { /* Do not log request details. */ }
  throw new Error("Isolated fixture verification failed. No fallback allowed.");
}

export function testConfig({ url, key }: {url: string; key: string}) {
  return {
    envDir: false as const,
    envPrefix: "SLEEPY_UNUSED_PUBLIC_",
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(url),
      "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(key),
    },
  };
}
