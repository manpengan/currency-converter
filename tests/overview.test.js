const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { runInNewContext } = require('node:vm');
const catalog = require('../miniprogram/utils/currencies');
const rate = require('../miniprogram/utils/rate');

const directory = path.resolve(__dirname, '../miniprogram/pages/overview');
const source = readFileSync(path.join(directory, 'overview.js'), 'utf8');
const quote = { rates: { CNY: 1, USD: 0.14, EUR: 0.13 }, updatedAt: '2026-12-01', status: 'fresh' };

function createPage(getRates) {
  let state = { from: 'CNY', to: 'USD', amount: '250.5', favorites: ['EUR'] };
  const updateSession = (patch) => {
    state = { ...state, ...patch };
    return state;
  };
  const imports = {
    '../../utils/currencies': catalog,
    '../../utils/rate': { ...rate, getRates },
    '../../utils/session': {
      getSession: () => state,
      updateSession,
      toggleFavorite: (code) => updateSession({
        favorites: state.favorites.includes(code)
          ? state.favorites.filter((item) => item !== code)
          : [...state.favorites, code],
      }),
    },
  };
  let page;
  runInNewContext(source, {
    Page: (definition) => { page = { ...definition, setData(patch) { this.data = { ...this.data, ...patch }; } }; },
    require: (name) => imports[name],
    console: { warn() {} },
  }, { filename: 'overview.js' });
  return { page, session: () => state, updateSession };
}

test('overview uses the shared amount and recalculates immediately when base changes during a refresh', async () => {
  let resolveRequest;
  const getRates = () => new Promise((resolve) => { resolveRequest = resolve; });
  const { page, session } = createPage(getRates);
  const initial = page.loadRates();
  resolveRequest(quote);
  await initial;
  assert.equal(page.data.amount, '250.5');
  assert.equal(page.data.rows[0].code, 'EUR');
  assert.equal(page.data.rows[0].converted, rate.formatAmount(250.5 * 0.13, 'EUR'));

  const refresh = page.loadRates(true);
  page.handlePickerSelect({ detail: { code: 'USD' } });
  assert.equal(page.data.from, 'USD');
  assert.equal(page.data.rows[0].converted, rate.formatAmount(250.5 / 0.14 * 0.13, 'EUR'));
  assert.equal(page.data.rows.some((row) => row.code === 'USD'), false);
  page.handleAmountInput({ detail: { value: '50' } });
  assert.equal(session().amount, '50');
  resolveRequest(quote);
  await refresh;
  assert.equal(page.data.rows[0].converted, rate.formatAmount(50 / 0.14 * 0.13, 'EUR'));
});

test('overview distinguishes unavailable prices from zero and ignores older requests that finish last', async () => {
  const requests = [];
  const { page } = createPage(() => new Promise((resolve, reject) => requests.push({ resolve, reject })));
  const old = page.loadRates();
  const recent = page.loadRates(true);
  requests[1].reject(new Error('offline'));
  await recent;
  requests[0].resolve(quote);
  await old;
  assert.ok(page.data.error);
  assert.equal(page.data.updatedAt, '');
  assert.ok(page.data.rows.every((row) => row.converted === '—'));

  const retry = page.loadRates(true);
  requests[2].resolve({ ...quote, status: 'cached', updatedAt: '' });
  await retry;
  assert.equal(page.data.error, '');
  assert.equal(page.data.status, 'cached');
  const missing = page.data.rows.find((row) => !quote.rates[row.code]);
  assert.equal(missing.converted, '—');
  assert.equal(missing.unitRate, '');
});

test('country search, pagination, and pinning work on the full list', async () => {
  const { page, session } = createPage(async () => quote);
  await page.loadRates();
  assert.equal(page.data.count, catalog.CURRENCIES.length - 1);
  assert.ok(page.data.rows.length < page.data.count);
  page.loadMore();
  assert.ok(page.data.rows.length > 24);
  page.changeSearch({ detail: { value: '法国' } });
  assert.equal(page.data.rows.length, 1);
  assert.equal(page.data.rows[0].code, 'EUR');
  page.togglePinned({ currentTarget: { dataset: { code: 'EUR' } } });
  assert.equal(page.data.rows[0].favorite, false);
  assert.deepEqual(session().favorites, []);
  page.changeSearch({ detail: { value: 'currency-does-not-exist' } });
  assert.equal(page.data.count, 0);
  page.clearSearch();
  assert.equal(page.data.count, catalog.CURRENCIES.length - 1);
});

test('starring a row leaves it where the finger found it until the list is rebuilt', async () => {
  const { page, session } = createPage(async () => quote);
  await page.loadRates();
  const before = page.data.rows.map((row) => row.code);
  const target = before[5];
  page.togglePinned({ currentTarget: { dataset: { code: target } } });
  assert.deepEqual(page.data.rows.map((row) => row.code), before);
  assert.equal(page.data.rows[5].favorite, true);
  assert.deepEqual(session().favorites, ['EUR', target]);
  page.loadMore();
  assert.deepEqual(page.data.rows.slice(0, before.length).map((row) => row.code), before);
  await page.loadRates(true);
  assert.deepEqual(Array.from(page.data.rows.slice(0, 2), (row) => row.code), ['EUR', target]);
});
