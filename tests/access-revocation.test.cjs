const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');

/* Household access revocation on the device. The server side (RLS, Realtime
   authorization) is unchanged and covered by the database tests; these tests
   cover what the app still holds after access is lost. Synthetic ids only. */

function compile(file) {
  return ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
}
function load(file, mocks, globals = {}) {
  const exports = {};
  vm.runInNewContext(compile(file), { exports, console, Promise, Set, Map, Object, JSON, Error, Date, ...globals,
    require: name => { if (name in mocks) return mocks[name]; throw new Error('unmocked ' + name + ' in ' + file); } });
  return exports;
}
function storage(entries) {
  const map = new Map(Object.entries(entries));
  return { map, api: { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) },
    // Object.keys(localStorage) in the module: expose keys as own enumerable properties.
    proxy: new Proxy({}, { ownKeys: () => [...map.keys()], getOwnPropertyDescriptor: (_, k) => map.has(k) ? { enumerable: true, configurable: true, value: map.get(k) } : undefined,
      get: (_, k) => ({ getItem: k2 => map.get(k2) ?? null, setItem: (k2, v) => map.set(k2, String(v)), removeItem: k2 => map.delete(k2) })[k] }) };
}

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', U = '99999999-9999-4999-8999-999999999999';

function revocation(entries = {}) {
  const calls = { revoked: [], evidence: 0 }, store = storage(entries);
  const api = load('src/households/accessRevocation.ts', {
    '../services/sleepHistoryCache': { revokeSleepHistory: id => calls.revoked.push(id) },
    '../components/home-clock/evidence': { clearEvidenceCache: () => calls.evidence++ },
  }, { localStorage: store.proxy });
  return { api, calls, store };
}

test('a confirmed revocation removes only the revoked baby\'s records, answers and caches from the device', () => {
  const { api, calls, store } = revocation({
    [`break:${U}:${A}:gap-1`]: '{"answer":true}', [`break:${U}:${B}:gap-2`]: '{"answer":false}',
    [`sleepy:settle:1:${U}:${A}`]: '{"queue":[1]}', [`sleepy:settle:1:${U}:${B}`]: '{"queue":[]}',
    [`sleepy:prediction:v1:${U}:${A}:x:1`]: '{}', [`sleepy.onset.enabled.${U}.${A}`]: '1',
    sleepy_language: 'en', [`sleepy.household-context.v1:${U}`]: JSON.stringify({ [B]: 'h' }), [`unrelated:${A}`]: 'kept',
  });
  api.purgeBabyData(A);
  assert.deepEqual(calls.revoked, [A]);
  assert.equal(calls.evidence, 1);
  assert.deepEqual([...store.map.keys()].sort(), [`break:${U}:${B}:gap-2`, `sleepy.household-context.v1:${U}`, `sleepy:settle:1:${U}:${B}`, 'sleepy_language', `unrelated:${A}`].sort());
});

test('a suspicion is only acted on after the RLS-filtered baby list confirms it; a failed read changes nothing', async () => {
  const run = async (babies, current = A) => {
    const r = revocation({ [`break:${U}:${A}:gap`]: '1' }), seen = { set: null, selected: undefined };
    const result = await r.api.confirmBabyAccessRevoked(A, {
      getBabies: babies instanceof Error ? () => Promise.reject(babies) : async () => babies,
      currentBabyId: () => current, setBabies: list => { seen.set = list.map(b => b.id); }, select: id => { seen.selected = id; } });
    return { result, seen, revoked: r.calls.revoked, kept: r.store.map.size };
  };
  assert.deepEqual(await run([{ id: A }, { id: B }]), { result: false, seen: { set: null, selected: undefined }, revoked: [], kept: 1 }, 'still accessible: nothing happens');
  assert.deepEqual(await run(new Error('offline')), { result: false, seen: { set: null, selected: undefined }, revoked: [], kept: 1 }, 'unconfirmed: nothing is deleted');
  assert.deepEqual(await run([{ id: B }]), { result: true, seen: { set: [B], selected: B }, revoked: [A], kept: 0 }, 'revoked: purge and select another baby');
  assert.deepEqual(await run([]), { result: true, seen: { set: [], selected: null }, revoked: [A], kept: 0 }, 'no baby left: none selected');
  assert.deepEqual(await run([{ id: B }], B), { result: true, seen: { set: [B], selected: undefined }, revoked: [A], kept: 0 }, 'another baby on screen stays selected');
});

test('every session change clears in-memory caches, not only an explicit sign-out', () => {
  const life = load('src/auth/sessionLifecycle.ts', {});
  const calls = [];
  life.onSessionInvalidated(() => { throw new Error('one failing cache'); });
  const off = life.onSessionInvalidated(() => calls.push(life.sessionGeneration()));
  const before = life.sessionGeneration();
  life.invalidateSessionWork();
  assert.deepEqual(calls, [before + 1], 'runs after the generation moved, despite another listener failing');
  off(); life.invalidateSessionWork();
  assert.equal(calls.length, 1);
});

