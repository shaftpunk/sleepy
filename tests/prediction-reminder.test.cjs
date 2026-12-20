const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const minute = 60000;
const moduleCode = ts.transpileModule(fs.readFileSync('src/services/predictionReminder.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function setup() {
  const store = new Map();
  const state = { now: 1800000000000, allowed: true, writes: 0, attempts: 0, pending: null, delivered: null };
  const blocked = () => {
    let release;
    let entered;
    const waiting = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { entered = resolve; });
    return { wait: () => { entered(); return waiting; }, started, release };
  };
  const native = {
    getState: async () => ({ pending: state.pending, delivered: state.delivered }),
    schedule: async request => {
      state.attempts++;
      await state.scheduleBarrier?.wait();
      if (state.fail) throw Error('Synthetic OS rejection');
      state.writes++;
      state.pending = request;
    },
    cancel: async () => {
      if (state.failCancellationOnce) {
        state.failCancellationOnce = false;
        throw Error('Synthetic pending request has not cleared');
      }
      state.pending = null;
    },
  };
  function launch() {
    const exports = {};
    vm.runInNewContext(moduleCode, {
      exports,
      Date: { now: () => state.now },
      console: { warn: () => {} },
      localStorage: {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, value),
        removeItem: key => store.delete(key),
      },
      require: name => {
        if (name === '@capacitor/core') return {
          Capacitor: { getPlatform: () => 'ios', isPluginAvailable: () => true },
          registerPlugin: () => native,
        };
        if (name === '@capacitor/push-notifications') return { PushNotifications: {
          checkPermissions: async () => {
            await state.permissionBarrier?.wait();
            return { receive: state.allowed ? 'granted' : 'denied' };
          },
        } };
        return { SLEEP_PREPARATION_LEAD_MS: 10 * minute };
      },
    });
    const reconcile = exports.reconcileReminder;
    reconcile.preserve = exports.preservePendingReminder;
    return reconcile;
  }
  const candidate = { event: 'account.baby.wake', peak: state.now + 40 * minute, title: 'Sleepy', body: 'Sleep may be approaching.' };
  return { state, store, launch, blocked, candidate };
}

test('schedules peak minus ten minutes once and uses the actual queue after relaunch', async () => {
  const { state, launch, candidate } = setup();
  let reconcile = launch();
  await Promise.all([reconcile(candidate), reconcile(candidate)]);
  assert.equal(state.pending.at, candidate.peak - 10 * minute);
  assert.equal(state.writes, 1);
  reconcile = launch();
  await reconcile({ ...candidate, peak: candidate.peak + minute });
  assert.equal(state.writes, 1);
  await reconcile({ ...candidate, peak: candidate.peak - 3 * minute });
  assert.equal(state.writes, 2);
  assert.equal(state.pending.at, candidate.peak - 13 * minute);
});

test('repairs a missing OS request and ignores corrupt receipts and legacy queue entries', async () => {
  const { state, store, launch, candidate } = setup();
  await launch()(candidate);
  state.pending = null;
  await launch()(candidate);
  assert.equal(state.writes, 2);
  store.set('sleepy.onset.pending', '{corrupt');
  state.pending = { title: 'legacy', body: '' };
  await launch()(candidate);
  assert.equal(state.writes, 3);
  assert.equal(state.pending.event, candidate.event);
});

test('denied or revoked permission, lost eligibility, and opting out clear the pending slot', async () => {
  const { state, launch, candidate } = setup();
  const reconcile = launch();
  state.allowed = false;
  await reconcile(candidate);
  assert.equal(state.attempts, 0);
  state.allowed = true;
  await reconcile(candidate);
  state.allowed = false;
  await reconcile(candidate);
  assert.equal(state.pending, null);
  state.allowed = true;
  await reconcile(candidate);
  state.failCancellationOnce = true;
  await reconcile(null);
  assert.equal(state.pending, null);
});

test('switches babies and skips elapsed triggers, including after a dismissed offline alert', async () => {
  const { state, store, launch, candidate } = setup();
  const reconcile = launch();
  await reconcile(candidate);
  const other = { ...candidate, event: 'account.other.wake' };
  await reconcile(other);
  assert.equal(state.pending.event, other.event);
  const oldTZ = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    await launch()(other);
    assert.equal(state.pending.at, other.peak - 10 * minute);
    assert.equal(state.writes, 2);
  } finally {
    if (oldTZ === undefined) delete process.env.TZ;
    else process.env.TZ = oldTZ;
  }
  // iOS can consume its queued trigger without any app code or network running.
  state.now = state.pending.at + 1;
  state.pending = null;
  await launch()({ ...other, peak: other.peak + 15 * minute });
  assert.equal(state.pending, null);
  assert.equal(store.get('sleepy.onset.trigger-passed.' + other.event), '1');
  await launch()({ ...candidate, peak: state.now + minute });
  assert.equal(state.writes, 2);
});

test('observed notification center entry deduplicates even when the receipt is absent', async () => {
  const { state, launch, candidate } = setup();
  state.delivered = { event: candidate.event, at: state.now - minute };
  await launch()(candidate);
  assert.equal(state.attempts, 0);
});

