const { test } = require("node:test"),
  assert = require("node:assert/strict");
const code = require("typescript").transpileModule(
  require("fs").readFileSync("src/episodes.ts", "utf8"),
  { compilerOptions: { module: 1, target: 99 } },
).outputText;
const { shortGap, episode } = new Function("exports", code + ";return exports")(
  {},
);
const at = (n) =>
  new Date(Date.parse("2026-03-29T00:20Z") + n * 60000).toISOString();
const gap = {
  continued: true,
  previous_id: "1",
  sleep_id: "2",
  began: at(0),
  wake: at(35),
  onset: at(43),
  endtime: at(75),
};
test("absolute threshold across DST and midnight", () => {
  assert.equal(shortGap(at(35), at(55)), false);
  assert.equal(shortGap(at(35), at(54.999)), true);
  assert.equal(shortGap(at(35), at(34)), false);
  assert.equal(shortGap("2026-01-01T23:55Z", "2026-01-02T00:01Z"), true);
});
test("only explicit links group sleep, with actual elapsed gaps removed", () => {
  for (const continued of [false, null])
    assert.equal(episode([{ ...gap, continued }], "1"), undefined);
  const e = episode([gap], "2");
  assert.equal(e.sleep / 60000, 67);
  assert.equal(e.awake / 60000, 8);
  assert.equal((e.end - e.start) / 60000, 75);
  const again = {
    ...gap,
    previous_id: "2",
    sleep_id: "3",
    wake: at(75),
    onset: at(80),
    endtime: at(90),
  };
  for (const id of ["1", "2", "3"])
    assert.equal(episode([again, gap], id).sleep / 60000, 77);
});
