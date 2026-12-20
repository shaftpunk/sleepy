/* API request-count regression harness.

   Serves the real app (Vite) against a fake Supabase host and counts every
   REST/RPC/Auth/Functions request and every Realtime channel join, under
   virtual time. Nothing leaves the machine: the Supabase URL points to an
   unresolvable test host that Playwright intercepts, and all other external
   requests are blocked. All data is synthetic.

   Usage:
     node tests/api-request-count.cjs <playwright-path> [--root <app dir>] [--port 5190] [--json out.json]
       [--only scenario,scenario] [--rpc-installed]
   Env: SLEEPY_CHROMIUM_PATH (optional executable). */

const path = require('node:path'), fs = require('node:fs'), http = require('node:http'), { spawn } = require('node:child_process');
const ts = require('typescript'), vm = require('node:vm');

const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const playwright = require(args[0] || 'playwright');
const root = path.resolve(arg('--root', path.join(__dirname, '..')));
const port = Number(arg('--port', '5190'));
const only = arg('--only', '')?.split(',').filter(Boolean) ?? [];
const rpcInstalled = args.includes('--rpc-installed');
const HOST = 'fakeproj.supabase.test';
const SUPABASE = `http://${HOST}`;
const T0 = Date.parse('2026-11-20T08:00:00Z');
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const USER = '11111111-1111-4111-8111-111111111111', HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const BABY = '33333333-3333-4333-8333-333333333333', BABY2 = '44444444-4444-4444-8444-444444444444';

// ---------- synthetic data ----------
function features(tier) {
  const exports = {}, file = path.join(root, 'src/entitlements/features.ts');
  // features.ts imports its policy from JSON; an empty stub would make the app reject every response.
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports, require: name => name.endsWith('.json') ? JSON.parse(fs.readFileSync(path.join(path.dirname(file), name), 'utf8')) : {} });
  if (!Object.keys(exports.FEATURES ?? {}).length) throw new Error('feature policy did not load');
  return Object.keys(exports.FEATURES).filter(key => exports.wouldAllowFeature(key, tier));
}
function dataset(babies = [BABY]) {
  const iso = ms => new Date(ms).toISOString(), tables = { sleep: [], feed: [], diaper_changes: [] };
  let n = 0;
  for (const baby of babies) for (let d = 40; d >= 0; d--) {
    const day = Date.parse('2026-11-20T00:00:00Z') - d * DAY;
    for (const [start, len, type] of [[-5 * HOUR, 11 * HOUR + 30 * MIN, 'night'], [9 * HOUR, 60 * MIN, 'nap'], [13 * HOUR, 90 * MIN, 'nap'], [16 * HOUR + 30 * MIN, 30 * MIN, 'nap']]) {
      const s = day + start, e = s + len;
      if (s >= T0) continue;
      tables.sleep.push({ id: `5${String(++n).padStart(7, '0')}-0000-4000-8000-000000000000`, baby_id: baby, starttime: iso(s), endtime: e > T0 ? null : iso(e),
        durationminutes: e > T0 ? null : len / MIN, rate: null, sleep_type: type, note: null, deleted_at: null, created_at: iso(s), updated_at: iso(e > T0 ? s : e),
        created_by_user_id: USER, updated_by_user_id: USER, deleted_by_user_id: null });
    }
    for (let h = 1; h < 24; h += 3) {
      const s = day + h * HOUR; if (s >= T0) continue;
      tables.feed.push({ id: `6${String(++n).padStart(7, '0')}-0000-4000-8000-000000000000`, baby_id: baby, starttime: iso(s), endtime: iso(s + 20 * MIN),
        feedtype: 'breast', side: h % 2 ? 'left' : 'right', amountml: null, note: null, deleted_at: null, created_at: iso(s), updated_at: iso(s) });
    }
    tables.diaper_changes.push({ id: `7${String(++n).padStart(7, '0')}-0000-4000-8000-000000000000`, baby_id: babies[0], changed_at: iso(day + 7 * HOUR), kind: 'wet', deleted_at: null, created_at: iso(day + 7 * HOUR) });
  }
  return tables;
}

