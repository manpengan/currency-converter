const test = require('node:test');
const assert = require('node:assert/strict');
const modulePath = require.resolve('../miniprogram/utils/session');

function start(saved) {
  let writes = 0;
  delete require.cache[modulePath];
  global.wx = {
    getStorageSync: () => saved,
    setStorageSync(key, next) { saved = next; writes += 1; },
  };
  return { ...require(modulePath), saved: () => saved, writes: () => writes };
}

test('shared amount follows both pages without writing an amount on every keypress', () => {
  const store = start();
  assert.equal(store.updateSession({ amount: '250.50' }).amount, '250.50');
  assert.equal(store.getSession().amount, '250.50');
  assert.equal(store.updateSession({ amount: '25x' }).amount, '250.50');
  assert.equal(store.writes(), 0);
  assert.equal(store.updateSession({ amount: '' }).amount, '');
});

test('changing either side to the other swaps the pair and remembers it', () => {
  const store = start();
  assert.deepEqual([store.getSession().from, store.getSession().to], ['CNY', 'USD']);
  store.updateSession({ from: 'USD' });
  assert.equal(store.saved().to, 'CNY');
  store.updateSession({ to: 'USD' });
  assert.equal(store.saved().from, 'CNY');
  assert.equal(store.saved().to, 'USD');
  store.updateSession({ to: '__proto__' });
  assert.equal(store.getSession().to, 'USD');
});

test('favorites persist across launches and returned arrays cannot mutate session state', () => {
  let store = start({ favorites: ['USD', 'bad', 'USD', 'TWD'] });
  assert.deepEqual(store.getSession().favorites, ['USD', 'TWD']);
  store.getSession().favorites.pop();
  assert.equal(store.getSession().favorites.length, 2);
  store.toggleFavorite('EUR');
  store.toggleFavorite('USD');
  store = start(store.saved());
  assert.deepEqual(store.getSession().favorites, ['TWD', 'EUR']);
});
