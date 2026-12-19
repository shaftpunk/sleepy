const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Loads one translation module (src/i18n/<code>.ts) without the app.
function resource(code) {
  const exports = {};
  if (!fs.existsSync(`src/i18n/${code}.ts`)) return {};
  const source = fs.readFileSync(`src/i18n/${code}.ts`, 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports, require: () => ({}) });
  return exports.default;
}
function core() {
  const exports = {};
  const compile = file => ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const modules = {};
  const load = file => {
    if (modules[file]) return modules[file];
    const mod = { exports: {} };
    modules[file] = mod.exports;
    vm.runInNewContext(compile(file), { exports: mod.exports, Intl, require(name) {
      if (name === 'react') return { useCallback: f => f };
      if (name === '../stores/appStore') return { useAppStore: () => 'en' };
      if (name === './types') return load('src/i18n/types.ts');
      if (name === './detect') return load('src/i18n/detect.ts');
      if (name.startsWith('./')) return { __esModule: true, default: resource(name.slice(2)) };
      throw Error('Unexpected import ' + name);
    } });
    return mod.exports;
  };
  Object.assign(exports, load('src/i18n/index.ts'));
  return exports;
}

const i18n = core();
const LANGS = [...i18n.LANGUAGES];
const flat = (node, prefix = '', out = {}) => {
  for (const [key, value] of Object.entries(node)) {
    const name = prefix ? prefix + '.' + key : key;
    if (typeof value === 'string') out[name] = value; else flat(value, name, out);
  }
  return out;
};
const english = flat(resource('en'));
const placeholders = text => [...text.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]).sort();
const pluralVars = text => [...text.matchAll(/\{(\w+), plural,/g)].map(m => m[1]).sort();
const PLURAL = /\{(\w+), plural,((?:\s*(?:=\d+|zero|one|two|few|many|other)\s*\{[^{}]*\})+)\s*\}/g;
// Strings that may legitimately read the same in every language.
const SAME_ALLOWED = /^(Sleepy|Sleepy Plus|OK|JSON|CSV|PWA|Apple|App Store|Live Activity|E-mail|Email|[\W\d·%{}#\s]*|\{\{\w+\}\}.*)$/i;

test('ten languages are registered with locales, native names and HTML language tags', () => {
  assert.deepEqual(LANGS, ['no', 'en', 'da', 'sv', 'fi', 'de', 'es', 'fr', 'it', 'pl']);
  for (const code of LANGS) {
    assert.ok(i18n.LOCALES[code] && Intl.DateTimeFormat.supportedLocalesOf(i18n.LOCALES[code]).length, code);
    assert.ok(i18n.LANGUAGE_NAMES[code], code);
    assert.equal(i18n.htmlLang(code), code === 'no' ? 'nb' : code);
  }
});

for (const code of LANGS) {
  test(`${code}: every key is translated with the same placeholders and valid plurals`, () => {
    const strings = flat(resource(code));
    assert.deepEqual(Object.keys(strings).sort(), Object.keys(english).sort(), 'key set differs from English');
    const categories = new Intl.PluralRules(i18n.LOCALES[code]).resolvedOptions().pluralCategories;
    const untranslated = [];
    for (const [key, value] of Object.entries(strings)) {
      assert.ok(value.trim(), `${key} is empty`);
      // A translation may turn a {{count}} placeholder into a plural expression (e.g. Polish), never drop or invent one.
      const vars = text => [...new Set([...placeholders(text), ...pluralVars(text)])].sort();
      assert.deepEqual(vars(value), vars(english[key]), `${key} variables`);
      for (const m of value.matchAll(PLURAL)) {
        const branches = [...m[2].matchAll(/(=\d+|zero|one|two|few|many|other)\s*\{/g)].map(b => b[1]);
        assert.ok(branches.includes('other'), `${key} plural lacks other`);
        for (const needed of categories) assert.ok(branches.includes(needed), `${key} plural lacks ${needed} for ${code}`);
      }
      // Every { must belong to a placeholder or a plural expression.
      const rest = value.replace(PLURAL, '').replace(/\{\{\w+\}\}/g, '');
      assert.ok(!/[{}]/.test(rest), `${key} has broken braces`);
      if (code !== 'en' && value === english[key] && !SAME_ALLOWED.test(value) && value.length > 3) untranslated.push(key);
    }
    // A few loanwords (e.g. "Live Activity", "Dashboard") may stay English; flag anything more.
    assert.ok(untranslated.length <= (code === 'en' ? 0 : 25), `${code} looks untranslated: ${untranslated.slice(0, 40).join(', ')}`);
  });
}

test('plural expressions pick the locale category and format the number', () => {
  const t = (lang, n) => i18n.translate(lang, 'breaks.interruptions', { count: n });
  assert.equal(t('en', 1), '1 interruption');
  assert.equal(t('en', 3), '3 interruptions');
  const polish = [1, 2, 5, 22].map(n => t('pl', n));
  assert.equal(new Set(polish.map(s => s.replace(/\d+\s*/, ''))).size >= 2, true, polish.join(' | '));
  assert.match(i18n.translate('en', 'breaks.wokeAgo', { name: 'Emma', count: 1 }), /^Emma woke up 1 minute ago\.$/);
});

test('device language is used only for fresh installs and never overrides a saved choice', () => {
  const store = (entries) => {
    const map = new Map(Object.entries(entries));
    return { getItem: k => map.has(k) ? map.get(k) : null, setItem: (k, v) => map.set(k, String(v)),
      get length() { return map.size; }, key: i => [...map.keys()][i] ?? null, map };
  };
  assert.equal(i18n.detectLanguage(['de-AT', 'en']), 'de');
  assert.equal(i18n.detectLanguage(['nn-NO']), 'no');
  assert.equal(i18n.detectLanguage(['pt-BR', 'sv-SE']), 'sv');
  assert.equal(i18n.detectLanguage(['ja-JP']), 'en');
  assert.equal(i18n.initialLanguage(store({}), ['fi-FI']), 'fi');
  assert.equal(i18n.initialLanguage(store({ sleepy_language: 'no' }), ['fi-FI']), 'no');
  assert.equal(i18n.initialLanguage(store({ sleepy_language: 'xx' }), ['fr-FR']), 'fr');
  const existing = store({ 'sb-abcdefghijklmnopqrst-auth-token': '{}' });
  assert.equal(i18n.initialLanguage(existing, ['de-DE']), 'en');
  assert.equal(existing.map.get('sleepy_language'), 'en');
});

test('native iOS strings exist for every language with the same keys', () => {
  const parse = file => Object.fromEntries([...fs.readFileSync(file, 'utf8').matchAll(/^"([^"]+)"\s*=\s*"((?:[^"\\]|\\.)*)";\s*$/gm)].map(m => [m[1], m[2]]));
  const native = code => code === 'no' ? 'nb' : code;
  const widgetEn = parse('ios/App/SleepyWidgets/en.lproj/Localizable.strings');
  const plistEn = parse('ios/App/App/en.lproj/InfoPlist.strings');
  const project = fs.readFileSync('ios/App/App.xcodeproj/project.pbxproj', 'utf8');
  for (const code of LANGS) {
    const widget = parse(`ios/App/SleepyWidgets/${native(code)}.lproj/Localizable.strings`);
    const plist = parse(`ios/App/App/${native(code)}.lproj/InfoPlist.strings`);
    assert.deepEqual(Object.keys(widget).sort(), Object.keys(widgetEn).sort(), code + ' widget keys');
    assert.deepEqual(Object.keys(plist).sort(), Object.keys(plistEn).sort(), code + ' InfoPlist keys');
    for (const value of [...Object.values(widget), ...Object.values(plist)]) assert.ok(value.trim(), code);
    assert.match(project, new RegExp(`path = ${native(code)}\\.lproj/Localizable\\.strings;`), code + ' widget strings in project');
    assert.match(project, new RegExp(`path = ${native(code)}\\.lproj/InfoPlist\\.strings;`), code + ' InfoPlist strings in project');
    assert.match(project, new RegExp(`knownRegions = \\([^)]*\\b${native(code)},`), code + ' known region');
  }
});

test('application code does not branch on English or Norwegian for text or formats', () => {
  const files = [];
  const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file); else if (/\.tsx?$/.test(entry.name)) files.push(file);
  } };
  walk('src');
  const offenders = files.filter(file => !/[\\/](i18n|admin)[\\/]|adminTraffic|Predictions|LiveActivityDiagnostics|LegalLinks|SleepProbabilityCard/.test(file))
    // History deliberately labels English days US-style ("Nov 20"); other languages use LOCALES.
    .filter(file => !/[\\/]History\.tsx$/.test(file) || /lang === "(no)" \?/.test(fs.readFileSync(file, 'utf8')))
    .filter(file => /lang(uage)? === "(no|en)" \?|\ben \? "|"nb-NO"|"en-GB"(?![^\n]*hourCycle)/.test(fs.readFileSync(file, 'utf8')));
  assert.deepEqual(offenders, []);
});
