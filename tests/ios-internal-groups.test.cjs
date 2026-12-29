const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");

test("only opt-in main releases add the new build to missing internal groups", async () => {
  const source = fs
    .readFileSync("scripts/ios-apple-status.mjs", "utf8")
    .replace(/^import .*$/gm, "");
  for (const [ref, flag, expected] of [
    ["main", "true", 1],
    ["main", "false", 0],
    ["rc/build-60", "true", 0],
  ]) {
    let writes = 0;
    const env = {
      GITHUB_REF_NAME: ref,
      ASSIGN_INTERNAL_GROUPS: flag,
      SLEEPY_BUILD_NUMBER: "123",
    };
    async function fetch(url, options) {
      if (options.method === "POST") {
        assert.ok(url.endsWith("/betaGroups/missing/relationships/builds"));
        assert.deepEqual(JSON.parse(options.body), {
          data: [{ type: "builds", id: "new" }],
        });
        writes++;
        return { ok: true };
      }
      let data;
      if (url.includes("apps?")) data = [{ id: "123456789" }];
      else if (url.includes("builds?filter"))
        data = [{ id: "new", attributes: { processingState: "VALID" } }];
      else if (url.endsWith("buildBetaDetail"))
        data = { attributes: { internalBuildState: "IN_BETA_TESTING" } };
      else if (url.includes("betaGroups?"))
        data = ["existing", "missing", "external"].map((id) => ({
          id,
          attributes: { isInternalGroup: id !== "external" },
        }));
      else {
        assert.ok(!url.includes("/external/"));
        data =
          writes || url.includes("/existing/") || ref !== "main"
            ? [{ id: "new" }]
            : [];
      }
      return { ok: true, json: async () => ({ data }) };
    }
    await vm.runInNewContext("(async()=>{" + source + "})()", {
      process: { env, argv: ["node", "script", "check"] },
      fetch,
      sign: () => Buffer.alloc(64),
      Buffer,
      AbortSignal,
      wait: async () => {},
    });
    assert.equal(writes, expected);
  }
});
