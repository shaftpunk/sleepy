const test = require("node:test"),
  assert = require("node:assert/strict"),
  ts = require("typescript"),
  fs = require("node:fs"),
  path = require("node:path");
process.env.TZ = "Europe/Oslo";
const modules = new Map();
const queries = [];
let authorized = true;
const supabase = {
  from(table) {
    const filters = {};
    queries.push({ table, filters });
    const chain = new Proxy(
      {},
      {
        get(_, method) {
          if (method === "then") return undefined;
          if (method === "abortSignal" && table === "baby_households")
            return async () => ({ data: [{ household_id: "home" }] });
          if (method === "maybeSingle")
            return async () => ({
              data: authorized ? { household_id: "home" } : null,
            });
          if (method === "abortSignal" && table === "prediction_outcomes")
            return async () => ({ data: [] });
          return (key, value) => {
            filters[key] = value;
            return chain;
          };
        },
      },
    );
    return chain;
  },
};
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const out = {};
  modules.set(file, out);
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
  new Function("exports", "require", code)(out, (id) =>
    id.endsWith("/lib/supabase")
      ? { supabase }
      : load(path.resolve(path.dirname(file), id + ".ts")),
  );
  return out;
}
const dir = "src/components/home-clock/";
const { validBounds, interval } = load(dir + "probability.ts");
const { scale, point } = load(dir + "sleepClockModel.ts");
const { evidence } = load(dir + "evidence.ts");
const M = 60000,
  base = { anchor: 90 * M, f: { duration: 45, nap: true, tod: 10 } };
const past = Array.from({ length: 60 }, (_, i) => ({
  w: 65 + ((i * 23) % 60),
  error: (((i * 23) % 60) / 10) ** 2 - 10,
  nap: true,
  tod: 10,
  duration: 45,
}));
test("conditional bounds are asymmetric, change with survival and remain fixed between exits", () => {
  const a = interval(past, base, 0, 0, 200 * M);
  assert.ok(a.left < a.lo && a.lo < a.hi && a.hi < a.right);
  assert.notEqual(a.hi - base.anchor, base.anchor - a.lo);
  assert.deepEqual(interval(past, base, 0, 60 * M, 200 * M), a);
  assert.ok(interval(past, base, 0, 78 * M, 200 * M).lo > a.lo);
  const wide = interval(
    past.map((x) => ({ ...x, error: x.error * 1.5 })),
    base,
    0,
    0,
    200 * M,
  );
  assert.ok(wide.right - wide.left > a.right - a.left);
});
test("declines expired, thin, shifting, short-nap and extended wake cohorts", () => {
  for (const [rows, f, now] of [
    [past.slice(0, 24), base, 0],
    [past, base, 90],
    [past, { ...base, anchor: 160 * M }, 120],
    [past, { ...base, f: { ...base.f, duration: 29 } }, 0],
    [past.map((x, i) => (i < 10 ? { ...x, error: 90 } : x)), base, 0],
    [past.map((x) => ({ ...x, w: 30 })), base, 31],
  ]) {
    assert.equal(interval(rows, f, 0, now * M, 240 * M), undefined);
  }
  for (const b of [
    null,
    [1, 2, 3, 4],
    [2, 1, 0, 4],
    [1, 1, 0, 2],
    [1, 3, -1, 4],
    [1, 3, 0, NaN],
    [2, 3, 1, 9],
  ])
    assert.equal(validBounds(b, 0, 5), undefined);
});
test("exact arc endpoints across midnight, noon and both Oslo DST transitions", () => {
  for (const stamp of [
    "2026-01-02T23:50+01:00",
    "2026-01-02T11:50+01:00",
    "2026-03-29T01:50+01:00",
    "2026-10-25T02:50+02:00",
  ]) {
    const now = Date.parse(stamp),
      dial = scale(now);
    for (const [a, b] of [
      [0, 1],
      [1, 130 * M],
      [5 * M, 35 * M],
    ]) {
      const line = dial.arc(now + a, now + b),
        p = point(dial.angle(now + a)),
        q = point(dial.angle(now + b));
      assert.ok(
        line.startsWith("M" + p.x + " " + p.y + " ") &&
          line.endsWith(" " + q.x + " " + q.y),
      );
      assert.equal(line.split("M").length, 2);
      assert.ok(
        Math.abs(dial.angle(now + b) - dial.angle(now + a) - (b - a) / 120000) <
          1e-9,
      );
    }
  }
});
test("reject non-pilots and scope each baby to a single pilot, resolved history and capture cutoff", async () => {
  authorized = false;
  await evidence("a", 0, undefined, 0);
  assert.equal(queries.length, 2);
  authorized = true;
  for (const baby of ["b", "c"]) {
    await evidence(baby, 0, undefined, 0);
    const { table, filters } = queries.at(-1);
    assert.equal(table, "prediction_outcomes");
    assert.equal(filters.baby_id, baby);
    assert.equal(filters.household_id, "home");
    assert.equal(filters.outcome_status, "resolved");
    assert.equal(filters.checkpoint, 0);
    assert.equal(filters.created_at, new Date(0).toISOString());
    assert.equal(filters.outcome_updated_at, filters.created_at);
  }
});
