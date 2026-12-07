export const TRADE_METHOD = Object.freeze({
  ETF: 'etf',
  ISSUANCE: 'issuance',
  UNVERIFIED: 'unverified',
})

export function classifyTradeMethod(fund) {
  const sourceType = fund?.typeOfInvest
  // A real TSETMC instrument is stronger evidence than Fipiran's occasionally
  // stale issuance/redemption label (for example آبی and several new ETFs).
  if (fund?.insCode && (fund?.smallSymbolName || fund?.symbol)) return TRADE_METHOD.ETF
  if (sourceType === 'IssuanceAndCancellation') return TRADE_METHOD.ISSUANCE
  if (sourceType === 'Negotiable') return TRADE_METHOD.ETF
  if (fund?.tradeMethod === TRADE_METHOD.ETF || fund?.isETF === true) return TRADE_METHOD.ETF
  if (fund?.tradeMethod === TRADE_METHOD.ISSUANCE || fund?.isETF === false) return TRADE_METHOD.ISSUANCE
  return TRADE_METHOD.UNVERIFIED
}
