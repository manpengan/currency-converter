const { parseAmount, parseDecimal } = require('./rate');

function optionalFee(text) {
  return text === '' ? 0 : parseDecimal(text);
}

function estimateFees(amountText, rateText, percentText, fixedText) {
  const amount = parseAmount(amountText);
  const rate = parseAmount(rateText);
  const percent = optionalFee(percentText);
  const fixed = optionalFee(fixedText);
  if (amount === null) return { error: '请输入大于零的换出金额' };
  if (rate === null) return { error: '请输入大于零的兑换报价' };
  if (percent === null || percent > 100) return { error: '手续费率须在 0% 到 100% 之间' };
  if (fixed === null) return { error: '固定手续费须为零或正数' };
  const gross = amount * rate;
  const totalFee = gross * (percent / 100) + fixed;
  if (!Number.isFinite(gross) || !Number.isFinite(totalFee)) return { error: '金额过大，请调整输入' };
  const afterPercent = gross * ((100 - percent) / 100);
  const net = afterPercent - fixed;
  // At a break-even decimal quote, the two operands can differ by one float step.
  const tolerance = Number.EPSILON * Math.max(afterPercent, fixed);
  if (net < -tolerance) return { error: '手续费已超过兑换金额' };
  if (Math.abs(net) <= tolerance) return { gross, totalFee: gross, net: 0 };
  return { gross, totalFee, net };
}

module.exports = { estimateFees };
