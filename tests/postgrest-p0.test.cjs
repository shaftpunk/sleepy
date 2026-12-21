/* Isolated synthetic P0 regression. Never reads project credentials or calls a
   hosted service. Real PostgreSQL/PostgREST tests opt in with local tool paths.
   Existing legacy migration tests remain unchanged and keep their assertions. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const ts = require('typescript');
const { householdDatabase, uuid, asUser } = require('./helpers/household-database.cjs');
const migration = fs.readFileSync('supabase/proposed/p0/20261223080000_revenuecat_stale_conflict.sql', 'utf8');
const legacy = fs.readFileSync('supabase/migrations/20261113090000_revenuecat_verified_funding.sql', 'utf8');
const [A, B, H, J, BABY, VIEWER] = [801, 802, 803, 804, 805, 806].map(uuid);
const project = 'p0Fixture', app = 'p0App';

function loadRuntime(error, old = false) {
  const cache = new Map(), calls = [];
  const caller = { auth: { getUser: async () => ({ data: { user: { id: A } }, error: null }) } };
  const admin = { rpc: async name => { calls.push(name); return { data: null, error }; } };
  function load(file) {
    file = path.normalize(file);
    if (cache.has(file)) return cache.get(file);
    const exports = {}; cache.set(file, exports);
    // "Old Edge" is the pre-fix deployed baseline a4c73ae (HEAD now contains the fix).
    const source = old && file.endsWith('subscriptionRuntime.ts')
      ? cp.execFileSync('git', ['show', 'a4c73ae:supabase/functions/_shared/subscriptionRuntime.ts'], { encoding: 'utf8' })
      : fs.readFileSync(file, 'utf8');
    vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
      exports, Date, Promise, Request, Response, AbortSignal, TextEncoder, TextDecoder, URL, Uint8Array, setTimeout,
      crypto: crypto.webcrypto, console: { info() {} },
      Deno: { env: { get: name => ({ SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_ANON_KEY: 'fixture', SUPABASE_SERVICE_ROLE_KEY: 'fixture-admin' })[name] } },
      require: name => name === 'npm:@supabase/supabase-js@2.57.4'
        ? { createClient: (_url, key) => key === 'fixture-admin' ? admin : caller }
        : load(path.join(path.dirname(file), name)),
    });
    return exports;
  }
  return { handlers: load('supabase/functions/_shared/subscriptionRuntime.ts').subscriptionRuntime(), calls };
}

test('P0 runtime maps only exact PT409 stale contract; legacy and unrelated errors remain safe', async () => {
  for (const [error, status, body] of [
    [{ code: 'PT409', message: 'Stale reconciliation' }, 409, 'subscription_operation_unavailable'],
    [{ code: '40001', message: 'Stale reconciliation' }, 409, 'subscription_operation_unavailable'],
    [{ code: '40001', message: 'could not serialize access' }, 409, 'subscription_operation_unavailable'],
    [{ code: 'PT409', message: 'Another conflict' }, 503, 'subscription_operation_unavailable'],
    [{ code: '23505', message: 'duplicate' }, 503, 'subscription_operation_unavailable'],
    [{ status: 409 }, 503, 'subscription_operation_unavailable'],
    [{ code: '42501', message: 'Subscription ownership conflict' }, 409, 'subscription_ownership_conflict'],
    [{ code: '42501', message: 'denied' }, 403, 'subscription_operation_unavailable'],
    [{ code: '53000', message: 'Reconciliation rate limited' }, 429, 'subscription_operation_unavailable'],
    [{ code: '40P01', message: 'deadlock detected' }, 503, 'subscription_operation_unavailable'],
  ]) {
    const f = loadRuntime(error);
    const result = await f.handlers.authenticated(new Request('https://example.invalid', {
      method: 'POST', headers: { Authorization: 'Bearer synthetic' },
      body: JSON.stringify({ action: 'cancelIntent', intentId: uuid(850) }),
    }));
    assert.equal(result.status, status);
    assert.deepEqual(await result.json(), { error: body });
    assert.equal(f.calls.length, 1, 'runtime must not retry a failed RPC');
  }
  const old = loadRuntime({ code: 'PT409', message: 'Stale reconciliation' }, true);
  const result = await old.handlers.authenticated(new Request('https://example.invalid', {
    method: 'POST', headers: { Authorization: 'Bearer synthetic' },
    body: JSON.stringify({ action: 'cancelIntent', intentId: uuid(850) }),
  }));
  assert.equal(result.status, 503, 'old Edge fails closed during a DB-first partial rollout');
  assert.deepEqual(await result.json(), { error: 'subscription_operation_unavailable' });
});

const deps = process.env.SLEEPY_TEST_POSTGRES;
const executable = process.env.SLEEPY_TEST_POSTGREST;
let server, Client, scratch, config, number = 0, watchdog;
before(async () => {
  if (!deps) return;
  ({ Client } = require(path.join(deps, 'node_modules', 'pg')));
  const { default: EmbeddedPostgres } = await import(pathToFileURL(path.join(deps, 'node_modules/embedded-postgres/dist/index.js')).href);
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sleepy-p0-pg-'));
  config = { host: '127.0.0.1', port: 57944, user: 'postgres', password: 'local-p0-only', database: 'postgres', statement_timeout: 2000, connectionTimeoutMillis: 2000 };
  server = new EmbeddedPostgres({ databaseDir: path.join(scratch, 'data'), user: config.user, password: config.password,
    port: config.port, persistent: true, initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog(value) { fs.appendFileSync(path.join(scratch, 'postgres.log'), String(value) + '\n'); },
    onError(value) { fs.appendFileSync(path.join(scratch, 'postgres.log'), String(value) + '\n'); } });
  await server.initialise();
  fs.appendFileSync(path.join(scratch, 'data/postgresql.conf'), "\nlisten_addresses='127.0.0.1'\nshared_preload_libraries='pg_stat_statements'\n");
  await server.start();
  watchdog = setTimeout(() => { void server.stop().finally(() => process.exit(124)); }, 120000);
});
after(async () => { if (server) await server.stop(); clearTimeout(watchdog); });

async function fresh(patched = true) {
  const admin = new Client(config); await admin.connect();
  const name = `p0_case_${++number}`; await admin.query(`create database ${name}`); await admin.end();
  const connect = async () => { const c = new Client({ ...config, database: name }); await c.connect(); return c; };
  const c = await connect();
  const db = { exec: sql => c.query(sql), query: (sql, args) => c.query(sql, args), close: () => c.end() };
  await householdDatabase(db); await db.exec(legacy);
  await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$`);
  for (const id of [A, B, VIEWER]) await db.query('insert into auth.users(id) values($1)', [id]);
  for (const [id, owner] of [[H, A], [J, B]]) await db.query("insert into households(id,name,created_by_user_id) values($1,'Synthetic',$2)", [id, owner]);
  for (const [h, u, role] of [[H, A, 'owner'], [H, VIEWER, 'viewer'], [J, B, 'owner'], [J, A, 'parent']])
    await db.query('insert into household_members(household_id,user_id,role) values($1,$2,$3)', [h, u, role]);
  await db.query("insert into babies(id,name,created_by_user_id) values($1,'Fixture',$2)", [BABY, A]);
  await db.query('insert into baby_households values($1,$2,now())', [BABY, H]);
  if (patched) await db.exec(migration);
  return { db, c, connect, name };
}
const begin = async (db, u = A) => (await db.query('select revenuecat_begin($1,$2,$3) r', [u, project, app])).rows[0].r;
const prepare = async db => (await db.query("select revenuecat_prepare($1,$2,$3,$4,$5,'sleepy_plus_monthly','{}',$6) r", [A, project, app, H, BABY, uuid(851)])).rows[0].r;
const source = (opts = {}) => ({ id: 'subP0', chain: 'chainP0', purchaseAt: new Date(Date.now() + 1000).toISOString(), product: 'sleepy_plus_monthly',
  environment: 'production', startsAt: new Date(Date.now() - 1000).toISOString(), endsAt: new Date(Date.now() + 86400000).toISOString(),
  access: true, status: 'active', renewal: 'will_renew', pending: false, transaction: 'txP0', correlation: 'txP0', ...opts });
const args = (revision, sources, intent = null, user = A) => [user, project, app, revision, JSON.stringify(sources), intent, 'txP0'];
const apply = (db, revision, sources, intent, user) => db.query('select revenuecat_apply($1,$2,$3,$4,$5,$6,$7) r', args(revision, sources, intent, user));
async function tier(db, user = A, h = H) { await asUser(db, user); const result = (await db.query('select resolve_household_entitlements($1) r', [h])).rows[0].r.tier; await db.exec('reset role'); return result; }

test('P0 migration changes only the stale guard; preserves metadata/ACL and is idempotent', { skip: !deps, timeout: 20000 }, async () => {
  const f = await fresh(false);
  try {
    const sql = "select prosrc,prosecdef,provolatile,proconfig,proacl,proowner,proargdefaults::text from pg_proc where oid='public.revenuecat_apply(uuid,text,text,bigint,jsonb,uuid,text)'::regprocedure";
    const before = (await f.db.query(sql)).rows[0];
    await f.db.exec(migration); const after = (await f.db.query(sql)).rows[0];
    assert.equal(after.prosrc, before.prosrc.replace("raise exception 'Stale reconciliation' using errcode='40001'", "RAISE SQLSTATE 'PT409' USING MESSAGE = 'Stale reconciliation'"));
    assert.deepEqual({ ...after, prosrc: '' }, { ...before, prosrc: '' });
    await f.db.exec(migration); assert.deepEqual((await f.db.query(sql)).rows[0], after);
    await assert.rejects(apply(f.db, 999, []), { code: 'PT409', message: 'Stale reconciliation' });
    for (const role of ['anon', 'authenticated']) {
      await asUser(f.db, VIEWER, role);
      await assert.rejects(apply(f.db, 999, []), { code: '42501' }); await f.db.exec('reset role');
    }
  } finally { await f.db.close(); }
});

test('P0 stale and competing device/background/purchase/restore requests cannot consume proof or overwrite newer state', { skip: !deps, timeout: 20000 }, async () => {
  const f = await fresh(); const second = await f.connect();
  try {
    const intent = await prepare(f.db); const older = await begin(f.db);
    const latest = await begin({ query: (...a) => second.query(...a) });
    await assert.rejects(apply(f.db, older.revision, [source()], intent.intentId), { code: 'PT409' });
    assert.equal((await f.db.query('select status from private.revenuecat_purchase_intents where id=$1', [intent.intentId])).rows[0].status, 'pending',
      'a stale purchase must not consume or discard its still-valid proof');
    await apply(f.db, latest.revision, [source()], intent.intentId);
    const outcomes = await Promise.allSettled([
      apply(f.db, older.revision, [], intent.intentId), apply({ query: (...a) => second.query(...a) }, older.revision, [], null),
    ]);
    assert.ok(outcomes.every(r => r.status === 'rejected' && r.reason.code === 'PT409'));
    assert.equal(await tier(f.db), 'plus'); assert.equal(await tier(f.db, VIEWER), 'plus');
    const oldBackground = await begin(f.db), purchaseJob = await begin(f.db), restoreJob = await begin(f.db);
    for (const job of [oldBackground, purchaseJob]) await assert.rejects(apply(f.db, job.revision, []), { code: 'PT409' });
    await apply(f.db, restoreJob.revision, [source()]);
    assert.equal(await tier(f.db), 'plus');
    const pending = await f.db.query('select status,consumed_transaction_id from private.revenuecat_purchase_intents where id=$1', [intent.intentId]);
    assert.equal(pending.rows[0].status, 'consumed'); assert.equal(pending.rows[0].consumed_transaction_id, 'txP0');
    const other = await begin(f.db, B); await assert.rejects(apply(f.db, other.revision, [source()], null, B), { code: '42501' });
    assert.equal(await tier(f.db, B, J), 'free');
  } finally { await second.end(); await f.db.close(); }
});

test('P0 migration rejects unexpected guard drift without overwriting it; diagnostics are read-only', { skip: !deps, timeout: 20000 }, async () => {
  const f = await fresh(false);
  try {
    const get = "select pg_get_functiondef('public.revenuecat_apply(uuid,text,text,bigint,jsonb,uuid,text)'::regprocedure) definition";
    const original = (await f.db.query(get)).rows[0].definition;
    const changed = original.replace("'Stale reconciliation'", "'Unexpected fixture drift'");
    await f.db.exec(changed);
    await assert.rejects(f.db.exec(migration), /P0 precondition failed/);
    await f.db.exec('rollback');
    assert.equal((await f.db.query(get)).rows[0].definition, changed);
    await f.db.exec(original); await f.db.exec(migration);
    const results = await f.db.exec(fs.readFileSync('SLEEPY_POSTGREST_ACTIVE_SESSION_DIAGNOSTICS.sql', 'utf8'));
    const contract = results.flatMap(result => result.rows).find(row => row.stale_error_contract);
    assert.equal(contract.stale_error_contract, 'PT409');
    assert.equal(contract.security_definer, true); assert.equal(contract.empty_search_path, true);
    assert.equal(contract.anon_can_execute, false); assert.equal(contract.authenticated_can_execute, false);
    assert.equal(contract.service_role_can_execute, true);
  } finally { await f.db.close(); }
});

test('P0 preserves cancellation, renewal, grace, expiration, refund, sandbox separation, TRANSFER and webhook deduplication', { skip: !deps, timeout: 20000 }, async () => {
  const f = await fresh();
  try {
    const intent = await prepare(f.db); let job = await begin(f.db); await apply(f.db, job.revision, [source()], intent.intentId);
    for (const [opts, expected] of [
      [{ renewal: 'will_not_renew' }, 'plus'], [{ endsAt: new Date(Date.now() + 172800000).toISOString() }, 'plus'],
      [{ status: 'in_grace_period', endsAt: new Date(Date.now() + 240000).toISOString() }, 'plus'],
      [{ access: false, status: 'expired' }, 'free'], [{ access: false, status: 'refunded' }, 'free'],
      [{ access: false, status: 'in_billing_retry' }, 'free'], [{}, 'plus'],
    ]) { job = await begin(f.db); await apply(f.db, job.revision, [source(opts)]); assert.equal(await tier(f.db), expected); }
    job = await begin(f.db); await apply(f.db, job.revision, [source({ environment: 'sandbox' })]); assert.equal(await tier(f.db), 'free');
    job = await begin(f.db); await apply(f.db, job.revision, [source()]);
    const chain = (await f.db.query("select id from private.revenuecat_subscription_chains where environment='production'")).rows[0].id;
    await f.db.query('select revenuecat_transfer($1,$2,$3,$4,$5)', [A, project, app, chain, J]);
    assert.equal(await tier(f.db), 'free'); assert.equal(await tier(f.db, A, J), 'plus');
    const accept = () => f.db.query("select revenuecat_accept_event('p0event',$1,$2,'production','TRANSFER',now(),$3,'synthetic-hash') accepted", [project, app, [A, B]]);
    assert.equal((await accept()).rows[0].accepted, true);
    await f.db.query("select revenuecat_finish_event('p0event','synthetic-hash',true)");
    assert.equal((await accept()).rows[0].accepted, false);
    assert.equal((await f.db.query("select attempts from private.revenuecat_webhook_inbox where event_id='p0event'")).rows[0].attempts, 1);
  } finally { await f.db.close(); }
});

test('real affected PostgREST returns PT409 once per request with pinned Edge Supabase SDK; no legacy stale RPC invoked', { skip: !deps || !executable, timeout: 30000 }, async () => {
  const f = await fresh(); let rest;
  try {
    // Fail before launching HTTP if the real function has not been patched.
    await assert.rejects(apply(f.db, 0, []), { code: 'PT409' });
    const job = await begin(f.db); await begin(f.db); // stale job argument, newer committed revision
    await f.db.exec('create extension pg_stat_statements');
    await f.db.exec("create role p0_http login noinherit password 'local-http-only'; grant service_role,anon,authenticated to p0_http;");
    const secret = 'synthetic-only-p0-postgrest-jwt-secret-at-least-32';
    const payload = Buffer.from(JSON.stringify({ role: 'service_role', sub: A, exp: Math.floor(Date.now() / 1000) + 600 })).toString('base64url');
    const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
    const jwt = `${header}.${payload}.${crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url')}`;
    const conf = path.join(scratch, 'postgrest.conf');
    fs.writeFileSync(conf, `db-uri = "postgresql://p0_http:local-http-only@127.0.0.1:57944/${f.name}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = 57945\ndb-pool = 2\nlog-level = "info"\n`);
    const restEnv = { ...process.env };
    const pathKey = Object.keys(restEnv).find(key => key.toLowerCase() === 'path') || 'PATH';
    restEnv[pathKey] = path.join(deps, 'node_modules/@embedded-postgres/windows-x64/native/bin') + path.delimiter + (restEnv[pathKey] || '');
    rest = cp.spawn(executable, [conf], { env: restEnv, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let startupError = ''; rest.stderr.on('data', value => { startupError += value; });
    let exited = false; rest.on('exit', () => { exited = true; });
    const url = 'http://127.0.0.1:57945';
    for (let i = 0; i < 40; i++) {
      if (exited) throw Error('Isolated PostgREST startup failed: ' + startupError.slice(-2000));
      try { const ready = await fetch(url, { signal: AbortSignal.timeout(300) }); if (ready.ok) break; } catch { /* Not ready yet. */ }
      await new Promise(r => setTimeout(r, 100));
    }
    const body = { p_user: A, p_project: project, p_app: app, p_revision: job.revision, p_sources: [], p_intent: null, p_transaction: null };
    await f.db.query('select pg_stat_force_next_flush()');
    const baseline = Number((await f.db.query('select xact_rollback from pg_stat_database where datname=current_database()')).rows[0].xact_rollback);
    for (let i = 0; i < 5; i++) {
      const response = await fetch(url + '/rpc/revenuecat_apply', { method: 'POST', headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(2000) });
      const error = await response.json();
      assert.equal(response.status, 409, 'HTTP contract: ' + JSON.stringify({ code: error.code, message: error.message }) + startupError.slice(-2500));
      assert.equal(error.code, 'PT409'); assert.equal(error.message, 'Stale reconciliation');
    }
    // Execute the exact Edge-pinned library against the real isolated HTTP server.
    const sdkScript = path.join(scratch, 'pinned-sdk.ts');
    fs.writeFileSync(sdkScript, `import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
      // Local path adapter only: hosted Supabase routes /rest/v1 to PostgREST /.
      const db=createClient(Deno.args[0],Deno.args[1],{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(url,init)=>fetch(String(url).replace('/rest/v1/','/'),init)}});
      const result=await db.rpc('revenuecat_apply',JSON.parse(Deno.args[2])).abortSignal(AbortSignal.timeout(2000));
      if(result.status!==409||result.error?.code!=='PT409'||result.error?.message!=='Stale reconciliation')throw Error('Pinned SDK contract mismatch');
      console.log('Pinned supabase-js 2.57.4: HTTP409 / PT409 preserved');`);
    const sdk = cp.spawn('deno', ['run', '--no-config', '--allow-net=127.0.0.1:57945', sdkScript, url, jwt, JSON.stringify(body)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; sdk.stdout.on('data', v => { stdout += v; }); sdk.stderr.on('data', v => { stderr += v; });
    const sdkCode = await new Promise((resolve, reject) => { const limit = setTimeout(() => { sdk.kill(); reject(Error('Pinned SDK test timeout')); }, 15000); sdk.on('error', reject); sdk.on('exit', code => { clearTimeout(limit); resolve(code); }); });
    assert.equal(sdkCode, 0, 'pinned SDK child failed: ' + stderr.slice(-1200)); assert.match(stdout, /PT409 preserved/);
    const { createClient } = require('@supabase/supabase-js');
    const current = createClient(url, jwt, { auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(String(input).replace('/rest/v1/', '/'), init) } });
    const currentError = await current.rpc('revenuecat_apply', body).abortSignal(AbortSignal.timeout(2000));
    assert.equal(currentError.status, 409); assert.equal(currentError.error.code, 'PT409');
    const valid = await fetch(url + '/rpc/revenuecat_apply', { method: 'POST', headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, p_revision: job.revision + 1 }), signal: AbortSignal.timeout(2000) });
    assert.equal(valid.status, 200); assert.equal((await valid.json()).state, 'free');
    rest.kill(); await new Promise(resolve => rest.once('exit', resolve)); rest = null;
    const rollbacks = Number((await f.db.query('select xact_rollback from pg_stat_database where datname=current_database()')).rows[0].xact_rollback) - baseline;
    assert.equal(rollbacks, 7, 'seven HTTP stale requests must produce seven rollbacks, not internal retry amplification');
    const setup = (await f.db.query("select sum(s.calls)::int n from pg_stat_statements s join pg_roles r on r.oid=s.userid where s.dbid=(select oid from pg_database where datname=current_database()) and r.rolname='service_role' and s.query ilike '%set_config%' and s.query ilike '%request.jwt.claims%'")).rows[0].n;
    assert.equal(setup, 8, 'seven stale requests plus one valid request produce eight setup executions');
  } finally { if (rest) rest.kill(); await f.db.close(); }
});
