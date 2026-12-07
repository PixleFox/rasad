import { holderAffiliation, fundHolderIndex, identityName, relationIndex } from './b2bIntelligence.js'
import { portfolioDisclosures } from '../data/b2bPortfolioDisclosures.js'

const dayMs = 86400000
const time = (day) => Date.parse(String(day).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'))
const direction = (from, to) => `${from}|${to}`

function indexDirections(legs) {
  const directions = new Map()
  for (const leg of legs) {
    const key = direction(leg.from, leg.to)
    if (!directions.has(key)) directions.set(key, [])
    directions.get(key).push(leg)
  }
  return directions
}

export function crossPurchaseObservations(market, workspace) {
  const index = relationIndex(workspace)
  const funds = new Map(market.catalog.funds.map((item) => [item.code, item]))
  const managedHolders = fundHolderIndex(market.catalog, index)
  const managerGroups = new Set([...funds.values()].filter((fund) => fund.manager).map((fund) => index.group(fund.manager)))
  const sponsors = new Map()
  for (const [key, actor] of Object.entries(market.catalog.holders)) {
    if (actor.kind !== 'legal') continue
    const buyer = managedHolders.get(key) || { name: actor.name }
    const from = index.group(buyer.name)
    if (managerGroups.has(from)) sponsors.set(key, { ...buyer, from, actor: actor.name })
  }
  const resolved = new Map()
  function legFor(row, holding = false) {
    const [date, code, holder, event, , value, change] = row
    const buyer = sponsors.get(holder), fund = funds.get(code)
    if (!buyer || !fund?.manager) return null
    const from = buyer.from, to = index.group(fund.manager)
    if (from === to) return null
    const key = `${holder}|${code}`
    if (!resolved.has(key)) resolved.set(key, holderAffiliation(buyer.actor, buyer, fund, index).status)
    if (resolved.get(key) !== 'unverified') return null
    return { date, amount: holding ? value : event === 'up' ? change : null, buyer, holder, fund, event, from, to }
  }
  const observed = []
  for (const row of market.rows) {
    if (row[3] !== 'up' && row[3] !== 'enter') continue
    const leg = legFor(row)
    if (leg) observed.push(leg)
  }
  const holdings = market.holdings.map((row) => legFor(row, true)).filter(Boolean)
  const positions = indexDirections(holdings)
  const mutualHoldings = []
  for (const legs of positions.values()) {
    const { from, to } = legs[0]
    if (from >= to) continue
    const reverse = positions.get(direction(to, from))
    if (!reverse) continue
    const byValue = (a, b) => (b.amount ?? -1) - (a.amount ?? -1) || b.date - a.date
    mutualHoldings.push({ first: legs.sort(byValue), second: reverse.sort(byValue) })
  }
  return {
    observed: observed.sort((a, b) => b.date - a.date || (b.amount ?? -1) - (a.amount ?? -1)),
    mutualHoldings, group: index.group, sponsors: sponsors.size,
    disclosures: portfolioDisclosures.flatMap((row) => {
      const buyer = funds.get(row.buyerCode), fund = funds.get(row.fundCode)
      if (!buyer?.manager || !fund?.manager) return []
      return [{ ...row, buyer, fund, from: index.group(buyer.manager), to: index.group(fund.manager) }]
    }),
    managers: new Set([...funds.values()].filter((fund) => fund.manager).map((fund) => identityName(fund.manager))).size,
  }
}

export function matchCrossPurchases(observed, maxDays, minimum) {
  const eligible = observed.filter((leg) => leg.event === 'up' && Number.isFinite(leg.amount) && leg.amount >= minimum)
  const directions = indexDirections(eligible)
  const matches = []
  for (const legs of directions.values()) {
    const { from, to } = legs[0]
    if (from >= to) continue
    for (const first of legs) for (const second of directions.get(direction(to, from)) || []) {
      const gap = Math.abs(time(first.date) - time(second.date)) / dayMs
      if (gap <= maxDays) matches.push({ first, second, gap, amount: Math.min(first.amount, second.amount) })
    }
  }
  const used = new Set()
  return matches.sort((a, b) => a.gap - b.gap || b.amount - a.amount).filter(({ first, second }) => {
    if (used.has(first) || used.has(second)) return false
    used.add(first)
    used.add(second)
    return true
  })
}
