const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { runInNewContext } = require('node:vm');
const currencies = require('../miniprogram/utils/currencies');
const rate = require('../miniprogram/utils/rate');

const root = path.join(__dirname, '../miniprogram');
const quote = {
  rates: { CNY: 1, USD: 0.125, EUR: 0.1, JPY: 20, HKD: 1, TWD: 4 },
  updatedAt: '2026-12-01', status: 'fresh',
};

function makeContext(getRates = async () => quote) {
  const store = new Map();
  const wx = {
    getStorageSync: (key) => store.get(key),
    setStorageSync: (key, value) => store.set(key, value),
    showToast() {},
  };
  const session = { exports: {} };
  const console = { warn() {} };
  const library = path.join(root, 'utils/session.js');
  runInNewContext(readFileSync(library, 'utf8'), {
    module: session, wx, console, require: () => currencies,
  }, { filename: library });
  const imports = {
    '../../utils/session': session.exports, '../../utils/currencies': currencies,
    '../../utils/rate': { ...rate, getRates },
  };
  return (name) => {
    const filename = path.join(root, 'pages', name, name + '.js');
    let page;
    runInNewContext(readFileSync(filename, 'utf8'), {
      Page: (definition) => { page = { ...definition, setData(patch) { this.data = { ...this.data, ...patch }; } }; },
      require: (key) => imports[key], wx, console,
    }, { filename });
    return page;
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { resolve, reject, promise };
}

test('failed refresh clears old prices, date and unit quotes on the home page', async () => {
  let online = true;
  const home = makeContext(async () => {
    if (online) return quote;
    throw new Error('offline');
  })('index');
  await home.loadRates();
  assert.equal(home.data.result, '12.50');
  online = false;
  await home.loadRates(true);
  assert.equal(home.data.status, 'error');
  assert.equal(home.data.result, '—');
  assert.equal(home.data.updatedAt, '');
  assert.equal(home.data.unitRate, '');
  assert.equal(home.data.reverseRate, '');
  assert.ok(home.data.favoriteRows.every((row) => row.value === '—'));
});

test('a missing target price stays blank while an available favorite still converts', async () => {
  const home = makeContext(async () => ({ ...quote, rates: { CNY: 1, EUR: 0.1 } }))('index');
  await home.loadRates();
  assert.equal(home.data.missingRate, true);
  assert.equal(home.data.result, '—');
  assert.equal(home.data.favoriteRows.find((item) => item.code === 'USD').value, '—');
  assert.equal(home.data.favoriteRows.find((item) => item.code === 'EUR').value, '10.00');
});

test('home and overview share the amount and currency direction in both directions', async () => {
  const page = makeContext();
  const home = page('index');
  const overview = page('overview');
  await home.loadRates();
  home.handleAmountInput({ detail: { value: '250.5' } });
  home.handleSwap();
  assert.equal(home.data.from, 'USD');
  assert.equal(home.data.to, 'CNY');
  assert.equal(home.data.result, '2,004.00');
  await overview.loadRates();
  assert.equal(overview.data.from, 'USD');
  assert.equal(overview.data.amount, '250.5');
  overview.handleAmountInput({ detail: { value: '10' } });
  overview.handlePickerSelect({ detail: { code: 'EUR' } });
  home.onShow();
  assert.equal(home.data.from, 'EUR');
  assert.equal(home.data.to, 'CNY');
  assert.equal(home.data.amount, '10');
  assert.equal(home.data.result, '100.00');
});

test('fifth favorite appears on the home page and remains selectable after a page return', async () => {
  const page = makeContext();
  const home = page('index');
  await home.loadRates();
  assert.equal(home.data.favoriteRows.length, 4);
  const overview = page('overview');
  await overview.loadRates();
  overview.togglePinned({ currentTarget: { dataset: { code: 'TWD' } } });
  home.onShow();
  assert.equal(home.data.favoriteRows.length, 5);
  const fifth = home.data.favoriteRows[4];
  assert.equal(fifth.code, 'TWD');
  assert.equal(fifth.value, '400.00');
  home.pickFavorite({ currentTarget: { dataset: { code: fifth.code } } });
  assert.equal(home.data.to, 'TWD');
  assert.equal(home.data.result, fifth.value);
  assert.equal(home.data.isPinned, true);
  home.togglePin();
  assert.equal(home.data.favoriteRows.length, 4);
  assert.equal(home.data.isPinned, false);
});

test('a late failure cannot overwrite a newer quote or a subsequently edited amount', async () => {
  const old = deferred();
  const newer = deferred();
  const requests = [old, newer];
  const home = makeContext(() => requests.shift().promise)('index');
  const loading = home.loadRates();
  const refreshing = home.loadRates(true);
  home.handleAmountInput({ detail: { value: '40' } });
  newer.resolve(quote);
  await refreshing;
  old.reject(new Error('late offline'));
  await loading;
  assert.equal(home.data.amount, '40');
  assert.equal(home.data.status, 'fresh');
  assert.equal(home.data.result, '5.00');
  assert.equal(home.data.updatedAt, quote.updatedAt);
  assert.equal(home.data.refreshing, false);
});

test('both money lines share one size step and an unavailable result reads as text', async () => {
  let online = true;
  const home = makeContext(async () => {
    if (online) return quote;
    throw new Error('offline');
  })('index');
  await home.loadRates();
  assert.equal(home.data.numberScale, '');
  assert.equal(home.data.resultBlank, false);
  home.handleAmountInput({ detail: { value: '1000000000' } });
  assert.equal(home.data.result, '125,000,000.00');
  assert.equal(home.data.numberScale, 'smaller');
  home.handleAmountInput({ detail: { value: '1000000000000' } });
  assert.equal(home.data.numberScale, 'tiny');
  online = false;
  await home.loadRates(true);
  assert.equal(home.data.result, '—');
  assert.equal(home.data.resultBlank, true);
});

test('the target currency keeps its place in the watch list and is marked there', async () => {
  const home = makeContext()('index');
  await home.loadRates();
  const codes = () => Array.from(home.data.favoriteRows, (row) => row.code);
  const marked = () => Array.from(home.data.favoriteRows).filter((row) => row.current).map((row) => row.code);
  assert.deepEqual(codes(), ['USD', 'EUR', 'JPY', 'HKD']);
  assert.deepEqual(marked(), ['USD']);
  home.pickFavorite({ currentTarget: { dataset: { code: 'JPY' } } });
  assert.deepEqual(codes(), ['USD', 'EUR', 'JPY', 'HKD']);
  assert.deepEqual(marked(), ['JPY']);
  assert.equal(home.data.result, home.data.favoriteRows[2].value);
});