// ---------- minimal PostgREST evaluator ----------
function parseValue(v) { if (v === 'null') return null; if (v === 'true') return true; if (v === 'false') return false; return v.replace(/^"|"$/g, ''); }
function test(row, column, expr) {
  const negate = expr.startsWith('not.'); if (negate) expr = expr.slice(4);
  const dot = expr.indexOf('.'), op = expr.slice(0, dot), raw = expr.slice(dot + 1), value = row[column];
  const cmp = (a, b) => { const da = Date.parse(a), db = Date.parse(b); return Number.isFinite(da) && Number.isFinite(db) && /\d{4}-/.test(String(a)) ? da - db : (a < b ? -1 : a > b ? 1 : 0); };
  let ok;
  switch (op) {
    case 'eq': ok = String(value) === String(parseValue(raw)); break;
    case 'neq': ok = String(value) !== String(parseValue(raw)); break;
    case 'is': ok = parseValue(raw) === null ? value == null : value === parseValue(raw); break;
    case 'lt': ok = value != null && cmp(value, parseValue(raw)) < 0; break;
    case 'lte': ok = value != null && cmp(value, parseValue(raw)) <= 0; break;
    case 'gt': ok = value != null && cmp(value, parseValue(raw)) > 0; break;
    case 'gte': ok = value != null && cmp(value, parseValue(raw)) >= 0; break;
    case 'in': ok = raw.replace(/^\(|\)$/g, '').split(',').map(parseValue).map(String).includes(String(value)); break;
    default: ok = true;
  }
  return negate ? !ok : ok;
}
function splitTop(s) { const out = []; let depth = 0, cur = ''; for (const c of s) { if (c === '(') depth++; if (c === ')') depth--; if (c === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += c; } if (cur) out.push(cur); return out; }
function orMatch(row, list) { return splitTop(list.replace(/^\(|\)$/g, '')).some(term => { const i = term.indexOf('.'); return test(row, term.slice(0, i), term.slice(i + 1)); }); }
function query(rows, params) {
  let out = rows.filter(row => [...params].every(([key, value]) => {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(key)) return true;
    if (key === 'or') return orMatch(row, value);
    if (key === 'and') return splitTop(value.replace(/^\(|\)$/g, '')).every(term => { const i = term.indexOf('.'); return test(row, term.slice(0, i), term.slice(i + 1)); });
    return test(row, key, value);
  }));
  const order = params.get('order');
  if (order) {
    const keys = order.split(',').map(part => { const [column, dir] = part.split('.'); return { column, desc: dir === 'desc' }; });
    out = [...out].sort((a, b) => { for (const { column, desc } of keys) { if (a[column] === b[column]) continue; return (a[column] < b[column] ? -1 : 1) * (desc ? -1 : 1); } return 0; });
  }
  const offset = Number(params.get('offset') || 0), limit = params.get('limit');
  out = out.slice(offset, limit ? offset + Number(limit) : undefined);
  return out;
}

// ---------- vite ----------
async function startVite() {
  const env = { ...process.env, VITE_SUPABASE_URL: SUPABASE, VITE_SUPABASE_ANON_KEY: 'test-anon-key', VITE_PREDICTION_SHADOW: 'true', VITE_SLEEP_PROBABILITY_BANDS: 'true', BROWSER: 'none' };
  const vite = path.join(root, 'node_modules/vite/bin/vite.js');
  let command = [vite, '--port', String(port), '--strictPort', '--host', '127.0.0.1'];
  if (!args.includes('--dev')) {
    // Production build (no StrictMode double effects), served locally. Written outside the repo.
    const outDir = arg('--out-dir', path.join(require('node:os').tmpdir(), 'sleepy-request-count-' + port));
    const code = await new Promise(resolve => spawn(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: root, env, stdio: 'ignore' }).on('exit', resolve));
    if (code !== 0) throw new Error('vite build failed');
    command = [vite, 'preview', '--outDir', outDir, '--port', String(port), '--strictPort', '--host', '127.0.0.1'];
  }
  const child = spawn(process.execPath, command, { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) {
    const ok = await new Promise(resolve => http.get(`http://127.0.0.1:${port}/`, res => { res.resume(); resolve(res.statusCode === 200); }).on('error', () => resolve(false)));
    if (ok) return child;
    await new Promise(r => setTimeout(r, 250));
  }
  child.kill(); throw new Error('vite did not start');
}

