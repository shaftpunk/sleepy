const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  ts = require("typescript"),
  vm = require("node:vm");
const scope = { userId: "u", householdId: "h", babyId: "b" };
function harness({
  account = "u",
  role = "parent",
  overlap = false,
  fail = false,
} = {}) {
  const calls = [];
  const api = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: account } } },
      }),
    },
    from(table) {
      let write = false;
      const q = {
        select() {
          return q;
        },
        eq(k, v) {
          calls.push([k, v]);
          return q;
        },
        is() {
          return q;
        },
        neq() {
          return q;
        },
        or() {
          return q;
        },
        lt() {
          return q;
        },
        limit() {
          return { data: overlap ? [{ id: "other" }] : [] };
        },
        insert(data) {
          calls.push(["insert", table, data.id, data.baby_id]);
          write = true;
          return q;
        },
        update() {
          calls.push(["update"]);
          write = true;
          return q;
        },
        single() {
          return {
            data: write ? { id: "key" } : null,
            error: fail ? { code: "42501" } : null,
          };
        },
      };
      return q;
    },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync("src/offline/replay.ts", "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      require: () => ({
        supabase: api,
        sessionGeneration: () => 1,
        getHouseholdCandidates: async () => [{ id: "h", role }],
      }),
    },
  );
  return {
    calls,
    run: (change) => exports.replay(scope, { key: "key", change }),
  };
}
const feed = { kind: "feed", values: { baby_id: "b", feedtype: "food" } };
test("unverified memberships, viewer and child or account switch fail closed", async () => {
  for (const config of [{ role: "viewer" }, { account: "switched" }, {}]) {
    const h = harness(config);
    await assert.rejects(
      h.run(
        Object.keys(config).length
          ? feed
          : { ...feed, values: { baby_id: "other" } },
      ),
    );
    assert.equal(h.calls.length, 0);
  }
});
test("overlap blocks pending sleep and failed writes stay unacknowledged", async () => {
  const h = harness({ overlap: true });
  await assert.rejects(
    h.run({ kind: "sleep", start: "2026-11-16T10:00Z", end: null }),
  );
  assert.ok(!h.calls.some((c) => c[0] === "insert"));
  await assert.rejects(harness({ fail: true }).run(feed));
});
test("replay keeps the insertion id and compares revisions on edit", async () => {
  const h = harness();
  await h.run(feed);
  await h.run(feed);
  assert.deepEqual(h.calls, [
    ["insert", "feed", "key", "b"],
    ["insert", "feed", "key", "b"],
  ]);
  await h.run({ ...feed, edit: { id: "target", updated: "revision" } });
  assert.deepEqual(h.calls.slice(-3), [
    ["id", "target"],
    ["baby_id", "b"],
    ["updated_at", "revision"],
  ]);
});
test("all interactive analytics stay local", () => {
  for (const file of fs.readdirSync("src/intelligence")) {
    assert.doesNotMatch(
      fs.readFileSync("src/intelligence/" + file, "utf8"),
      /supabase|localStorage|fetch\(|setInterval|LiveActivity|notificationService/i,
    );
  }
});
