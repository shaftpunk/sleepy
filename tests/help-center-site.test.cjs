const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const read = file => fs.readFileSync(file, 'utf8');

function load(file) {
  const mod = {};
  vm.runInNewContext(ts.transpileModule(read(file), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: mod });
  return mod;
}

test('the guide is web-only: never in the iOS bundle or the service-worker precache', () => {
  assert.ok(fs.existsSync('site/guide/index.html'));
  assert.ok(!fs.existsSync('public/guide'), 'public/ is copied into the native app');
  const config = read('vite.config.ts');
  assert.match(config, /mode !== "native" && existsSync\("site\/guide\/index.html"\)/);
  assert.match(config, /globIgnores: \["guide\/\*\*"\]/);
  const vercel = JSON.parse(read('vercel.json'));
  assert.deepEqual(vercel.redirects.find(r => r.source === '/guide'), { source: '/guide', destination: '/guide/', permanent: true });
});

test('the support page links to the guide in both languages', () => {
  const support = read('public/legal/support.html');
  for (const section of ['en', 'nb']) {
    const body = support.split(`<section id="${section}"`)[1].split('</section>')[0];
    assert.match(body, /<a href="\/guide\/" hreflang="en">/);
  }
});

test('the public guide keeps internal and review details out and matches the release', () => {
  const html = read('site/guide/index.html');
  const text = html.replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(text, /review account|review household|App Store Connect|research pilot|sandbox|enroll/i);
  assert.doesNotMatch(html, /supabase\.co|sb_(publishable|secret)|@(gmail|nipponsanso)\./i);
  assert.equal((html.match(/<article\b/g) || []).length, 16);
  assert.match(text, /eight hours behind and four ahead/);
  assert.match(text, /Each row runs across a 24-hour day/);
  assert.match(text, /The current app does not save or upload sound events/);
  const source = JSON.stringify(JSON.parse(read('docs/guide-source/en.json')));
  assert.doesNotMatch(source, /review account|research pilot|Sandbox test access|In build 55 the local meter/);
  for (const ref of html.matchAll(/(?:src|href)="(images\/[^"]+|[^":#/][^":#]*\.(?:css|js|pdf))"/g))
    assert.ok(fs.existsSync('site/guide/' + ref[1]), ref[1]);
});