// ---------- one isolated device ----------
async function device(browser, options = {}) {
  const tables = dataset(options.babies ?? [BABY]);
  const tier = options.tier ?? 'plus', enforced = options.enforced ?? false;
  const state = { phase: 'boot', offline: false, log: [], joins: [], leaves: [], open: new Map(), sockets: new Set(), external: 0, nextId: 1 };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Oslo', locale: 'en-GB', serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.clock.install({ time: T0 });
  const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor((T0 + 30 * DAY) / 1000);
  const user = { id: USER, aud: 'authenticated', role: 'authenticated', email: 'user1@domain.com', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-06-01T00:00:00Z' };
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER, role: 'authenticated', aud: 'authenticated', exp, iat: exp - 3600 })}.c2lnbmF0dXJl`;
  const session = { access_token: token, token_type: 'bearer', expires_in: 30 * 86400, expires_at: exp, refresh_token: 'test-refresh', user };
  await page.addInitScript(([session, baby]) => {
    try { localStorage.setItem('sb-fakeproj-auth-token', JSON.stringify(session)); localStorage.setItem('sleepy_current_baby_id', baby); localStorage.setItem('sleepy_language', 'en'); } catch { /* storage */ }
    let hidden = false;
    Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible', configurable: true });
    Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
    window.__setHidden = value => { hidden = value; };
  }, [session, (options.babies ?? [BABY])[0]]);

  const record = (kind, name) => state.log.push({ phase: state.phase, kind, name });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return route.continue();
    if (url.hostname !== HOST) { state.external++; return route.abort(); }
    const method = route.request().method(), accept = route.request().headers()['accept'] || '', prefer = route.request().headers()['prefer'] || '';
    const json = (status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: body === undefined ? '' : JSON.stringify(body) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (state.offline) { record('offline', url.pathname); return route.abort('internetdisconnected'); }
    const p = url.pathname;
    if (p.startsWith('/auth/v1/')) {
      record('auth', p.slice(9));
      if (p.endsWith('/user')) return json(200, user);
      if (p.endsWith('/token')) return json(200, session);
      return json(200, {});
    }
    if (p.startsWith('/functions/v1/')) { record('function', p.slice(14)); return json(200, {}); }
    if (p.startsWith('/rest/v1/rpc/')) {
      const name = p.slice(13); record('rpc', name);
      let body = {}; try { body = route.request().postDataJSON() ?? {}; } catch { /* empty */ }
      if (name === 'resolve_household_entitlements') return json(200, { household_id: body.p_household_id, tier, is_plus: tier === 'plus', features: features(tier),
        verification_state: 'verified', verified_at: new Date(Date.now()).toISOString(), recheck_at: new Date(Date.now() + 15 * MIN).toISOString(), valid_until: tier === 'plus' ? '2027-11-20T00:00:00Z' : null, policy_version: 1, enforced });
      if (name === 'recent_short_wakes' && !rpcInstalled) return json(404, { code: 'PGRST202', message: 'Could not find the function' });
      if (name === 'sleepy_compatibility') return json(200, null);
      return json(200, []);
    }
    if (p.startsWith('/rest/v1/')) {
      const table = p.slice(9); record(method === 'GET' || method === 'HEAD' ? 'read' : 'write', `${method} ${table}`);
      const fixed = { households: [{ id: HOUSEHOLD, name: 'Family A', created_by_user_id: USER, created_at: '2026-06-01T00:00:00Z', updated_at: '2026-06-01T00:00:00Z' }],
        babies: (options.babies ?? [BABY]).map((id, i) => ({ id, name: `Baby ${'AB'[i]}`, birth_date: '2026-05-01', created_at: '2026-06-01T00:00:00Z' })),
        household_members: [{ household_id: HOUSEHOLD, role: 'owner', user_id: USER }], baby_households: (options.babies ?? [BABY]).map(baby_id => ({ household_id: HOUSEHOLD, baby_id })) };
      let rows = fixed[table] ?? tables[table] ?? [];
      if (method !== 'GET' && method !== 'HEAD') {
        let body = []; try { body = route.request().postDataJSON() ?? []; } catch { /* empty */ }
        const list = Array.isArray(body) ? body : [body];
        if (method === 'POST' && tables[table]) for (const row of list) tables[table].push({ id: `9${String(state.nextId++).padStart(7, '0')}-0000-4000-8000-000000000000`, deleted_at: null, ...row });
        if (method === 'PATCH' && tables[table]) for (const row of query(tables[table], url.searchParams)) Object.assign(row, list[0]);
        rows = method === 'POST' ? tables[table]?.slice(-list.length) ?? list : query(rows, url.searchParams);
      } else rows = query(rows, url.searchParams);
      const headers = /count=/.test(prefer) ? { 'content-range': `0-${Math.max(0, rows.length - 1)}/${rows.length}` } : {};
      if (accept.includes('vnd.pgrst.object')) return rows.length === 1 ? json(200, rows[0], headers) : json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
      return json(method === 'HEAD' ? 200 : 200, method === 'HEAD' ? undefined : rows, headers);
    }
    record('other', p); return json(404, {});
  });
  // Realtime: a minimal Phoenix v2 server (array frames).
  let changeId = 1;
  await context.routeWebSocket(new RegExp(`^ws://${HOST.replaceAll('.', '\\.')}/realtime/`), ws => {
    state.sockets.add(ws); record('realtime', 'socket');
    ws.onMessage(raw => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(String(raw));
      const reply = (response = {}) => ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
      if (event === 'heartbeat') return reply();
      if (event === 'phx_join') {
        const bindings = (payload?.config?.postgres_changes ?? []).map(c => ({ ...c, id: changeId++ }));
        state.joins.push({ phase: state.phase, topic, tables: bindings.map(b => b.table + (b.filter ? `(${b.filter.split('=')[0]})` : '')) });
        state.open.set(topic, { ws, joinRef, bindings });
        return reply({ postgres_changes: bindings });
      }
      if (event === 'phx_leave') { state.leaves.push({ phase: state.phase, topic }); state.open.delete(topic); return reply(); }
      if (event === 'access_token') return;
      return reply();
    });
    ws.onClose(() => { state.sockets.delete(ws); });
  });

  async function settle(ms = 5000) { // advance virtual time in 5 s steps, letting real responses land in between
    for (let t = 0; t < ms; t += 5000) { await page.clock.runFor(Math.min(5000, ms - t)); await page.waitForTimeout(40); }
  }
  async function push(table, record, eventType = 'INSERT', old = null) {
    for (const [topic, channel] of state.open) for (const binding of channel.bindings) {
      if (binding.table !== table) continue;
      const [column, filter] = (binding.filter || '').split('=');
      if (filter && String(record?.[column] ?? old?.[column]) !== filter.replace(/^eq\./, '')) continue;
      channel.ws.send(JSON.stringify([channel.joinRef, null, topic, 'postgres_changes', { ids: [binding.id], data: { type: eventType, schema: 'public', table,
        commit_timestamp: new Date().toISOString(), columns: [], record: record ?? {}, old_record: old ?? {}, errors: null } }]));
    }
    await page.waitForTimeout(20);
  }
  return { page, context, state, tables, settle, push,
    phase(name) { state.phase = name; },
    count(name) { return state.log.filter(entry => entry.phase === name).length; },
    breakdown(name) { const out = {}; for (const entry of state.log.filter(e => e.phase === name)) { const key = `${entry.kind}:${entry.name}`; out[key] = (out[key] || 0) + 1; } return out; },
    async open(route = '/') {
      await page.goto(`http://127.0.0.1:${port}${route}`);
      // Modules load in real time (Vite); advance virtual time slowly until the screen is ready.
      for (let i = 0; i < 80; i++) {
        await page.clock.runFor(250); await page.waitForTimeout(150);
        const ready = await page.evaluate(() => !document.body.innerText.includes('Loading') && document.querySelector('main') !== null).catch(() => false);
        if (ready && i > 10) break;
      }
      await settle(10000);
    },
    async hide() { await page.evaluate(() => { window.__setHidden(true); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('blur')); }); await page.waitForTimeout(20); },
    async show(ios = false) { await page.evaluate(ios => { window.__setHidden(false); if (ios) document.dispatchEvent(new Event('resume')); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); }, ios); await page.waitForTimeout(20); },
    async offline() { state.offline = true; await page.evaluate(() => window.dispatchEvent(new Event('offline'))); },
    async online() { state.offline = false; await page.evaluate(() => window.dispatchEvent(new Event('online'))); },
    async close() { await context.close(); } };
}

