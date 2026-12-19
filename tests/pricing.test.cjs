const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const mod = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/purchases/pricing.ts', 'utf8'), { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: mod });
const { annualSavingsPercent, storePrice } = mod;
const p = (price, currencyCode, priceString = String(price)) => ({ price, currencyCode, priceString });

test('annual saving comes from the two store prices in the same currency, rounded down', () => {
  assert.equal(annualSavingsPercent(p(29, 'NOK'), p(249, 'NOK')), 28); // 249 / 348 = 71.6 %
  assert.equal(annualSavingsPercent(p(2.99, 'EUR'), p(24.99, 'EUR')), 30);
  assert.equal(annualSavingsPercent(p(39, 'SEK'), p(349, 'SEK')), 25);
});

test('no saving is claimed when it cannot be stated truthfully', () => {
  assert.equal(annualSavingsPercent(p(29, 'NOK'), p(25, 'EUR')), null); // never convert currencies
  assert.equal(annualSavingsPercent(p(29, 'NOK'), p(348, 'NOK')), null); // no saving
  assert.equal(annualSavingsPercent(p(29, 'NOK'), p(400, 'NOK')), null);
  assert.equal(annualSavingsPercent(p(0, 'NOK'), p(249, 'NOK')), null);
  assert.equal(annualSavingsPercent(p(Number.NaN, 'NOK'), p(249, 'NOK')), null);
  assert.equal(annualSavingsPercent(p(29, ''), p(249, ''), null), null);
});

test('store prices are passed through unchanged; incomplete products are unavailable', () => {
  assert.deepEqual({ ...storePrice({ priceString: '29,00 kr', price: 29, currencyCode: 'NOK' }) },
    { priceString: '29,00 kr', price: 29, currencyCode: 'NOK' });
  assert.equal(storePrice(undefined), null);
  assert.equal(storePrice({ priceString: ' ', price: 29, currencyCode: 'NOK' }), null);
  const partial = storePrice({ priceString: '2,99 €' });
  assert.equal(partial.priceString, '2,99 €');
  assert.equal(annualSavingsPercent(partial, p(24.99, 'EUR')), null);
});

test('the purchase screen shows store price strings, never hardcoded prices or currencies', () => {
  const source = fs.readFileSync('src/components/SleepyPlusSettings.tsx', 'utf8');
  assert.match(source, /offering\.monthly\.priceString/);
  assert.match(source, /offering\.annual\.priceString/);
  assert.doesNotMatch(source, /\b(29|249)\b|\bNOK\b|\bkr\b|€|\$\d/);
  for (const file of fs.readdirSync('src/i18n').filter(name => /\.ts$/.test(name)))
    assert.doesNotMatch(fs.readFileSync('src/i18n/' + file, 'utf8'), /\b(29|249) ?(kr|NOK)\b|NOK ?(29|249)\b/, file);
});
