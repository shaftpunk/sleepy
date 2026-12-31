const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const { execFileSync } = require("node:child_process");
process.env.TZ = process.env.TZ || "Europe/Oslo";
function loader() {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    vm.runInNewContext(
      ts.transpileModule(fs.readFileSync(file, "utf8"), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      }).outputText,
      {
        exports,
        Date,
        Intl,
        require: (name) => load(path.join(path.dirname(file), name) + ".ts"),
      },
    );
    return exports;
  }
  return load;
}
const load = loader();
const { history } = require("./helpers/intelligence.cjs");
const { simulate } = load("src/intelligence/scenario.ts");
const { project, revised } = load("src/intelligence/forecast.ts");
const { compareWeeks } = load("src/intelligence/week.ts");
const { backtestSleepPredictions } = load(
  "src/analytics/sleepPredictionBacktest.ts",
);
const fixture = history();
const run = (mode, value = 0, index = 0, input = fixture) =>
  simulate(input, { mode, value, index });
test("plan replays short, long, delayed and skipped naps without changing records", () => {
  const before = JSON.stringify(fixture);
  const base = run("base");
  assert.equal(base.windows.length, 2);
  assert.ok(base.bed && base.total > 180);
  assert.ok(revised(fixture.sessions, fixture.now, fixture.birth));
  for (const v of [20, 110]) {
    const result = run("duration", v);
    assert.ok(result);
    assert.equal(result.windows[0].typicalMs, base.windows[0].typicalMs);
    assert.ok(
      result.windows
        .slice(1)
        .every((n) => n.typicalMs >= base.windows[0].typicalMs + v * 60000),
    );
  }
  assert.equal(
    run("move", 30, 1).windows[1].typicalMs,
    base.windows[1].typicalMs + 1800000,
  );
  assert.ok(
    run("skip").windows.every((n) => n.earliestMs > base.windows[0].latestMs),
  );
  assert.ok(
    run("tomorrow", 420).windows[0].typicalMs > fixture.now + 18 * 3600000,
  );
  assert.equal(JSON.stringify(fixture), before);
});
test("active nap and sparse history", () => {
  const sessions = fixture.sessions.slice(0, -1);
  for (const value of [0, 5, 60])
    assert.ok(
      run("wake", value, 0, {
        ...fixture,
        sessions,
        activeStart: fixture.sessions.at(-1).startMs,
      }),
    );
  assert.equal(run("base", 0, 0, { ...fixture, sessions: [] }).bed, undefined);
  assert.equal(run("skip", 0, 0, { ...fixture, sessions: [] }), undefined);
});
test("transition needs repeated days, sparse data cannot vote", () => {
  for (const drop of [true, false]) {
    const f = history(undefined, drop);
    assert.equal(compareWeeks(f.sessions, null, f.now).transition, drop);
    assert.equal(
      compareWeeks(f.sessions.slice(-10), null, f.now).transition,
      false,
    );
  }
});
test("local calendar and replay ignore later observations", () => {
  for (const now of [
    new Date(2026, 2, 30, 10, 15),
    new Date(2026, 9, 26, 10, 15),
    new Date(2026, 9, 27, 0, 1),
  ]) {
    const f = history(+now);
    const rows = f.sessions.filter((s) => s.endMs <= +now);
    const first = backtestSleepPredictions(rows, +now);
    assert.deepEqual(
      first,
      backtestSleepPredictions(
        [...rows, { ...rows[0], startMs: +now + 1, endMs: +now + 3600000 }],
        +now,
      ),
    );
    assert.ok(first.checkpoints > 0);
  }
});
test("profile synthetic plan timings", () => {
  for (const [name, fn] of Object.entries({
    original: () => project(fixture.sessions, fixture.now, fixture.birth),
    whatIf: () => run("duration", 65),
    weekly: () => compareWeeks(fixture.sessions, null, fixture.now),
    replay: () => backtestSleepPredictions(fixture.sessions, fixture.now),
  })) {
    fn();
    const ms = [];
    for (let i = 0; i < 9; i++) {
      const start = performance.now();
      fn();
      ms.push(performance.now() - start);
    }
    console.log(name, ms.sort((a, b) => a - b)[4].toFixed(2), "ms");
  }
});
