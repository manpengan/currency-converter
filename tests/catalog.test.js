const assert = require('node:assert/strict');
const test = require('node:test');
const { COUNTRIES, CURRENCIES, getCurrency, searchCurrencies, getPickerRows } = require('../miniprogram/utils/currencies');

const codes = query => searchCurrencies(query).map(item => item.code);

test('currency catalog and active territory associations are internally consistent', () => {
  assert.ok(COUNTRIES.length > 240);
  assert.ok(CURRENCIES.length > 145);
  assert.equal(new Set(COUNTRIES.map(country => country.code)).size, COUNTRIES.length);
  assert.equal(new Set(CURRENCIES.map(currency => currency.code)).size, CURRENCIES.length);
  assert.deepEqual(CURRENCIES.slice(0, 2).map(c => c.code), ['CNY', 'USD']);
  for (const country of COUNTRIES) {
    assert.ok(country.name && country.english && country.currencies.length, country.code);
    for (const currency of country.currencies) assert.ok(getCurrency(currency), currency);
  }
  assert.ok(CURRENCIES.every(currency => Number.isInteger(currency.digits)));
  assert.equal(getCurrency('__proto__'), null);
});

test('country search handles simplified and traditional Chinese, English, aliases and codes', () => {
  for (const query of ['法国', '法國', 'France', 'FR']) assert.equal(codes(query)[0], 'EUR');
  for (const query of ['台灣', '臺灣', '台湾', 'Taiwan', 'tw']) assert.equal(codes(query)[0], 'TWD');
  for (const query of ['UK', '英國', 'United Kingdom']) assert.equal(codes(query)[0], 'GBP');
  for (const query of ['renminbi', '人民幣', 'chinese yuan', 'rmb']) assert.equal(codes(query)[0], 'CNY');
  assert.deepEqual(codes('日本'), ['JPY']);
  assert.deepEqual(codes('南极洲'), []);
  assert.deepEqual(codes('德国'), ['EUR']);
  assert.deepEqual(codes('保加利亚'), ['EUR']);
});

test('multi-tender countries offer each currency while currencies remain unique', () => {
  assert.deepEqual(codes('巴拿马').sort(), ['PAB', 'USD']);
  const rows = getPickerRows('country', 'Panama');
  assert.deepEqual(rows.map(x => x.code).sort(), ['PAB', 'USD']);
  assert.equal(new Set(rows.map(row => row.key)).size, 2);
  const euroCountries = getPickerRows('country', 'EUR');
  assert.ok(euroCountries.some(row => row.key === 'FR-EUR'));
  assert.ok(euroCountries.some(row => row.key === 'DE-EUR'));
  const displayed = codes('美元');
  assert.equal(displayed.length, new Set(displayed).size);
});

test('currency view places favorites first and preserves exact country match priority', () => {
  assert.equal(getPickerRows('currency', '', ['NOK'])[0].code, 'NOK');
  assert.equal(getPickerRows('currency', 'FR', ['CHF'])[0].code, 'EUR');
  assert.equal(getPickerRows('currency', '法国')[0].description, '法国');
  assert.deepEqual(getPickerRows('country', 'xyznotfound'), []);
});

test('country-first picker opens, pages through all territories and returns the currency code', () => {
  let definition;
  const previous = global.Component;
  try {
    global.Component = component => { definition = component; };
    require('../miniprogram/components/currency-picker/currency-picker');
  } finally {
    if (previous === undefined) delete global.Component;
    else global.Component = previous;
  }
  const events = [];
  const instance = {
    ...definition.methods,
    data: { ...definition.data, initialMode: 'country', show: true, current: 'CNY', favorites: [] },
    setData(updates) { this.data = { ...this.data, ...updates }; },
    triggerEvent(name, detail) { events.push({ name, detail }); },
  };
  definition.observers.show.call(instance, true);
  assert.equal(instance.data.mode, 'country');
  const total = getPickerRows('country', '').length;
  for (let page = 0; page < Math.ceil(total / 40); page += 1) instance.handleMore();
  assert.equal(instance.data.rows.length, total);
  instance.handleQuery({ detail: { value: 'Panama' } });
  assert.deepEqual(instance.data.rows.map(row => row.code).sort(), ['PAB', 'USD']);
  instance.handleSelect({ currentTarget: { dataset: { code: 'PAB' } } });
  assert.deepEqual(events, [{ name: 'select', detail: { code: 'PAB' } }]);
  instance.handleQuery({ detail: { value: 'aaaabbbbcccc' } });
  assert.deepEqual(instance.data.rows, []);
});

test('the browsable place list follows the currency order and leads with the issuing country', () => {
  const rows = getPickerRows('country', '');
  const at = key => rows.findIndex(row => row.key === key);
  assert.deepEqual(rows.slice(0, 2).map(row => row.key), ['CN-CNY', 'US-USD']);
  assert.ok(at('US-USD') < at('AS-USD'));
  assert.ok(at('GB-GBP') < at('AC-SHP'));
  assert.equal(new Set(rows.map(row => row.key)).size, rows.length);
});

test('only one place is marked as chosen when several of them share the currency', () => {
  const module = '../miniprogram/components/currency-picker/currency-picker';
  let definition;
  const previous = global.Component;
  try {
    global.Component = component => { definition = component; };
    delete require.cache[require.resolve(module)];
    require(module);
  } finally {
    if (previous === undefined) delete global.Component;
    else global.Component = previous;
  }
  const instance = {
    ...definition.methods,
    data: { ...definition.data, initialMode: 'country', show: true, current: 'USD', favorites: [] },
    setData(updates) { this.data = { ...this.data, ...updates }; },
    triggerEvent() {},
  };
  definition.observers.show.call(instance, true);
  assert.equal(instance.data.selectedKey, 'US-USD');
  assert.ok(instance.data.rows.filter(row => row.code === 'USD').length > 1);
  assert.equal(instance.data.rows.filter(row => row.key === instance.data.selectedKey).length, 1);
});
