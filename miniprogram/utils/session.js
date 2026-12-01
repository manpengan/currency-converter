const { getCurrency } = require('./currencies');

const STORAGE_KEY = 'currency_preferences_v1';
const DEFAULTS = Object.freeze({
  amount: '100',
  from: 'CNY',
  to: 'USD',
  favorites: Object.freeze(['USD', 'EUR', 'JPY', 'HKD']),
});
let session = null;

function validCode(code) {
  return typeof code === 'string' && /^[A-Z]{3}$/.test(code) && Boolean(getCurrency(code));
}

function normalizePair(previous, patch) {
  const from = validCode(patch.from) ? patch.from : previous.from;
  const to = validCode(patch.to) ? patch.to : previous.to;
  if (from !== to) return { from, to };
  if (from === previous.to) return { from, to: previous.from };
  return { from: previous.to, to };
}

function readSession() {
  let saved;
  try {
    saved = wx.getStorageSync(STORAGE_KEY);
  } catch (error) {
    console.warn('无法读取常用币与币对', error);
  }
  const preferences = saved && typeof saved === 'object' ? saved : {};
  const favorites = Array.isArray(preferences.favorites)
    ? [...new Set(preferences.favorites.filter(validCode))]
    : [...DEFAULTS.favorites];
  return { ...DEFAULTS, ...normalizePair(DEFAULTS, preferences), favorites };
}

function getSession() {
  if (!session) session = readSession();
  return { ...session, favorites: [...session.favorites] };
}

function updateSession(patch = {}) {
  const previous = getSession();
  const pair = normalizePair(previous, patch);
  const amount = typeof patch.amount === 'string' && /^\d{0,16}(?:\.\d{0,16})?$/.test(patch.amount) && patch.amount.length <= 16
    ? patch.amount : previous.amount;
  const favorites = Array.isArray(patch.favorites)
    ? [...new Set(patch.favorites.filter(validCode))] : previous.favorites;
  session = { ...pair, amount, favorites };
  if (pair.from !== previous.from || pair.to !== previous.to || Array.isArray(patch.favorites)) {
    try {
      wx.setStorageSync(STORAGE_KEY, { ...pair, favorites: [...favorites] });
    } catch (error) {
      console.warn('无法保存常用币与币对', error);
    }
  }
  return getSession();
}

function toggleFavorite(code) {
  const previous = getSession();
  if (!validCode(code)) return previous;
  const favorites = previous.favorites.includes(code)
    ? previous.favorites.filter(value => value !== code) : [...previous.favorites, code];
  return updateSession({ favorites });
}

module.exports = { getSession, updateSession, toggleFavorite };
