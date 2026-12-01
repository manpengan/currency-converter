const { currencyRows, countryRows } = require('./country-data');

const currencyAliases = {
  CNY: ['RMB', '人民币元', 'renminbi'], USD: ['美金', '美圆', 'dollar'],
  EUR: ['欧元区', '歐元區', 'eurozone'], GBP: ['pound sterling'],
  JPY: ['日圆', '日幣', '日币', '日圓', 'yen'], KRW: ['韩币', '韓幣', '韓元'],
  HKD: ['港元', '港幣'], TWD: ['台币', '台幣', '臺幣', '新臺幣', 'NTD'],
  MOP: ['澳门币', '澳門幣'], SGD: ['新币', '新幣', '星币', '星幣'],
  MYR: ['马币', '馬幣'], IDR: ['印尼卢比', '印尼盧比'], AUD: ['澳币', '澳幣'],
};
const countryAliases = {
  CN: ['中国大陆', '中國大陸', 'PRC'], US: ['USA', 'U.S.', 'America', '美国', '美國'],
  GB: ['UK', 'U.K.', 'Britain', 'Great Britain'], TW: ['臺灣', '台湾地区', '台灣地區'],
  HK: ['香港', 'Hong Kong'], MO: ['澳门', '澳門', 'Macau', 'Macao'], AE: ['UAE'],
  KR: ['南韩', '南韓', 'South Korea'], TR: ['Turkey'], CZ: ['Czech Republic'],
};

function normalize(value) {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const folded = text.normalize ? text.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : text;
  return folded.replace(/[.’']/g, '').replace(/\s+/g, ' ');
}

function searchTerms(...fields) {
  return fields.filter(Boolean).map(normalize);
}

const COUNTRIES = countryRows.map(([code, name, traditional, english, tenders]) => ({
  code, name, english, currencies: tenders.split(' '),
  terms: searchTerms(code, name, traditional, english, ...(countryAliases[code] || [])),
}));
const CURRENCIES = currencyRows.map(([code, name, , , digits]) => ({ code, name, digits }));
const CURRENCY_MAP = Object.fromEntries(CURRENCIES.map(currency => [currency.code, currency]));

const currencyIndex = currencyRows.map(([code, name, traditional, english, , alternative], index) => ({
  code, name, english, index,
  terms: searchTerms(code, name, traditional, english, alternative, ...(currencyAliases[code] || [])),
  countries: COUNTRIES.filter(country => country.currencies.includes(code)),
}));

function getCurrency(code) {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(CURRENCY_MAP, code)
    ? CURRENCY_MAP[code] : null;
}

// Exact codes and names precede prefixes, which precede substring matches.
function rank(terms, query) {
  if (terms.includes(query)) return 0;
  if (terms.some(term => term.startsWith(query))) return 1;
  return terms.some(term => term.includes(query)) ? 2 : Infinity;
}

function countryMatches(countries, query) {
  return countries.map(country => ({ country, rank: rank(country.terms, query) }))
    .filter(match => Number.isFinite(match.rank))
    .sort((a, b) => a.rank - b.rank);
}

function currencyResults(query, favorites) {
  const search = normalize(query);
  return currencyIndex.map(currency => {
    const matches = search ? countryMatches(currency.countries, search) : [];
    const nameRank = search ? rank(currency.terms, search) : 0;
    const countryRank = matches.length ? matches[0].rank : Infinity;
    const description = countryRank <= nameRank && matches.length
      ? matches.slice(0, 3).map(match => match.country.name).join('、') : currency.english;
    return {
      key: currency.code, code: currency.code, name: currency.name, description,
      rank: Math.min(nameRank, countryRank), index: currency.index,
      favorite: favorites.includes(currency.code),
    };
  }).filter(row => Number.isFinite(row.rank))
    .sort((a, b) => a.rank - b.rank || Number(b.favorite) - Number(a.favorite) || a.index - b.index);
}

const currencyOrder = Object.fromEntries(currencyIndex.map(currency => [currency.code, currency.index]));

// Places follow the currency list's own order, and ISO 4217 builds most codes from the
// issuing country, so that country leads its own currency. The browsable list then opens
// on 中国 and 美国 rather than on whatever the ISO country codes happen to sort to first.
function countryResults(query, favorites) {
  const search = normalize(query);
  const currencies = Object.fromEntries(currencyIndex.map(currency => [
    currency.code, search ? rank(currency.terms, search) : 0,
  ]));
  const rows = COUNTRIES.reduce((all, country) => {
    const placeRank = search ? rank(country.terms, search) : 0;
    const accepted = country.currencies.map(code => ({
      key: country.code + '-' + code, code, name: country.name, index: currencyOrder[code],
      issuer: country.code === code.slice(0, 2) ? 0 : 1,
      description: getCurrency(code).name + ' · ' + country.english,
      rank: Math.min(placeRank, currencies[code]), favorite: favorites.includes(code),
    })).filter(row => Number.isFinite(row.rank));
    return all.concat(accepted);
  }, []);
  return rows.sort((a, b) => a.rank - b.rank || a.index - b.index
    || a.issuer - b.issuer || a.key.localeCompare(b.key));
}

function getPickerRows(mode, query, favorites = []) {
  const pinned = Array.isArray(favorites) ? favorites : [];
  return mode === 'country' ? countryResults(query, pinned) : currencyResults(query, pinned);
}

function searchCurrencies(query) {
  if (!normalize(query)) return CURRENCIES;
  return currencyResults(query, []).map(result => getCurrency(result.code));
}

function getCurrencyLabel(code) {
  const currency = getCurrency(code);
  return currency ? currency.code + ' ' + currency.name : code;
}

module.exports = {
  CURRENCIES, COUNTRIES, CURRENCY_MAP, getCurrency, getCurrencyLabel,
  getPickerData: () => CURRENCIES.map(currency => getCurrencyLabel(currency.code)),
  getPickerRows, searchCurrencies,
};