// ---------- scenarios ----------
const scenarios = {
  async open_home(browser) { const d = await device(browser); const errors=[]; d.page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))}); d.page.on('pageerror',e=>errors.push(String(e).slice(0,200))); d.phase('open'); await d.open('/'); if(process.env.PROBE){console.log(JSON.stringify(d.breakdown('open')));console.log((await d.page.innerText('body')).slice(0,400));console.log(errors.slice(0,8).join('\n'));} const r = { requests: d.count('open'), channels: d.state.joins.length, breakdown: d.breakdown('open') }; await d.close(); return r; },
  async home_visible_10min(browser) { const d = await device(browser); await d.open('/'); d.phase('idle'); await d.settle(10 * MIN); const r = { requests: d.count('idle'), breakdown: d.breakdown('idle'), joins: d.state.joins.filter(j => j.phase === 'idle').length }; await d.close(); return r; },
  async home_visible_60min(browser) { const d = await device(browser); await d.open('/'); d.phase('idle'); await d.settle(60 * MIN); const r = { requests: d.count('idle'), breakdown: d.breakdown('idle'), joins: d.state.joins.filter(j => j.phase === 'idle').length, window35dReads: d.state.log.filter(e => e.phase === 'idle' && e.name === 'GET sleep').length }; await d.close(); return r; },
  async home_hidden_60min(browser) { const d = await device(browser); await d.open('/'); await d.hide(); d.phase('hidden'); await d.settle(60 * MIN); const r = { requests: d.count('hidden'), breakdown: d.breakdown('hidden') }; await d.close(); return r; },
  async resume_web_after_60min(browser) { const d = await device(browser); await d.open('/'); await d.hide(); await d.settle(60 * MIN); d.phase('resume'); await d.show(false); await d.settle(15000); const r = { requests: d.count('resume'), breakdown: d.breakdown('resume') }; await d.close(); return r; },
  async resume_ios_after_60min(browser) { const d = await device(browser); await d.open('/'); await d.hide(); await d.settle(60 * MIN); d.phase('resume'); await d.show(true); await d.settle(15000); const r = { requests: d.count('resume'), breakdown: d.breakdown('resume') }; await d.close(); return r; },
  async resume_ios_after_1min(browser) { const d = await device(browser); await d.open('/'); await d.hide(); await d.settle(MIN); d.phase('resume'); await d.show(true); await d.settle(15000); const r = { requests: d.count('resume'), breakdown: d.breakdown('resume') }; await d.close(); return r; },
  async remote_sleep_start(browser) {
    const d = await device(browser); await d.open('/'); d.phase('remote');
    const row = { id: '58888888-0000-4000-8000-000000000000', baby_id: BABY, starttime: new Date(T0 + 10 * 1000).toISOString(), endtime: null, durationminutes: null, rate: null, sleep_type: 'nap', note: null, deleted_at: null, created_at: new Date(T0).toISOString(), updated_at: new Date(T0).toISOString(), created_by_user_id: USER, updated_by_user_id: USER };
    d.tables.sleep.push(row); await d.push('sleep', row, 'INSERT'); await d.settle(10000);
    const r = { requests: d.count('remote'), breakdown: d.breakdown('remote') }; await d.close(); return r;
  },
  async insights_10min(browser) { const d = await device(browser); d.phase('open'); await d.open('/log/insights'); const opened = d.count('open'); d.phase('idle'); await d.settle(10 * MIN);
    const r = { openRequests: opened, requests: d.count('idle'), breakdown: d.breakdown('idle'), joins: d.state.joins.filter(j => j.phase === 'idle').length, leaves: d.state.leaves.filter(j => j.phase === 'idle').length }; await d.close(); return r; },
  async reconnect_after_2min_offline(browser) { const d = await device(browser); await d.open('/'); await d.offline(); d.phase('offline'); await d.settle(2 * MIN); d.phase('reconnect'); await d.online(); await d.settle(15000);
    const r = { requests: d.count('reconnect'), breakdown: d.breakdown('reconnect'), attemptsWhileOffline: d.count('offline') }; await d.close(); return r; },
  async free_locked_home_10min(browser) { const d = await device(browser, { tier: 'free', enforced: true }); d.phase('open'); await d.open('/'); const opened = d.count('open'); d.phase('idle'); await d.settle(10 * MIN);
    const r = { openRequests: opened, requests: d.count('idle'), breakdown: d.breakdown('idle'),
      premiumOnly: d.state.log.filter(e => /prediction_outcomes|prediction_pilot|prediction_observations/.test(e.name)).length }; await d.close(); return r; },
  async free_locked_home_60min(browser) { const d = await device(browser, { tier: 'free', enforced: true }); d.phase('open'); await d.open('/'); d.phase('idle'); await d.settle(60 * MIN);
    const r = { requests: d.count('idle'), breakdown: d.breakdown('idle') }; await d.close(); return r; },
  async realtime_channels(browser) { const d = await device(browser); await d.open('/'); const open = d.state.open.size;
    const r = { openChannels: open, topics: [...d.state.open.values()].map(c => c.bindings.map(b => b.table).join('+')) }; await d.close(); return r; },
};

(async () => {
  const vite = await startVite();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SLEEPY_CHROMIUM_PATH || undefined });
  const results = {};
  try {
    for (const [name, run] of Object.entries(scenarios)) {
      if (only.length && !only.includes(name)) continue;
      try { results[name] = await run(browser); }
      catch (error) { results[name] = { error: String(error.message || error).slice(0, 300) }; }
      console.log(name, JSON.stringify({ ...results[name], breakdown: undefined }));
    }
  } finally { await browser.close(); vite.kill(); }
  const out = arg('--json'); if (out) fs.writeFileSync(out, JSON.stringify({ root, rpcInstalled, results }, null, 2));
})().catch(error => { console.error(error); process.exit(1); });
