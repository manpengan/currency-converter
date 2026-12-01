const test = require('node:test');
const assert = require('node:assert/strict');
const { CURRENCIES } = require('../miniprogram/utils/currencies');
const { estimateFees } = require('../miniprogram/utils/fees');

const QUOTED = Math.floor(Date.now() / 1000) - 3600;
const NEXT = QUOTED + 86400;
const rates = Object.fromEntries(CURRENCIES.map(currency => [currency.code, 1]));
const table = { ...rates, CNY: 1, USD: 0.15, JPY: 20 };

function response(overrides = {}) {
  return {
    statusCode: 200,
    data: {
      result: 'success', base_code: 'CNY', rates: table,
      time_last_update_unix: QUOTED, time_next_update_unix: NEXT, ...overrides,
    },
  };
}

function setup(t, { initial, request } = {}) {
  const requests = [];
  let storage = initial;
  delete require.cache[require.resolve('../miniprogram/utils/rate')];
  const original = global.wx;
  global.wx = {
    getStorageSync: () => storage,
    setStorageSync(key, value) { assert.equal(key, 'exchange_rates'); storage = value; },
    request(options) {
      requests.push(options);
      if (request) request(options);
      else options.success(response());
    },
  };
  t.after(() => { if (original === undefined) delete global.wx; else global.wx = original; });
  return { api: require('../miniprogram/utils/rate'), requests, stored: () => storage };
}

test('source timestamp and expiry control cache; explicit refresh requests a new table', async t => {
  const { api, stored, requests } = setup(t);
  const quote = await api.getRates();
  assert.equal(quote.status, 'fresh');
  const local = new Date(QUOTED * 1000);
  const pad = value => String(value).padStart(2, '0');
  assert.equal(quote.updatedAt, local.getFullYear() + '-' + pad(local.getMonth() + 1) + '-' + pad(local.getDate())
    + ' ' + pad(local.getHours()) + ':' + pad(local.getMinutes()));
  assert.equal(stored().next, NEXT * 1000);
  assert.equal((await api.getRates()).rates.USD, 0.15);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://open.er-api.com/v6/latest/CNY');
  await api.getRates({ force: true });
  assert.equal(requests.length, 2);
});

test('concurrent consumers share the same request and unlock after an error', async t => {
  let pending;
  const { api, requests } = setup(t, { request: options => { pending = options; } });
  const first = api.getRates();
  const second = api.getRates({ force: true });
  assert.equal(requests.length, 1);
  pending.fail(new Error('offline'));
  await Promise.all([assert.rejects(first, /offline/), assert.rejects(second, /offline/)]);
  const third = api.getRates();
  pending.success(response());
  assert.equal((await third).rates.JPY, 20);
  assert.equal(requests.length, 2);
});

test('legacy storage with another base converts offline without presenting device time as quote time', async t => {
  const legacy = { timestamp: Date.now(), updatedAt: '2020-12-31', base: 'USD', rates: { USD: 1, CNY: 7, EUR: 0.9 } };
  const { api, requests } = setup(t, { initial: legacy, request: options => options.fail(new Error('offline')) });
  const quote = await api.getRates();
  assert.equal(requests.length, 1);
  assert.equal(quote.status, 'cached');
  assert.equal(quote.updatedAt, '');
  assert.equal(api.convert(14, 'CNY', 'USD', quote.rates), 2);
});

test('expired cache refreshes and remains available after a bad response', async t => {
  const cached = { version: 2, base: 'CNY', quoted: (QUOTED - 86400) * 1000, next: QUOTED * 1000, rates: table };
  const { api, requests } = setup(t, { initial: cached, request: options => options.success({ statusCode: 429 }) });
  assert.equal((await api.getRates()).status, 'cached');
  assert.equal(requests.length, 1);
});

test('truncated response cannot overwrite a complete saved table', async t => {
  const cached = { version: 2, base: 'CNY', quoted: QUOTED * 1000, next: NEXT * 1000, rates: table };
  const { api, stored } = setup(t, { initial: cached, request: options => options.success(response({ rates: { CNY: 1, EUR: 0.14 } })) });
  const quote = await api.getRates({ force: true });
  assert.equal(quote.status, 'cached');
  assert.equal(quote.rates.USD, 0.15);
  assert.deepEqual(stored(), cached);
});

test('incomplete cold-start table exposes missing rates as unavailable and is not persisted', async t => {
  const { api, stored } = setup(t, { request: options => options.success(response({ rates: { CNY: 1, USD: '0.15', EUR: 0.14 } })) });
  const quote = await api.getRates();
  assert.equal(api.convert(100, 'CNY', 'USD', quote.rates), null);
  assert.equal(stored(), undefined);
});

test('bad response time and corrupted cache never supply a successful quote', async t => {
  const initial = { version: 2, base: 'CNY', quoted: QUOTED, next: NEXT, rates: { CNY: 3, USD: 1 } };
  const { api } = setup(t, { initial, request: options => options.success(response({ time_last_update_unix: '123' })) });
  await assert.rejects(api.getRates(), /不完整/);
});

test('formatting follows minor units and preserves very small reference prices', t => {
  const { api } = setup(t);
  assert.equal(api.formatAmount(1234.567, 'KWD'), '1,234.567');
  assert.equal(api.formatAmount(1234.5678, 'CLF'), '1,234.5678');
  assert.equal(api.formatAmount(5678.9, 'JPY'), '5,679');
  assert.equal(api.formatAmount(12000.5, 'IDR'), '12,000.50');
  assert.equal(api.formatAmount(1.005, 'USD'), '1.01');
  assert.equal(api.formatAmount(-1.005, 'USD'), '-1.01');
  assert.equal(api.formatAmount(1.2345, 'KWD'), '1.235');
  assert.equal(api.formatAmount(-1.2345, 'KWD'), '-1.235');
  assert.equal(api.formatAmount(-0.001, 'USD'), '0.00');
  assert.equal(api.formatAmount(null, 'USD'), '—');
  assert.ok(Number(api.formatRate(0.00000001692)) > 0);
  assert.equal(api.formatRate(0), '—');
  assert.equal(api.parseAmount('.5'), 0.5);
  for (const value of ['', '-1', '0', '0x20', '10abc', Infinity, true]) assert.equal(api.parseAmount(value), null);
});

test('recipient pays percentage on gross converted funds and then a fixed fee in the same currency', () => {
  assert.deepEqual(estimateFees('100', '6.5', '2', '3'), { gross: 650, totalFee: 16, net: 634 });
  assert.deepEqual(estimateFees('100', '6.5', '', ''), { gross: 650, totalFee: 0, net: 650 });
  assert.equal(estimateFees('100', '6.5', '100', '').net, 0);
  for (const fields of [['100', '6.5', '101', '0'], ['100', '6.5', '-1', ''],
    ['100', '6.5', '100', '1'], ['100', '', '', ''], ['', '1', '0', '0']]) {
    assert.ok(estimateFees(...fields).error);
  }
});

test('decimal fees can exactly exhaust funds while true excess is rejected', () => {
  assert.deepEqual(estimateFees('1', '0.3', '10', '0.27'), { gross: 0.3, totalFee: 0.3, net: 0 });
  assert.ok(estimateFees('1', '0.3', '10', '0.270001').error);
  assert.ok(estimateFees('1', '0.3', '10', '0.269999').net > 0);
  assert.ok(estimateFees('10000000000000000', '1', '100', '0.01').error);
});
