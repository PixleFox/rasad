import ledger from '../../server/fund_unit_actions.json' with { type: 'json' }

export function unitAdjustmentFactor(fundId, start, end, actions = ledger.actions) {
  return actions.reduce((factor, action) => {
    if (action.fundId !== fundId || action.status !== 'confirmed' || !action.source?.startsWith('https://') ||
        !start || !end || !(start < action.effectiveDate && action.effectiveDate <= end)) return factor
    const value = Number(action.factor)
    if (!(value > 0) || !Number.isFinite(value)) throw new Error('Invalid confirmed unit adjustment')
    return factor * value
  }, 1)
}

export function suspectedUnitAction(us, ue, ns, ne) {
  if (![us, ue, ns, ne].every(v => Number.isFinite(v) && v > 0)) return false
  const u = ue / us, p = ne / ns
  return ((u >= 1.25 && p <= 0.8) || (u <= 0.8 && p >= 1.25)) && Math.abs(u * p - 1) <= 0.15
}

export function comparableRangeReturn(start, end, fundId) {
  if (!start || !end || start.returnValueSource !== end.returnValueSource || start.returnValueBasis !== end.returnValueBasis) return null
  const a = start.returnValue, b = end.returnValue
  if (!(a > 0) || !(b > 0)) return null
  if (end.returnValueBasis === 'adjusted-index') return (b / a - 1) * 100
  if (end.returnValueBasis === 'raw-price') return null
  const factor = unitAdjustmentFactor(fundId, start.returnValueDate, end.returnValueDate)
  if (factor === 1 && suspectedUnitAction(start.units, end.units, a, b)) return null
  return (b * factor / a - 1) * 100
}

// Official adjusted yesterday close bridges splits; endpoint prices alone do not.
export function adjustedMarketReturn(daily, startRow, endRow, priceField = 'pDrCotVal') {
  const a = Number(startRow?.[priceField]), b = Number(endRow?.[priceField])
  if (!(a > 0) || !(b > 0) || !(endRow.dEven > startRow.dEven)) return null
  const rows = [...new Map(daily.map(r => [r.dEven, r])).values()]
    .filter(r => r.dEven > startRow.dEven && r.dEven <= endRow.dEven).sort((a,b) => a.dEven-b.dEven)
  let chain = 1
  for (const row of rows) {
    const close = Number(row.pClosing), previous = Number(row.priceYesterday)
    if (!(close > 0) || !(previous > 0)) return null
    const ratio = close / previous
    if (ratio < 0.5 || ratio > 1.5) return null
    chain *= ratio
  }
  if (!rows.length || rows.at(-1).dEven !== endRow.dEven || !(Number(endRow.pClosing) > 0) || !(Number(startRow.pClosing) > 0)) return null
  return (chain * (b / Number(endRow.pClosing)) / (a / Number(startRow.pClosing)) - 1) * 100
}
