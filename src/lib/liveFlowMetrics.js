function nonnegative(value) {
  if (value == null || String(value).trim() === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

export function readFundLive(payload) {
  const c = payload?.clientType
  const p = payload?.closingPriceInfo
  if (!c && !p) return null
  const close = nonnegative(p?.pClosing)
  const last = nonnegative(p?.pDrCotVal)
  const yesterday = nonnegative(p?.priceYesterday)
  const buy = nonnegative(c?.buy_I_Volume)
  const sell = nonnegative(c?.sell_I_Volume)
  const volume = nonnegative(p?.qTotTran5J)
  const turnover = nonnegative(p?.qTotCap)
  const estimate = buy != null && sell != null && close > 0 ? (buy - sell) * close : null
  const comparable = estimate != null && turnover != null &&
    Math.abs(estimate) <= turnover && (volume == null || Math.max(buy, sell) <= volume) &&
    !(turnover === 0 && Math.max(buy, sell) > 0) &&
    (!c?.dEven || !p?.dEven || String(c.dEven) === String(p.dEven))
  const change = (price) => price > 0 && yesterday > 0 ? (price / yesterday - 1) * 100 : null
  return {
    netFlow: comparable ? estimate / 1e10 : null,
    tradeValue: turnover == null ? null : turnover / 1e10,
    changeLast: change(last),
    changeClose: change(close),
    individualBuyers: nonnegative(c?.buy_CountI),
    individualSellers: nonnegative(c?.sell_CountI),
    legalBuyers: nonnegative(c?.buy_CountN),
    legalSellers: nonnegative(c?.sell_CountN),
    sessionDate: /^\d{8}$/.test(String(p?.dEven)) ? String(p.dEven) : null,
  }
}
