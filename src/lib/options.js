export function positiveNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

export function optionRows(payload) {
  const rows = Array.isArray(payload) ? payload : payload?.instrumentOptMarketWatch
  return Array.isArray(rows) ? rows : []
}

export function normalizeOptionRow(row) {
  const spot = positiveNumber(row?.pDrCotVal_UA, positiveNumber(row?.pClosing_UA))
  return {
    ...row,
    spot,
    strike: positiveNumber(row?.strikePrice),
    contractSize: positiveNumber(row?.contractSize, 1000),
    days: positiveNumber(row?.remainedDay),
    underlying: String(row?.lval30_UA || '').trim(),
    underlyingCode: String(row?.uaInsCode || ''),
    callSymbol: String(row?.lVal18AFC_C || '').trim(),
    putSymbol: String(row?.lVal18AFC_P || '').trim(),
    callAsk: positiveNumber(row?.pMeOf_C),
    callBid: positiveNumber(row?.pMeDem_C),
    putAsk: positiveNumber(row?.pMeOf_P),
    putBid: positiveNumber(row?.pMeDem_P),
    callAskDepth: positiveNumber(row?.qTitMeOf_C),
    callBidDepth: positiveNumber(row?.qTitMeDem_C),
    putAskDepth: positiveNumber(row?.qTitMeOf_P),
    putBidDepth: positiveNumber(row?.qTitMeDem_P),
    callTradedValue: positiveNumber(row?.qTotCap_C),
    putTradedValue: positiveNumber(row?.qTotCap_P),
    callTradedContracts: positiveNumber(row?.qTotTran5J_C),
    putTradedContracts: positiveNumber(row?.qTotTran5J_P),
    callTrades: positiveNumber(row?.zTotTran_C),
    putTrades: positiveNumber(row?.zTotTran_P),
    callOpenInterest: positiveNumber(row?.oP_C),
    putOpenInterest: positiveNumber(row?.oP_P),
  }
}