// HouseholdContextProvider with a minimal React stand-in and manual time.
function provider({ candidates, probe }) {
  let now = Date.parse('2026-12-01T10:00:00Z'), slots = [], cursor = 0, effects = [], value = null;
  const state = { loads: 0, probes: 0, suspects: [], interval: null, active: null };
  const react = {
    createContext: () => ({ Provider: 'Provider' }), useContext: () => null,
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { v: initial }; const s = slots[i]; return [s.v, x => { s.v = typeof x === 'function' ? x(s.v) : x; rerender(); }]; },
    useCallback: fn => fn,
    useEffect(fn, deps) { const i = cursor++; const old = slots[i]; if (!old || old.deps.some((d, k) => d !== deps[k])) { slots[i] = { deps }; effects.push(() => { old?.cleanup?.(); slots[i].cleanup = fn(); }); } },
  };
  const api = load('src/households/HouseholdContextProvider.tsx', {
    react, 'react/jsx-runtime': { jsx: (type, props) => { value = props.value; return null; } },
    '../auth/AuthProvider': { useAuth: () => ({ user: { id: U }, loading: false }) },
    '../auth/sessionLifecycle': { registerBeforeSignOut: () => () => {}, sessionGeneration: () => 1, isSessionGenerationCurrent: () => true },
    '../stores/appStore': { useAppStore: select => select({ currentBabyId: A }) },
    '../services/householdContextService': {
      getHouseholdCandidates: async () => { state.loads++; return candidates(); },
      probeBabyAccess: async () => { state.probes++; return probe(); },
      subscribeHouseholdContext: () => () => {} },
    './context': load('src/households/context.ts', {}, { localStorage: storage({}).api }),
    './accessRevocation': { reportBabyAccessSuspect: id => state.suspects.push(id) },
    '../lib/appLifecycle': { onAppActive: fn => { state.active = fn; return () => {}; }, visibleInterval: fn => { state.interval = fn; return () => {}; } },
  }, { Date: class extends Date { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } }, document: { hidden: false } });
  function rerender() { cursor = 0; api.HouseholdContextProvider({ children: null }); while (effects.length) effects.shift()(); }
  const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };
  rerender();
  return { state, flush, value: () => value, async minutes(n) { for (let i = 0; i < n; i++) { now += 60000; state.interval(); await flush(); } } };
}

test('loss of access is checked with one request every 5 minutes while visible; the full refresh runs only when it changed', async () => {
  let members = [{ id: 'h1', name: 'Family', role: 'parent' }], linked = new Set(['h1']);
  const p = provider({ candidates: () => members, probe: () => linked });
  await p.flush();
  assert.deepEqual([p.state.loads, p.state.probes], [1, 0]);
  await p.minutes(4); assert.deepEqual([p.state.loads, p.state.probes], [1, 0], 'nothing within 5 minutes');
  await p.minutes(1); assert.deepEqual([p.state.loads, p.state.probes], [1, 1], 'one-request probe at 5 minutes');
  assert.equal(p.state.loads, 1, 'unchanged access: no full refresh');
  // Removed from the household (or the baby was unlinked): the next probe sees it.
  members = []; linked = new Set();
  await p.minutes(4); assert.deepEqual([p.state.loads, p.state.probes], [1, 1]);
  await p.minutes(1);
  assert.deepEqual([p.state.loads, p.state.probes], [2, 2], 'changed access: full refresh within 5 minutes');
  assert.equal(p.value().householdId, null);
  assert.deepEqual(p.state.suspects, [A], 'the app is told to confirm and purge');
  // Ordinary updates (names, roles) still refresh fully every 15 minutes.
  const before = p.state.loads;
  await p.minutes(15);
  assert.ok(p.state.loads > before);
});

test('a failed probe (offline) changes nothing; reconnect re-reads the full context', async () => {
  let fail = false;
  const p = provider({ candidates: () => [{ id: 'h1', name: 'Family', role: 'parent' }], probe: () => { if (fail) throw new Error('offline'); return new Set(['h1']); } });
  await p.flush();
  fail = true;
  await p.minutes(5);
  assert.deepEqual([p.state.loads, p.state.probes, p.state.suspects.length], [1, 1, 0]);
  p.state.active({ hiddenMs: 0, reconnected: true }); await p.flush();
  assert.equal(p.state.loads, 2);
});

test('gaining access is also noticed by the probe', async () => {
  let members = [], linked = new Set();
  const p = provider({ candidates: () => members, probe: () => linked });
  await p.flush();
  assert.deepEqual(p.state.suspects, [A]);
  members = [{ id: 'h2', name: 'Family', role: 'parent' }]; linked = new Set(['h2']);
  await p.minutes(5);
  assert.equal(p.value().householdId, 'h2');
});
