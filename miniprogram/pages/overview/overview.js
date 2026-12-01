const { CURRENCIES, getCurrency, searchCurrencies } = require('../../utils/currencies');
const { getRates, parseAmount, convert, formatAmount, formatRate } = require('../../utils/rate');
const { getSession, updateSession, toggleFavorite } = require('../../utils/session');

const PAGE_SIZE = 24;

function matchingCurrencies(from, search, favorites) {
  const matches = search.trim() ? searchCurrencies(search) : CURRENCIES;
  const available = matches.filter((currency) => currency.code !== from);
  const pinned = new Set(favorites);
  return [
    ...favorites.map((code) => available.find((item) => item.code === code)).filter(Boolean),
    ...available.filter((currency) => !pinned.has(currency.code)),
  ];
}

function currencyRow(currency, { amount, from, favorites }, rates) {
  const { code, name } = currency;
  const unit = rates && convert(1, from, code, rates);
  const converted = rates && amount !== null ? convert(amount, from, code, rates) : null;
  return {
    code,
    name,
    favorite: favorites.includes(code),
    converted: Number.isFinite(converted) ? formatAmount(converted, code) : '—',
    unitRate: Number.isFinite(unit) ? formatRate(unit) : '',
  };
}

Page({
  data: {
    from: '', baseName: '', amount: '', favorites: [], rows: [],
    search: '', limit: PAGE_SIZE, count: 0, showPicker: false,
    updatedAt: '', status: '', loading: true, error: '',
  },

  onShow() {
    this.loadRates();
  },

  onUnload() {
    this.requestId = (this.requestId || 0) + 1;
  },

  async onPullDownRefresh() {
    try {
      await this.loadRates(true);
    } finally {
      wx.stopPullDownRefresh();
    }
  },

  async loadRates(force = false) {
    const requestId = (this.requestId || 0) + 1;
    this.requestId = requestId;
    this.render(getSession(), { loading: true, error: '' });
    try {
      const quote = await getRates({ force });
      if (requestId !== this.requestId) return;
      this.quote = quote;
      this.render(getSession(), { loading: false });
    } catch (error) {
      if (requestId !== this.requestId) return;
      console.warn('总览加载汇率失败', error.message);
      this.quote = null;
      this.render(getSession(), { loading: false, error: '汇率暂时无法获取，请检查网络后重试。' });
    }
  },

  render(session, patch = {}) {
    const { keepOrder, ...changes } = patch;
    const { amount, from, favorites } = session;
    const { search, limit } = { ...this.data, ...changes };
    // Starring a row or paging further keeps the order it was rendered with: re-sorting
    // here would slide the row out from under the finger that just tapped it.
    if (!keepOrder || !this.matches) this.matches = matchingCurrencies(from, search, favorites);
    const values = { amount: parseAmount(amount), from, favorites };
    const rates = this.quote && this.quote.rates;
    this.setData({
      ...changes, from, amount, favorites,
      baseName: getCurrency(from).name,
      count: this.matches.length,
      rows: this.matches.slice(0, limit).map((currency) => currencyRow(currency, values, rates)),
      status: this.quote ? this.quote.status : '',
      updatedAt: this.quote ? this.quote.updatedAt : '',
    });
  },

  handleAmountInput(event) {
    this.render(updateSession({ amount: event.detail.value }));
  },

  openBasePicker() {
    this.setData({ showPicker: true });
  },

  handlePickerSelect(event) {
    if (!getCurrency(event.detail.code)) return;
    this.render(updateSession({ from: event.detail.code }), { showPicker: false });
  },

  handlePickerClose() {
    this.setData({ showPicker: false });
  },

  changeSearch(event) {
    this.render(getSession(), { search: event.detail.value, limit: PAGE_SIZE });
  },

  clearSearch() {
    this.render(getSession(), { search: '', limit: PAGE_SIZE });
  },

  togglePinned(event) {
    const { code } = event.currentTarget.dataset;
    if (getCurrency(code)) this.render(toggleFavorite(code), { keepOrder: true });
  },

  loadMore() {
    if (this.data.limit >= this.data.count) return;
    this.render(getSession(), { limit: this.data.limit + PAGE_SIZE, keepOrder: true });
  },

  onReachBottom() {
    this.loadMore();
  },

  retry() {
    this.loadRates(true);
  },
});
