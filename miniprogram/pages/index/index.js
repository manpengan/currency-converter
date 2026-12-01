const { CURRENCIES, getCurrency } = require('../../utils/currencies');
const { getRates, parseAmount, convert, formatAmount, formatRate } = require('../../utils/rate');
const { getSession, updateSession, toggleFavorite } = require('../../utils/session');

const DASH = '—';

function displayAmount(amount, from, to, rates) {
  if (amount === null || !rates) return DASH;
  const value = convert(amount, from, to, rates);
  return value === null ? DASH : formatAmount(value, to);
}

// The two legs share one size step, so the pair never reads as big over small,
// and a long value shrinks instead of breaking its decimals onto a line of their own.
function numberScale(entered, result) {
  const width = Math.max(String(entered).length, result.length);
  if (width > 14) return 'tiny';
  return width > 10 ? 'smaller' : '';
}

function quoteView(session, rates) {
  const { from, to, favorites } = session;
  const amount = parseAmount(session.amount);
  const result = displayAmount(amount, from, to, rates);
  const unit = rates ? convert(1, from, to, rates) : null;
  const reverse = rates ? convert(1, to, from, rates) : null;
  // The target currency stays in the list and is marked, so the rows never move
  // under a tapping finger and its figure is not read as a second, unrelated one.
  const rows = favorites.filter(code => code !== from).map(code => ({
    code, name: getCurrency(code).name, current: code === to,
    value: displayAmount(amount, from, code, rates),
  }));
  return {
    ...session, result, favoriteRows: rows, isPinned: favorites.includes(to),
    fromName: getCurrency(from).name, toName: getCurrency(to).name,
    numberScale: numberScale(session.amount, result), resultBlank: result === DASH,
    unitRate: unit === null ? '' : formatRate(unit),
    reverseRate: reverse === null ? '' : formatRate(reverse),
    missingRate: Boolean(rates) && unit === null, canEstimate: amount !== null,
  };
}

Page({
  data: {
    amount: '', from: 'CNY', to: 'USD', result: DASH, favorites: [], favoriteRows: [],
    numberScale: '', resultBlank: true,
    status: 'loading', updatedAt: '', refreshing: false, showPicker: false,
    pickerTarget: 'to', pickerMode: 'currency', currencyCount: CURRENCIES.length,
  },

  onShow() {
    this.renderSession(getSession());
    this.loadRates();
  },

  onUnload() {
    this.loadTicket = (this.loadTicket || 0) + 1;
  },

  renderSession(session) {
    this.setData(quoteView(session, this.rates));
  },

  async loadRates(force = false) {
    const ticket = (this.loadTicket || 0) + 1;
    this.loadTicket = ticket;
    this.setData({ refreshing: true, status: this.rates ? this.data.status : 'loading' });
    try {
      const quote = await getRates({ force });
      if (ticket !== this.loadTicket) return;
      this.rates = quote.rates;
      this.setData({
        ...quoteView(getSession(), this.rates),
        updatedAt: quote.updatedAt, status: quote.status, refreshing: false,
      });
    } catch (error) {
      if (ticket !== this.loadTicket) return;
      console.warn('首页未能获取汇率', error);
      this.rates = null;
      this.setData({ ...quoteView(getSession(), null), status: 'error', updatedAt: '', refreshing: false });
    }
  },

  onPullDownRefresh() {
    return this.loadRates(true).finally(() => wx.stopPullDownRefresh());
  },

  retryRates() {
    if (!this.data.refreshing) this.loadRates(true);
  },

  handleAmountInput(event) {
    const session = updateSession({ amount: event.detail.value });
    this.renderSession(session);
    return session.amount;
  },

  openPicker(event) {
    const { side, mode } = event.currentTarget.dataset;
    this.setData({ pickerTarget: side === 'from' ? 'from' : 'to', pickerMode: mode || 'currency', showPicker: true });
  },

  handlePickerSelect(event) {
    const code = event.detail.code;
    if (getCurrency(code)) this.renderSession(updateSession({ [this.data.pickerTarget]: code }));
    this.closePicker();
  },

  closePicker() { this.setData({ showPicker: false }); },

  handleSwap() {
    const { from, to } = getSession();
    this.renderSession(updateSession({ from: to, to: from }));
  },

  togglePin() {
    const session = toggleFavorite(this.data.to);
    this.renderSession(session);
    wx.showToast({ title: session.favorites.includes(session.to) ? '已加入常用币' : '已移出常用币', icon: 'none' });
  },

  pickFavorite(event) {
    this.renderSession(updateSession({ to: event.currentTarget.dataset.code }));
  },

  goOverview() {
    wx.navigateTo({ url: '/pages/overview/overview' });
  },

  goFees() {
    const { from, to, amount } = getSession();
    if (parseAmount(amount) === null) return;
    wx.navigateTo({ url: '/pages/fees/fees?from=' + from + '&to=' + to + '&amount=' + encodeURIComponent(amount) });
  },
});
