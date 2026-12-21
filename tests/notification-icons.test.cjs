/* Local icon contracts; no notifications delivered, credentials or external APIs. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const ts = require('typescript');

// Decode the un-interlaced 8-bit RGB/RGBA PNG assets to test actual alpha/color,
// rather than accepting a correctly named opaque square as a notification badge.
function png(file) {
  const b = Buffer.isBuffer(file) ? file : fs.readFileSync(file), data = [];
  const width = b.readUInt32BE(16), height = b.readUInt32BE(20);
  assert.equal(b[24], 8); assert.equal(b[28], 0);
  const channels = b[25] === 6 ? 4 : b[25] === 2 ? 3 : 0;
  assert.ok(channels, 'RGB or RGBA PNG expected');
  for (let offset = 8; offset < b.length;) {
    const length = b.readUInt32BE(offset);
    if (b.toString('ascii', offset + 4, offset + 8) === 'IDAT') data.push(b.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(data)), stride = width * channels;
  const pixels = Buffer.alloc(stride * height); let n = 0;
  const paeth = (a, b, c) => { const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c); return x <= y && x <= z ? a : y <= z ? b : c; };
  for (let y = 0; y < height; y++) {
    const filter = raw[n++];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x, a = x >= channels ? pixels[i - channels] : 0;
      const up = y ? pixels[i - stride] : 0, corner = y && x >= channels ? pixels[i - stride - channels] : 0;
      const predictor = [0, a, up, Math.floor((a + up) / 2), paeth(a, up, corner)][filter];
      assert.notEqual(predictor, undefined); pixels[i] = (raw[n++] + predictor) & 255;
    }
  }
  return { width, height, pixel: (x, y) => { const i = (y * width + x) * channels; return [...pixels.subarray(i, i + 3), channels === 4 ? pixels[i + 3] : 255]; } };
}

test('web identity is the existing fox, with opaque maskable padding and monochrome transparent badge', () => {
  for (const size of [192, 512]) {
    const p = png(`public/icons/icon-${size}.png`);
    assert.equal(p.width, size); assert.equal(p.height, size);
    let orange = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const [r, g, b, a] = p.pixel(x, y); assert.equal(a, 255);
      if (r > 120 && r > g * 1.25 && g > b * 1.2) orange++;
    }
    assert.ok(orange > size * size * .25, 'fox artwork, not the former purple moon');
  }
  const maskable = png('public/icons/icon-512-maskable.png');
  assert.deepEqual(maskable.pixel(0, 0), maskable.pixel(50, 50));
  assert.equal(maskable.pixel(0, 0)[3], 255);
  const badge = png('public/icons/badge-96.png');
  assert.equal(badge.width, 96); assert.equal(badge.height, 96);
  assert.equal(badge.pixel(0, 0)[3], 0);
  let ink = 0;
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const [r, g, b, a] = badge.pixel(x, y);
    if (a > 0) { assert.deepEqual([r, g, b], [255, 255, 255]); ink++; }
  }
  assert.ok(ink > 1000 && ink < 96 * 96 * .75, 'recognizable silhouette rather than blank/solid badge');
  const touch = png('public/icons/apple-touch-icon.png'); assert.equal(touch.width, 180); assert.equal(touch.height, 180);
  assert.match(fs.readFileSync('index.html', 'utf8'), /rel="apple-touch-icon" sizes="180x180" href="\/icons\/apple-touch-icon.png"/);
  const favicon = fs.readFileSync('public/favicon.svg', 'utf8').match(/base64,([^"]+)/)[1];
  const thumb = png(Buffer.from(favicon, 'base64'));
  assert.equal(thumb.width, 48); assert.equal(thumb.height, 48);
  assert.equal(thumb.pixel(0, 0)[3], 255);
});

test('web push uses fox badge for known legacy senders without changing content, custom icons or click behavior', async () => {
  const listeners = new Map(), shown = [], navigation = [];
  const self = { skipWaiting() {}, __WB_MANIFEST: [],
    addEventListener: (name, fn) => listeners.set(name, fn),
    registration: { showNotification: async (title, options) => shown.push({ title, options }) },
    clients: { claim: async () => {}, matchAll: async () => [{ focus: async () => navigation.push('focus'), navigate: async url => navigation.push(url) }] },
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/sw.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { exports: {}, self, require: () => ({ cleanupOutdatedCaches() {}, precacheAndRoute() {} }) });
  const push = async payload => {
    let wait; listeners.get('push')({ data: { json: () => payload }, waitUntil: p => { wait = p; } }); await wait;
    return shown.at(-1);
  };
  for (const badge of [undefined, '/icons/icon-192.png']) {
    const result = await push({ title: 'Synthetic reminder', body: 'Synthetic body', badge, url: '/log', tag: 'unchanged' });
    assert.equal(result.title, 'Synthetic reminder'); assert.equal(result.options.body, 'Synthetic body');
    assert.equal(result.options.icon, '/icons/icon-192.png'); assert.equal(result.options.badge, '/icons/badge-96.png');
    assert.equal(result.options.tag, 'unchanged'); assert.equal(result.options.data.url, '/log');
  }
  for (const icon of ['/vite.svg', '/icons/sleepy-moon-master.png', '/capacitor.svg', '/favicon.ico']) {
    const result = await push({ icon, badge: icon });
    assert.equal(result.options.icon, '/icons/icon-192.png');
    assert.equal(result.options.badge, '/icons/badge-96.png');
  }
  const custom = await push({ icon: '/feature.png', badge: '/feature-badge.png' });
  assert.equal(custom.options.icon, '/feature.png'); assert.equal(custom.options.badge, '/feature-badge.png');
  let wait, closed = false;
  listeners.get('notificationclick')({ notification: { close: () => { closed = true; }, data: { url: '/settings/family' } }, waitUntil: p => { wait = p; } });
  await wait; assert.equal(closed, true); assert.deepEqual(navigation, ['focus', '/settings/family']);
});

test('native fox assets belong to the real widget target and launch screen; sleep/microphone semantics stay separate', () => {
  const project = require('xcode').project('ios/App/App.xcodeproj/project.pbxproj'); project.parseSync();
  const objects = project.hash.project.objects;
  const resources = objects.PBXResourcesBuildPhase.A7400000000000000000001B.files;
  assert.ok(resources.includes('A78000000000000000000001'));
  assert.equal(objects.PBXBuildFile.A78000000000000000000001.fileRef, 'A78000000000000000000002');
  assert.equal(objects.PBXFileReference.A78000000000000000000002.path, 'Assets.xcassets');
  assert.ok(objects.PBXGroup.A74000000000000000000017.children.includes('A78000000000000000000002'));
  for (const [dir, width, height] of [['App', 128, 91], ['SleepyWidgets', 24, 17]]) {
    const base = `ios/App/${dir}/Assets.xcassets/SleepyFoxMark.imageset`;
    for (const item of JSON.parse(fs.readFileSync(path.join(base, 'Contents.json'), 'utf8')).images) {
      const scale = Number(item.scale[0]), p = png(path.join(base, item.filename));
      assert.equal(p.width, width * scale); assert.equal(p.height, height * scale); assert.equal(p.pixel(0, 0)[3], 0);
    }
  }
  const widget = fs.readFileSync('ios/App/SleepyWidgets/SleepLiveActivityWidget.swift', 'utf8');
  assert.match(widget, /Image\("SleepyFoxMark"\)[\s\S]*?\.renderingMode\(\.original\)/);
  assert.match(widget, /SleepyFoxMark\(size: 20\)[\s\S]*?accessibilityLabel\(Text\("sleep_activity"\)\)/);
  assert.match(widget, /Label\("likely_night_sleep", systemImage: "moon.fill"\)/);
  assert.match(widget, /"mic.fill" : "mic.slash.fill"/);
  const launch = fs.readFileSync('ios/App/App/Base.lproj/LaunchScreen.storyboard', 'utf8');
  assert.match(launch, /image="SleepyFoxMark"/); assert.doesNotMatch(launch, /image="Splash"/);
});
