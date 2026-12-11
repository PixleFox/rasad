export const roles = Object.freeze({ etf:'etf', issuance:'issuance' })
export function verifiedFundClassification(fund, key, audit) {
  const record = audit[key]
  if (!record || String(fund.regNo || '') !== record.registration) return fund
  const verifiedTrade = record.trade?.source?.startsWith('https://') && roles[record.trade.value]
  const tradeMethod = verifiedTrade || fund.tradeMethod
  const verifiedPayout = record.payout?.source?.startsWith('https://') && ['payout','accumulating'].includes(record.payout.value)
  const dividendDays = !verifiedPayout ? fund.dividendDays
    : record.payout.value === 'payout' ? (Number.isFinite(record.payout.months) && record.payout.months>0 ? record.payout.months : fund.dividendDays || 1) : 0
  if (tradeMethod === fund.tradeMethod && dividendDays === fund.dividendDays) return fund
  return {...fund, tradeMethod, isETF: tradeMethod === 'etf', dividendDays}
}