export function normalizeOptionRows(payloads) {
  const seen = new Set()
  return (Array.isArray(payloads) ? payloads : [payloads])
    .flatMap(optionRows)
    .map(normalizeOptionRow)
    .filter((row) => row.underlying && row.spot > 0 && row.strike > 0 && row.days > 0)
    .filter((row) => {
      const key = `${row.callSymbol}|${row.putSymbol}|${row.endDate || ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

export function spreadPercent(bid, ask) {
  const safeBid = positiveNumber(bid)
  const safeAsk = positiveNumber(ask)
  if (!safeBid || !safeAsk || safeAsk < safeBid) return null
  return (safeAsk - safeBid) / ((safeAsk + safeBid) / 2)
}

export function liquidityInfo(bid, ask, depth = 0) {
  const spread = spreadPercent(bid, ask)
  if (spread === null) return { label: 'سفارش یک‌طرفه', tone: 'low', spread: null }
  if (spread <= 0.03 && positiveNumber(depth) >= 10) return { label: 'نقدشوندگی بهتر', tone: 'high', spread }
  if (spread <= 0.08) return { label: 'نقدشوندگی متوسط', tone: 'medium', spread }
  return { label: 'فاصله سفارش زیاد', tone: 'low', spread }
}

function erf(value) {
  const sign = value < 0 ? -1 : 1
  const x = Math.abs(value)
  const a1 = 0.254829592
  const a2 = -0.284496736
  const a3 = 1.421413741
  const a4 = -1.453152027
  const a5 = 1.061405429
  const p = 0.3275911
  const t = 1 / (1 + p * x)
  const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x)
  return sign * y
}

export function normalCdf(value) {
  return 0.5 * (1 + erf(value / Math.sqrt(2)))
}

export function intrinsicValue(type, spot, strike) {
  return type === 'put' ? Math.max(strike - spot, 0) : Math.max(spot - strike, 0)
}

export function blackScholesPrice(type, spot, strike, years, rate, volatility, dividendYield = 0) {
  if (![spot, strike, years, volatility].every((value) => Number.isFinite(value) && value > 0)) return 0
  const sqrtT = Math.sqrt(years)
  const d1 = (Math.log(spot / strike) + (rate - dividendYield + (volatility ** 2) / 2) * years) / (volatility * sqrtT)
  const d2 = d1 - volatility * sqrtT
  const discountedSpot = spot * Math.exp(-dividendYield * years)
  const discountedStrike = strike * Math.exp(-rate * years)
  if (type === 'put') return discountedStrike * normalCdf(-d2) - discountedSpot * normalCdf(-d1)
  return discountedSpot * normalCdf(d1) - discountedStrike * normalCdf(d2)
}

export function impliedVolatility(type, marketPrice, spot, strike, years, rate, dividendYield = 0) {
  if (![marketPrice, spot, strike, years].every((value) => Number.isFinite(value) && value > 0)) return null
  const floor = intrinsicValue(type, spot, strike)
  if (marketPrice < floor * 0.97) return null
  let low = 0.01
  let high = 4
  const highPrice = blackScholesPrice(type, spot, strike, years, rate, high, dividendYield)
  if (marketPrice > highPrice) return null
  for (let index = 0; index < 70; index += 1) {
    const mid = (low + high) / 2
    const price = blackScholesPrice(type, spot, strike, years, rate, mid, dividendYield)
    if (price > marketPrice) high = mid
    else low = mid
  }
  return (low + high) / 2
}

export function probabilityBeyond(threshold, spot, days, rate, volatility, direction = 'above') {
  const years = days / 365
  if (![threshold, spot, years, volatility].every((value) => Number.isFinite(value) && value > 0)) return null
  const z = (Math.log(spot / threshold) + (rate - (volatility ** 2) / 2) * years) / (volatility * Math.sqrt(years))
  const above = normalCdf(z)
  return direction === 'below' ? 1 - above : above
}

export function moneyness(type, spot, strike, atmBand = 0.02) {
  const distance = strike / spot - 1
  if (Math.abs(distance) <= atmBand) return { code: 'ATM', label: 'روی پول' }
  const inTheMoney = type === 'put' ? strike > spot : strike < spot
  return inTheMoney ? { code: 'ITM', label: 'داخل پول' } : { code: 'OTM', label: 'خارج پول' }
}

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b)
  if (!sorted.length) return null
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export function enrichOptionAnalytics(rows, rate = 0.3) {
  const initial = rows.map((row) => {
    const years = row.days / 365
    const callMid = row.callBid && row.callAsk ? (row.callBid + row.callAsk) / 2 : row.callAsk || row.callBid
    const putMid = row.putBid && row.putAsk ? (row.putBid + row.putAsk) / 2 : row.putAsk || row.putBid
    return {
      ...row,
      callIv: impliedVolatility('call', callMid, row.spot, row.strike, years, rate),
      putIv: impliedVolatility('put', putMid, row.spot, row.strike, years, rate),
    }
  })
  const surfaces = new Map()
  initial.forEach((row) => {
    for (const type of ['call', 'put']) {
      const key = `${row.underlyingCode}|${row.endDate}|${type}`
      const value = type === 'call' ? row.callIv : row.putIv
      if (!Number.isFinite(value) || value < 0.05 || value > 2.5) continue
      const values = surfaces.get(key) || []
      values.push(value)
      surfaces.set(key, values)
    }
  })
  return initial.map((row) => {
    const years = row.days / 365
    const callReferenceVol = median(surfaces.get(`${row.underlyingCode}|${row.endDate}|call`) || []) || row.callIv || 0.5
    const putReferenceVol = median(surfaces.get(`${row.underlyingCode}|${row.endDate}|put`) || []) || row.putIv || 0.5
    return {
      ...row,
      callReferenceVol,
      putReferenceVol,
      callTheoretical: blackScholesPrice('call', row.spot, row.strike, years, rate, callReferenceVol),
      putTheoretical: blackScholesPrice('put', row.spot, row.strike, years, rate, putReferenceVol),
    }
  })
}

export function optionDecisionMetrics(row, mode, move = 10, rate = 0.3) {
  const isPut = mode === 'put'
  const type = isPut ? 'put' : 'call'
  const ask = isPut ? row.putAsk : row.callAsk
  const bid = isPut ? row.putBid : row.callBid
  const depth = isPut ? row.putAskDepth : row.callAskDepth
  const iv = (isPut ? row.putIv : row.callIv) || (isPut ? row.putReferenceVol : row.callReferenceVol) || 0.5
  const theoretical = isPut ? row.putTheoretical : row.callTheoretical
  const intrinsic = intrinsicValue(type, row.spot, row.strike)
  const timeValue = Math.max(ask - intrinsic, 0)
  const breakeven = isPut ? row.strike - ask : row.strike + ask
  const targetSpot = row.spot * (1 + (isPut ? -move : move) / 100)
  const unitProfit = (isPut ? Math.max(row.strike - targetSpot, 0) : Math.max(targetSpot - row.strike, 0)) - ask
  const scenarioReturn = ask ? unitProfit / ask : -1
  const profitProbability = probabilityBeyond(breakeven, row.spot, row.days, rate, iv, isPut ? 'below' : 'above')
  const info = liquidityInfo(bid, ask, depth)
  const liquidityScore = info.tone === 'high' ? 1 : info.tone === 'medium' ? 0.55 : 0.15
  const returnScore = Math.max(0, Math.min(1, (scenarioReturn + 0.5) / 2.5))
  const balanceScore = (profitProbability || 0) * 0.55 + returnScore * 0.3 + liquidityScore * 0.15
  return {
    type,
    ask,
    bid,
    depth,
    intrinsic,
    timeValue,
    theoretical,
    iv,
    breakeven,
    profitProbability,
    scenarioReturn,
    balanceScore,
    premiumToSpot: ask / row.spot,
    bestLineValue: ask * depth * row.contractSize,
    moneyness: moneyness(type, row.spot, row.strike),
  }
}

export function longCallMetrics(row, contracts = 1, targetSpot = row.spot * 1.1) {
  const count = Math.max(1, Math.floor(positiveNumber(contracts, 1)))
  const cost = row.callAsk * row.contractSize * count
  const profit = Math.max(targetSpot - row.strike, 0) * row.contractSize * count - cost
  return {
    contracts: count,
    cost,
    maxLoss: cost,
    breakeven: row.strike + row.callAsk,
    breakevenMove: (row.strike + row.callAsk) / row.spot - 1,
    targetSpot,
    profit,
    returnOnPremium: cost ? profit / cost : 0,
  }
}

export function longPutMetrics(row, contracts = 1, targetSpot = row.spot * 0.9) {
  const count = Math.max(1, Math.floor(positiveNumber(contracts, 1)))
  const cost = row.putAsk * row.contractSize * count
  const profit = Math.max(row.strike - targetSpot, 0) * row.contractSize * count - cost
  return {
    contracts: count,
    cost,
    maxLoss: cost,
    maxProfit: Math.max(row.strike * row.contractSize * count - cost, 0),
    breakeven: row.strike - row.putAsk,
    breakevenMove: (row.strike - row.putAsk) / row.spot - 1,
    targetSpot,
    profit,
    returnOnPremium: cost ? profit / cost : 0,
  }
}

export function coveredCallMetrics(row, ownedUnits = row.contractSize, targetSpot = row.spot) {
  const units = Math.max(0, Math.floor(positiveNumber(ownedUnits)))
  const contracts = Math.floor(units / row.contractSize)
  const coveredUnits = contracts * row.contractSize
  const credit = row.callBid * coveredUnits
  const coveredProfit = (Math.min(targetSpot, row.strike) - row.spot + row.callBid) * coveredUnits
  const holdProfit = (targetSpot - row.spot) * coveredUnits
  return {
    contracts,
    coveredUnits,
    uncoveredUnits: Math.max(0, units - coveredUnits),
    credit,
    breakeven: row.spot - row.callBid,
    downsideBuffer: row.callBid / row.spot,
    effectiveSale: row.strike + row.callBid,
    maxProfit: (row.strike - row.spot + row.callBid) * coveredUnits,
    maxReturn: (row.strike - row.spot + row.callBid) / row.spot,
    ytm: row.days > 0 && row.strike + row.callBid > 0
      ? ((row.strike + row.callBid) / row.spot) ** (365 / row.days) - 1
      : 0,
    premiumToSpot: row.callBid / row.spot,
    bestLineValue: row.callBid * row.callBidDepth * row.contractSize,
    targetSpot,
    coveredProfit,
    holdProfit,
  }
}

export function optionCandidates(rows, mode, underlyingCode, limit = 8) {
  const candidates = rows.filter((row) => {
    if (row.underlyingCode !== underlyingCode || row.days > 365) return false
    if (mode === 'call') return row.callAsk > 0 && row.callAskDepth > 0
    if (mode === 'put') return row.putAsk > 0 && row.putAskDepth > 0
    return row.callBid > 0 && row.callBidDepth > 0
  })
  return candidates
    .sort((a, b) => {
      const aDistance = Math.abs(a.strike / a.spot - 1)
      const bDistance = Math.abs(b.strike / b.spot - 1)
      return (aDistance + a.days / 2000) - (bDistance + b.days / 2000)
    })
    .slice(0, limit)
}
