import { createHash } from "node:crypto";

type Env = Record<string, string | undefined>;
export function isolated(mode: string, env: Env) {
  const internalRelease = env.GITHUB_REF === "refs/heads/rc/build-58" &&
    env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
    env.GITHUB_WORKFLOW_REF === "shaftpunk/sleepy/.github/workflows/ios-release.yml@refs/heads/rc/build-58";
  return mode === "isolated" || env.SLEEPY_TEST_REF !== undefined || env.SLEEPY_TARGET === "test" ||
    env.VERCEL_ENV === "preview" || env.VITE_VERCEL_ENV === "preview" ||
    env.VERCEL_GIT_COMMIT_REF === "feat/restore-premium-analysis" ||
    // Hash-named RCs sign only. The named internal RC requires the exact release workflow.
    (mode === "native" && env.GITHUB_ACTIONS === "true" && env.GITHUB_REF !== "refs/heads/main" && !internalRelease &&
      !/^refs\/heads\/rc\/[0-9a-f]{7,40}$/.test(env.GITHUB_REF ?? ""));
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

export function verifyNativeTarget(test: boolean, config: {appId:string;appName:string;webDir:string;server?:unknown}, env:Env) {
  const expected = 'no.strandeconsulting.sleepy' + (test ? '.test' : '')
  if (config.appId !== expected || config.server || config.appName !== (test?'Sleepy TEST':'Sleepy') ||
      config.webDir !== (test?'dist-ios-test':'dist-ios')) throw Error('Native app and backend identities must match')
  if (test) {
    if (env.SLEEPY_TEST_REF !== 'eegkbjvnxhiovislzcbo') throw Error('Unexpected native test project')
    return
  }
  const ref = /^https:\/\/([a-z]{20})\.supabase\.co\/?$/.exec(env.VITE_SUPABASE_URL ?? '')?.[1]
  if (!ref || createHash('sha256').update(ref).digest('hex') !== '168074141fcde6e54fc3d2cb5c361870fbdb72a914ba21d8800b4545c1dd6e0c') throw Error('Production backend required')
  const key = env.VITE_SUPABASE_ANON_KEY ?? ''
  if (key.startsWith('eyJ')) {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString())
    if (claims.ref !== ref || claims.role !== 'anon') throw Error('Unexpected Supabase key')
  } else if (!key.startsWith('sb_publishable_')) throw Error('Public client key required')
}
