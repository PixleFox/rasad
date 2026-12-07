import { annualizedMonthly, fundHolderIndex, holderAffiliation, relationIndex } from './b2bIntelligence.js'
import { currentAnnouncement } from './bankFixedIncome.js'

export const dailyEvents = { up: 'خرید', down: 'فروش', enter: 'ورود به فهرست', exit: 'خروج از فهرست' }

export function dailyAmountTotals(rows) {
  let positive = 0
  let negative = 0
  for (const { signedAmount } of rows) {
    if (!Number.isFinite(signedAmount)) continue
    if (signedAmount > 0) positive += signedAmount
    if (signedAmount < 0) negative += signedAmount
  }
  return { positive, negative, net: positive + negative }
}

export function dailyFundRate(fund, audit, today) {
  const announced = currentAnnouncement(audit, fund.regNo, today)
  if (announced && !announced.forecast) return { ...announced, value: announced.rate, kind: 'اعلامی', date: announced.checkedAt }
  const actual = annualizedMonthly(fund)
  return Number.isFinite(actual?.value) ? { ...actual, kind: 'ماهانه سالانه‌شده', date: fund.dataDate || actual.date } : null
}

export function dailyHolderRows(market, workspace, date, audit, today) {
  const funds = new Map(market.catalog.funds.map((fund) => [fund.code, fund]))
  const index = relationIndex(workspace)
  const managedHolders = fundHolderIndex(market.catalog, index)
  const rates = new Map()
  return market.rows.flatMap(([day, code, key, event, beforeValue, afterValue, change]) => {
    const fund = funds.get(code), actor = market.catalog.holders[key]
    if (day !== date || !Object.hasOwn(dailyEvents, event) || !fund || actor?.kind !== 'legal') return []
    if (!rates.has(code)) rates.set(code, dailyFundRate(fund, audit, today))
    const observedValue = event === 'enter' ? afterValue : event === 'exit' ? beforeValue : null
    const holdingValue = Number.isFinite(observedValue) ? observedValue : null
    const amount = (event === 'up' || event === 'down') && Number.isFinite(change) ? Math.abs(change) : null
    const magnitude = amount ?? holdingValue
    const signedAmount = magnitude == null ? null : (event === 'down' || event === 'exit' ? -magnitude : magnitude)
    return [{ date: day, key, event, fund, name: actor.name, rate: rates.get(code),
      amount, holdingValue, signedAmount,
      affiliation: holderAffiliation(actor.name, managedHolders.get(key), fund, index),
    }]
  })
}
