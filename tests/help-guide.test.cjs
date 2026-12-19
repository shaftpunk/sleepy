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

test('the app opens the English guide until a reviewed translation is published', () => {
  const { guidePath, PUBLISHED_GUIDE_LANGUAGES } = load('src/lib/helpGuide.ts');
  assert.equal(PUBLISHED_GUIDE_LANGUAGES.length, 0);
  for (const code of ['en', 'nb', 'de', 'pl']) assert.equal(guidePath(code), '/guide/');
  assert.equal(guidePath('nb', ['nb']), '/guide/nb/');
  assert.equal(guidePath('de', ['nb']), '/guide/');
  assert.equal(guidePath('en', ['en']), '/guide/');
});

test('exactly one guide entry, on the Settings screen, using the legal-page navigation', () => {
  const uses = ['src/pages/Settings.tsx', 'src/pages/About.tsx', 'src/components/CompatibilityGate.tsx', 'src/components/SleepyPlusSettings.tsx']
    .map(file => [file, (read(file).match(/<LegalLinks[^>]*\bguide\b/g) || []).length]);
  assert.deepEqual(uses.filter(([, n]) => n).map(([file, n]) => file + ':' + n), ['src/pages/Settings.tsx:1']);
  const links = read('src/components/LegalLinks.tsx');
  assert.match(links, /settings-guide-link" href=\{base \+ guidePath\(anchor\)\} \{\.\.\.external\}/);
  assert.match(links, /<a key=\{path\}[^>]*\{\.\.\.external\}/);
});
