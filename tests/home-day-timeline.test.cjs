const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

process.env.TZ = 'Europe/Oslo';

function load(file) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(source, {
    exports, Date, Math,
    require: name => load(path.join(path.dirname(file), name + '.ts')),
  });
  return exports;
}

const { homeTimelineDay, clipTimelineSpan, clusterTimelineTargets, timelineContinuationOnsets, HOUR_MS } = load('src/lib/homeDayTimeline.ts');
const plain = value => JSON.parse(JSON.stringify(value));

test('local day spans 23, 24 or 25 real hours and advances at midnight', () => {
  for (const [localNoon, hours] of [['2026-03-29T12:00', 23], ['2026-11-16T12:00', 24], ['2026-10-25T12:00', 25]]) {
    const { start, end } = homeTimelineDay(new Date(localNoon).getTime());
    assert.equal(new Date(start).getHours(), 0);
    assert.equal(new Date(end).getHours(), 0);
    assert.equal((end - start) / HOUR_MS, hours);
    assert.equal(homeTimelineDay(end).start, end);
  }
});

test('sleep and onset spans clip without widening or shifting the recorded interval', () => {
  const { start, end } = homeTimelineDay(new Date('2026-11-16T12:00').getTime());
  assert.deepEqual(plain(clipTimelineSpan(start - HOUR_MS, start + 2 * HOUR_MS, start, end)),
    { start, end: start + 2 * HOUR_MS });
  assert.deepEqual(plain(clipTimelineSpan(end - HOUR_MS, end + HOUR_MS, start, end)),
    { start: end - HOUR_MS, end });
  assert.equal(clipTimelineSpan(end, end + HOUR_MS, start, end), null);
  assert.equal(clipTimelineSpan(start - HOUR_MS, start, start, end), null);
});

test('adjacent and identical events share a nonoverlapping touch target without moving timestamps', () => {
  const events = [
    { id: 'sleep', start: 24, end: 124 },
    { id: 'feed', start: 140, end: 140 },
    { id: 'diaper', start: 140, end: 140 },
    { id: 'forecast', start: 240, end: 251 },
    { id: 'later', start: 300, end: 300 },
  ];
  const targets = clusterTimelineTargets(events, ms => ms);
  assert.deepEqual(plain(targets.map(target => target.events.map(event => event.id))),
    [['sleep', 'feed', 'diaper'], ['forecast'], ['later']]);
  assert.ok(targets.every((target, index) => target.end - target.start >= 44 &&
    (index === 0 || targets[index - 1].end <= target.start)));
  assert.equal(events[1].start, 140);
});

test('the planner contributes only supplied, valid later onsets and never duplicates Next Sleep', () => {
  const nap = (id, earliestMs, typicalMs, latestMs, isNext = false) =>
    ({ id, isNext, onset: { earliestMs, typicalMs, latestMs } });
  const forecast = { status: 'partial', predictedNaps: [
    nap('next', 150, 170, 190, true),
    nap('later', 210, 225, 250),
    nap('past', 90, 255, 270),
    nap('invalid', 290, 280, 320),
  ] };
  assert.deepEqual(plain(timelineContinuationOnsets(forecast, 100).map(nap => nap.id)), ['later']);
  assert.equal(timelineContinuationOnsets({ ...forecast, status: 'sleeping' }, 100).length, 0);
});
