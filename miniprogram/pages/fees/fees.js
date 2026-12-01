const { getCurrency } = require('../../utils/currencies');
const { getRates, convert, parseAmount, formatAmount, formatRate } = require('../../utils/rate');
const { estimateFees } = require('../../utils/fees');

const FIELDS = ['amount', 'customRate', 'percent', 'fixed'];
const DASH = '—';

// A long total steps down a size instead of breaking its decimals onto their own line,
// and a missing total reads as text rather than as a stray rule at headline size.
function amountScale(text) {
  if (text === DASH) return 'is-blank';
  if (text.length > 14) return 'is-tiny';
  return text.length > 10 ? 'is-small' : '';
}

function getEstimate(data) {
  const { amount, customRate, percent, fixed, from, to, referenceRate } = data;
  const reference = parseAmount(amount) === null || referenceRate === null ? null : Number(amount) * referenceRate;
  const estimate = estimateFees(amount, customRate === '' ? referenceRate : customRate, percent, fixed);
  const diff = Number.isFinite(reference) && Number.isFinite(estimate.net) ? estimate.net - reference : null;
  const received = formatAmount(estimate.net, to);
  return {
    referenceAmount: formatAmount(reference, to),
    received, netScale: amountScale(received),
    feeAmount: formatAmount(estimate.totalFee, to),
    difference: diff === null ? '—' : (diff > 0 ? '+' : '') + formatAmount(diff, to),
    estimateError: estimate.error && !(data.loading && customRate === '') ? estimate.error : '',
    referenceCaption: referenceRate === null ? '' : '1 ' + from + ' = ' + formatRate(referenceRate) + ' ' + to,
  };
}

Page({
  data: {
    from: 'CNY', to: 'USD', amount: '100', customRate: '', percent: '', fixed: '',
    referenceRate: null, referenceCaption: '', quoteCaption: '', loading: true,
    quoteError: '', routeError: '', estimateError: '', received: DASH, netScale: 'is-blank',
    referenceAmount: DASH, feeAmount: DASH, difference: DASH, quotePlaceholder: '请输入报价',
  },

  onLoad(options = {}) {
    const from = options.from === undefined ? 'CNY' : options.from;
    const to = options.to === undefined ? 'USD' : options.to;
    if (![from, to].every(code => typeof code === 'string' && /^[A-Z]{3}$/.test(code) && getCurrency(code))) {
      this.setData({ routeError: '币种无法识别，请返回并重新选择。', loading: false });
      return;
    }
    const amount = options.amount === undefined ? '100' : options.amount;
    this.setData({ from, to, amount });
    this.loadQuote(false);
  },

  onUnload() {
    this.unloaded = true;
  },

  async loadQuote(force) {
    this.setData({ loading: true, quoteError: '' });
    try {
      const quote = await getRates({ force });
      if (this.unloaded) return;
      const { from, to } = this.data;
      const referenceRate = convert(1, from, to, quote.rates);
      const status = quote.status === 'cached' ? '缓存报价' : '参考报价';
      this.updateFields({
        referenceRate, loading: false,
        quoteCaption: status + ' · ' + (quote.updatedAt || '报价时间未知'),
        quoteError: referenceRate === null ? '暂无此币对的参考价，可手动填写兑换点报价。' : '',
        quotePlaceholder: referenceRate === null ? '请输入报价' : formatRate(referenceRate),
      });
    } catch (error) {
      if (this.unloaded) return;
      const reason = error && (error.errMsg || error.message) || error;
      console.warn('读取估算参考报价失败', this.data.from, this.data.to, reason);
      this.updateFields({
        loading: false, referenceRate: null, quoteCaption: '', quotePlaceholder: '请输入报价',
        quoteError: '参考报价获取失败，可手动填写兑换点报价。',
      });
    }
  },

  updateFields(fields) {
    this.setData({ ...fields, ...getEstimate({ ...this.data, ...fields }) });
  },

  handleInput(event) {
    const { field } = event.currentTarget.dataset;
    if (FIELDS.includes(field)) this.updateFields({ [field]: event.detail.value });
  },

  retry() {
    if (!this.data.loading) this.loadQuote(true);
  },
});