test('offline history failure preserves only the existing future request in its account and baby scope', async () => {
  const { state, launch, candidate } = setup();
  const reconcile = launch();
  await reconcile(candidate);
  const queued = state.pending;
  await reconcile.preserve('account.baby.wake');
  assert.equal(state.pending, queued);
  assert.equal(state.writes, 1);
  await reconcile(candidate); // connectivity returns with the same eligible forecast
  assert.equal(state.writes, 1);
  await reconcile(null); // fresh evidence says there is no longer an eligible peak
  assert.equal(state.pending, null);

  await reconcile(candidate);
  await reconcile.preserve('other-account.baby.wake');
  assert.equal(state.pending, null);
});

test('preservation expires elapsed requests and never resurrects delivered requests', async () => {
  const { state, store, launch, candidate } = setup();
  const reconcile = launch();
  await reconcile(candidate);
  state.now = state.pending.at;
  await reconcile.preserve(candidate.event);
  assert.equal(state.pending, null);
  assert.equal(store.get('sleepy.onset.trigger-passed.' + candidate.event), '1');
  state.now += minute;
  await reconcile(candidate);
  assert.equal(state.pending, null);
});

test('sleep, baby switch, and permission revocation still cancel while history is unavailable', async () => {
  const { state, launch, candidate } = setup();
  const reconcile = launch();
  await reconcile(candidate);
  await reconcile(null); // confirmed sleep has precedence over an offline-preserve path
  assert.equal(state.pending, null);
  await reconcile({ ...candidate, event: 'account.other.wake' });
  await reconcile.preserve('account.baby.wake');
  assert.equal(state.pending, null);
  await reconcile(candidate);
  state.allowed = false;
  await reconcile.preserve(candidate.event);
  assert.equal(state.pending, null);
});

test('a trigger cannot be repeated after the WebView loses the scheduling acknowledgement', async () => {
  const { state, store, launch, blocked, candidate } = setup();
  const bridge = blocked();
  state.scheduleBarrier = bridge;
  const interrupted = launch()(candidate);
  await bridge.started;
  const intent = JSON.parse(store.get('sleepy.onset.pending'));
  state.now = intent.at + 1;
  await launch()({ ...candidate, peak: candidate.peak + 15 * minute });
  assert.equal(state.attempts, 1);
  state.fail = true;
  bridge.release();
  await interrupted;
});

test('sleep start and baby switching invalidate asynchronous permission and schedule responses', async () => {
  const { state, launch, blocked, candidate } = setup();
  const reconcile = launch();
  state.permissionBarrier = blocked();
  const old = reconcile(candidate);
  await state.permissionBarrier.started;
  const asleep = reconcile(null);
  state.permissionBarrier.release();
  await Promise.all([old, asleep]);
  assert.equal(state.attempts, 0);
  state.scheduleBarrier = blocked();
  let current = true;
  const oldBaby = reconcile(candidate, () => current);
  await state.scheduleBarrier.started;
  current = false;
  const newBaby = reconcile({ ...candidate, event: 'account.other.wake' });
  state.scheduleBarrier.release();
  await Promise.all([oldBaby, newBaby]);
  assert.equal(state.pending.event, 'account.other.wake');
});

test('a remote active sleep event cancels an existing queued alert for the selected baby', async () => {
  const { state, launch, candidate } = setup();
  const reconcile = launch();
  await reconcile(candidate);
  let receive;
  let cancellation;
  const channel = {
    on(_kind, filter, callback) {
      assert.equal(filter.filter, 'baby_id=eq.baby');
      receive = callback;
      return this;
    },
    subscribe() { return this; },
  };
  // sleepRealtime multiplexes through the shared realtime hub; load both for real.
  const mocks = { supabase: { supabase: { channel: () => channel, removeChannel: async () => {} } },
    sessionLifecycle: { sessionGeneration: () => 1 } };
  const real = { realtimeHub: 'src/services/realtimeHub.ts', sleepPresentationEvents: 'src/services/sleepPresentationEvents.ts' };
  const loadReal = file => {
    const moduleExports = {};
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(code, { exports: moduleExports, WeakSet, Map, require: name => {
      const key = name.split('/').pop();
      return real[key] ? loadReal(real[key]) : mocks[key];
    } });
    return moduleExports;
  };
  const exports = loadReal('src/services/sleepRealtime.ts');
  exports.subscribeToSleepChanges('baby', started => {
    if (started) cancellation = reconcile(null);
  });
  receive({ eventType: 'UPDATE', new: { endtime: '2027-01-01T12:30:00Z', deleted_at: null } });
  assert.ok(state.pending);
  receive({ eventType: 'INSERT', new: { endtime: null, deleted_at: null } });
  await cancellation;
  assert.equal(state.pending, null);
});

test('a schedule error leaves no success receipt and can be retried', async () => {
  const { state, store, launch, candidate } = setup();
  state.fail = true;
  const reconcile = launch();
  await reconcile(candidate);
  assert.equal(state.pending, null);
  assert.equal(store.has('sleepy.onset.pending'), false);
  state.fail = false;
  await reconcile(candidate);
  assert.equal(state.writes, 1);
});

test('paid reminder cannot be scheduled or preserved past a verified end',async()=>{
 const {state,launch,candidate}=setup()
 const reconcile=launch()
 await reconcile({...candidate,expires:state.now+minute})
 assert.equal(state.pending,null)
 await reconcile({...candidate,expires:state.now+60*minute})
 assert.ok(state.pending)
 await reconcile.preserve(candidate.event,()=>true,state.now+minute)
 assert.equal(state.pending,null)
})
