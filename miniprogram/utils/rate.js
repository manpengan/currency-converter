const { CURRENCIES } = require('./currencies');

const CACHE_KEY = 'exchange_rates';
const BASE = 'CNY';
const ENDPOINT = 'https://open.er-api.com/v6/latest/CNY';
const DASH = '—';
const CODE_PATTERN = /^[A-Z]{3}$/;
const DECIMAL_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
// ISO 4217 List One, published by SIX. Other supported currencies use two digits.
const NO_DECIMALS = new Set('BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(' '));
const THREE_DECIMALS = new Set('BHD IQD JOD KWD LYD OMR TND'.split(' '));
const FOUR_DECIMALS = new Set(['CLF', 'UYW']);

let inFlight = null;
let lastComplete = null;

function isPositive(number) {
  return Number.isFinite(number) && number > 0;
}

function parseDecimal(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== 'string' || !DECIMAL_PATTERN.test(value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function parseAmount(value) {
  const number = parseDecimal(value);
  return isPositive(number) ? number : null;
}

function validRates(rates, base) {
  if (!rates || typeof rates !== 'object' || Array.isArray(rates) || !CODE_PATTERN.test(base)) return null;
  if (rates[base] !== 1) return null;
  const codes = Object.keys(rates).filter(code => CODE_PATTERN.test(code) && isPositive(rates[code]));
  if (codes.length < 2) return null;
  return Object.fromEntries(codes.map(code => [code, rates[code]]));
}

function validTimes(quoted, next) {
  return Number.isSafeInteger(quoted) && quoted > 0 && quoted <= Date.now() + 300000
    && Number.isSafeInteger(next) && next > quoted && Number.isFinite(new Date(next).getTime());
}

function cachedSnapshot(raw) {
  if (!raw || typeof raw.base !== 'string') return null;
  const rates = validRates(raw.rates, raw.base);
  if (!rates) return null;
  if (raw.version === 2) {
    if (raw.base !== BASE || !validTimes(raw.quoted, raw.next)) return null;
    return { version: 2, base: BASE, quoted: raw.quoted, next: raw.next, rates };
  }
  // Older releases saved the device fetch time, not the provider quote time.
  if (raw.version !== undefined || !isPositive(raw.timestamp)) return null;
  return { base: raw.base, quoted: null, next: 0, rates };
}

function readCache() {
  try {
    return cachedSnapshot(wx.getStorageSync(CACHE_KEY));
  } catch (error) {
    console.warn('读取汇率缓存失败', error);
    return null;
  }
}

function cacheSnapshot(snapshot) {
  lastComplete = snapshot;
  try {
    wx.setStorageSync(CACHE_KEY, snapshot);
  } catch (error) {
    console.warn('保存汇率缓存失败', error);
  }
}

function decodeResponse(response) {
  const body = response && response.data;
  if (!body || response.statusCode !== 200 || body.result !== 'success' || body.base_code !== BASE) {
    throw new Error('汇率服务暂时不可用');
  }
  const rates = validRates(body.rates, BASE);
  const quoted = body.time_last_update_unix * 1000;
  const next = body.time_next_update_unix * 1000;
  if (!rates || !Number.isSafeInteger(body.time_last_update_unix)
      || !Number.isSafeInteger(body.time_next_update_unix) || !validTimes(quoted, next)) {
    throw new Error('汇率服务返回的数据不完整');
  }
  return { version: 2, base: BASE, rates, quoted, next };
}

function fetchSnapshot() {
  return new Promise((resolve, reject) => {
    wx.request({
      url: ENDPOINT,
      method: 'GET',
      timeout: 10000,
      success: resolve,
      fail: reject,
    });
  }).then(decodeResponse);
}

function formatQuoteTime(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const pad = value => String(value).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
    + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function quote(snapshot, status) {
  return { rates: snapshot.rates, updatedAt: formatQuoteTime(snapshot.quoted), status };
}

async function refreshSnapshot(cache) {
  try {
    const snapshot = await fetchSnapshot();
    // Never replace a newer, complete table with an older or truncated response.
    if (cache && cache.quoted > snapshot.quoted) return quote(cache, 'cached');
    if (CURRENCIES.every(currency => isPositive(snapshot.rates[currency.code]))) {
      cacheSnapshot(snapshot);
    } else if (cache && cache.version === 2) {
      return quote(cache, 'cached');
    }
    return quote(snapshot, snapshot.next > Date.now() ? 'fresh' : 'cached');
  } catch (error) {
    if (cache) return quote(cache, 'cached');
    throw error;
  }
}

async function getRates({ force = false } = {}) {
  if (inFlight) return inFlight;
  const cache = lastComplete || readCache();
  if (!force && cache && cache.next > Date.now()) return quote(cache, 'fresh');
  inFlight = refreshSnapshot(cache);
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

function convert(amount, from, to, rates) {
  const value = parseAmount(amount);
  if (value === null || !rates || !isPositive(rates[from]) || !isPositive(rates[to])) return null;
  if (from === to) return value;
  const result = value * (rates[to] / rates[from]);
  return isPositive(result) ? result : null;
}

// Shift the decimal representation before rounding so 1.005 displays as 1.01.
function fixedAmount(value, digits) {
  const [coefficient, exponent = '0'] = String(Math.abs(value)).split('e');
  const units = Math.round(Number(coefficient + 'e' + (Number(exponent) + digits)));
  if (!Number.isSafeInteger(units)) return value.toFixed(digits);
  const text = String(units).padStart(digits + 1, '0');
  const fixed = digits ? text.slice(0, -digits) + '.' + text.slice(-digits) : text;
  return value < 0 && units > 0 ? '-' + fixed : fixed;
}

function formatAmount(value, code) {
  if (!Number.isFinite(value)) return DASH;
  let digits = 2;
  if (NO_DECIMALS.has(code)) digits = 0;
  if (THREE_DECIMALS.has(code)) digits = 3;
  if (FOUR_DECIMALS.has(code)) digits = 4;
  if (Math.abs(value) >= 1e21) return value.toExponential(3);
  const [integer, fraction] = fixedAmount(value, digits).split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction ? grouped + '.' + fraction : grouped;
}

function formatRate(value) {
  if (!isPositive(value)) return DASH;
  if (value < 0.0001) return Number(value.toPrecision(5)).toString();
  const digits = value >= 100 ? 2 : (value >= 1 ? 4 : 6);
  return Number(value.toFixed(digits)).toString();
}

module.exports = { getRates, convert, parseAmount, parseDecimal, formatAmount, formatRate };
