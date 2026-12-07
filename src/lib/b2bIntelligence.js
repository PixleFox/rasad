import { fundHolderCodes, marketMakerHolderNames, publicAffiliations } from '../data/b2bAffiliations.js'

export function identityName(name = '') {
  return String(name ?? '').normalize('NFKC').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/أ|إ/g, 'ا')
    .replace(/^شرکت\s+/, '').replace(/[-–،,.()\s]*(?:(?:سهامی|سهام)\s*(?:عام|خاص|خ)|س\s*\.?\s*(?:خ|ع))[-–،,.()\s]*$/u, '')
    .replace(/[\p{P}\p{Cf}\s]/gu, '').trim()
}

export function relationIndex(workspace) {
  const entities = new Map(workspace.entities.map((entity) => [entity.id, entity]))
  const edges = workspace.connections.map((edge) => ({ ...edge, from: entities.get(edge.source), to: entities.get(edge.target) }))
  const adjacency = new Map()
  const stakes = new Map()
  const connect = (from, to, evidence) => {
    const a = identityName(from), b = identityName(to)
    if (!a || !b || a === b) return
    const graph = evidence.kind === 'stake' ? stakes : adjacency
    graph.set(a, [...(graph.get(a) || []), { key: b, evidence }])
    graph.set(b, [...(graph.get(b) || []), { key: a, evidence }])
  }
  publicAffiliations.forEach((edge) => connect(edge.from, edge.to, edge))
  for (const edge of edges) {
    const kind = { 'وابستگی گروهی': 'group', 'کنترل مالکیتی': 'control', 'شرکت تابعه': 'control', 'سهامداری': 'stake' }[edge.label.trim()]
    if (kind && edge.from?.kind === 'company' && edge.to?.kind === 'company') {
      connect(edge.from.name, edge.to.name, { from: edge.from.name, to: edge.to.name, kind, relationship: edge.label, private: true })
    }
  }
  const paths = new Map()
  const groupPaths = (name) => {
    const start = identityName(name)
    if (paths.has(start)) return paths.get(start)
    const result = new Map([[start, []]])
    for (const [key, path] of result) {
      for (const next of adjacency.get(key) || []) {
        if (!result.has(next.key)) result.set(next.key, [...path, next.evidence])
      }
    }
    paths.set(start, result)
    return result
  }
  const group = (name) => [...groupPaths(name).keys()].sort()[0]
  return { group, groupPaths, stakes, edges }
}

const fundKey = (name) => identityName(name).replace(/^(?:bfm|ifm)?صندوق(?:سرمایهگذاری)?/i, '')
const fundRelationLabels = ['صندوق وابسته', 'مدیریت صندوق']
const isMarketMakerName = (name) => /^(?:bfm|ifm)صندوق/i.test(name) || /^صندوق.*بازارگردان/.test(name)

const genericNameWords = new Set(`bfm ifm شرکت گروه نهاد صندوق سرمایه گذاری سرمایهگذاری سرمایه‌گذاری مالی
  بانک کارگزاری تامین مشاور مشاوره مدیریت دارایی سبد گردان سبدگردان اختصاصی بازار گردانی بازارگردان بازارگردانی
  بورس اوراق بهادار ایران ایرانیان ایرانی سهامی سهام عام خاص توسعه ملی بازنشستگی مشترک نوع درآمد ثابت
  یکم اول دوم سوم در از با به یا برای`.split(/\s+/))

function distinctiveNameWords(name) {
  const words = String(name ?? '').normalize('NFKC').replace(/\p{M}/gu, '').match(/\p{L}+/gu) || []
  return new Map(words.flatMap((word) => {
    const key = identityName(word).toLowerCase()
    return key.length >= 2 && !genericNameWords.has(key) ? [[key, word]] : []
  }))
}

function sharedHolderKeyword(name, managedHolder, fund) {
  const holderNames = new Set([name, managedHolder?.fund, managedHolder?.managerLegalName, managedHolder?.name])
  const managers = [fund.managerLegalName, fund.manager].filter(Boolean).map((manager) => ({ manager, words: distinctiveNameWords(manager) }))
  for (const holderName of holderNames) {
    const holderWords = distinctiveNameWords(holderName)
    for (const { manager, words } of managers) {
      const matchingWords = [...words].filter(([key]) => holderWords.has(key))
      if (matchingWords.length) {
        const keywords = matchingWords.map(([, word]) => `«${word}»`).join('، ')
        const chain = []
        if (holderName !== name) {
          const relationship = holderName === managedHolder.fund ? 'نام ثبت‌شده صندوق' : 'مدیر صندوق دارنده'
          chain.push({ from: name, to: holderName, relationship,
            source: managedHolder.source, url: managedHolder.url, date: managedHolder.date, private: managedHolder.private })
        }
        chain.push({ from: holderName, to: manager, relationship: `کلیدواژه مشترک ${keywords}` })
        return affiliationFromPath('keyword', chain)
      }
    }
  }
  return null
}

function marketMakerKey(name) {
  // TSETMC abbreviates صندوق سرمایه‌گذاری اختصاصی بازارگردانی as صندوق س.ا.ب.
  return identityName(String(name ?? '').trim()
    .replace(/^(?:bfm|ifm)\s*/i, '')
    .replace(/^صندوق[.\s\u200c]*/, '')
    .replace(/^(?:سرمایه[\s\u200c]*گذاری|س(?=[.\s]))[.\s\u200c]*/, '')
    .replace(/^(?:اختصاصی|ا(?=[.\s]))[.\s\u200c]*/, '')
    .replace(/^(?:بازار[\s\u200c]*گردانی?|ب(?=[.\s]))[.\s\u200c]*/, ''))
}

function marketMakerNameIndex(catalog) {
  const observed = new Map((catalog.marketMakerDirectory || []).map((fund) => [String(fund.regNo), fund]))
  const makers = new Map()
  for (const fund of catalog.marketMakers || []) {
    const current = observed.get(String(fund.regNo))
    const names = [fund.name, current?.name, ...(marketMakerHolderNames[fund.regNo] || [])]
    const record = { ...fund, name: current?.name || fund.name, sourceDate: current?.dataDate || fund.dataDate, tsetmc: Boolean(current) }
    for (const key of new Set(names.map(marketMakerKey).filter(Boolean))) {
      makers.set(key, makers.has(key) ? null : record)
    }
  }
  return makers
}

export function fundHolderIndex(catalog, index) {
  const funds = new Map(catalog.funds.map((fund) => [fund.code, fund]))
  const names = new Map()
  for (const fund of funds.values()) {
    for (const key of new Set([fundKey(fund.name), fundKey(fund.symbol)])) {
      if (key) names.set(key, names.has(key) ? null : fund)
    }
  }
  const marketMakerNames = marketMakerNameIndex(catalog)
  const matches = new Map()
  for (const [holder, actor] of Object.entries(catalog.holders)) {
    if (actor.kind !== 'legal') continue
    const key = fundKey(actor.name)
    const actorName = identityName(actor.name)
    const isFund = /^(?:bfm|ifm)?صندوق/i.test(actorName)
    const isMarketMaker = isMarketMakerName(actorName)
    const maker = isMarketMaker ? marketMakerNames.get(marketMakerKey(actor.name)) : null
    const fund = funds.get(fundHolderCodes[holder]) || maker || (isFund ? names.get(key) : null)
    if (fund?.manager) {
      matches.set(holder, { name: fund.manager, fund: fund.symbol || fund.name, code: fund.code,
        managerRegNo: fund.managerRegNo, managerLegalName: fund.managerLegalName,
        ...(fund === maker && {
          source: fund.tsetmc ? 'نام صندوق در فهرست TSETMC' : 'فهرست صندوق‌های بازارگردانی رصد',
          url: fund.tsetmc ? 'https://cdn.tsetmc.com/api/Fund/GetFunds/11' : '/funds/market-maker/',
          date: fund.sourceDate,
        }),
      })
      continue
    }
    const managers = new Set()
    for (const edge of index.edges) {
      if (!fundRelationLabels.includes(edge.label.trim())) continue
      if (edge.from?.kind === 'fund' && edge.to?.kind === 'company' && (edge.from.market_ref ? edge.from.market_ref === fund?.code : fundKey(edge.from.name) === key)) managers.add(edge.to.name)
      if (edge.to?.kind === 'fund' && edge.from?.kind === 'company' && (edge.to.market_ref ? edge.to.market_ref === fund?.code : fundKey(edge.to.name) === key)) managers.add(edge.from.name)
    }
    if (managers.size === 1) matches.set(holder, { name: [...managers][0], fund: fund?.symbol || actor.name, code: fund?.code, private: true })
  }
  return matches
}

const affiliationFromPath = (status, chain) => ({
  status, chain,
  relationship: chain.map((edge) => `${edge.from} ← ${edge.relationship} ← ${edge.to}`).join('؛ '),
})

export function fundAffiliation(holder, fund, index) {
  const buyer = identityName(holder)
  const manager = identityName(fund.manager)
  if (buyer && manager === buyer) return { status: 'internal', relationship: 'خریدار همان مدیر صندوق است' }
  for (const edge of index.edges) {
    if (!['صندوق وابسته', 'مدیریت صندوق', 'وابستگی گروهی'].includes(edge.label.trim())) continue
    const company = edge.from?.kind === 'company' ? edge.from : edge.to?.kind === 'company' ? edge.to : null
    const entity = edge.from?.kind === 'fund' ? edge.from : edge.to?.kind === 'fund' ? edge.to : null
    if (company && entity && index.groupPaths(buyer).has(identityName(company.name)) &&
        (entity.market_ref ? entity.market_ref === fund.code : [fund.symbol, fund.name].some((name) => identityName(name) === identityName(entity.name)))) {
      return affiliationFromPath('internal', [...index.groupPaths(buyer).get(identityName(company.name)), {
        from: company.name, to: fund.symbol || fund.name, relationship: [edge.label, edge.role].filter(Boolean).join(' · '), private: true,
      }])
    }
  }
  if (!buyer || !manager) return { status: 'unknown', relationship: 'مدیر یا شناسه حقوقی نامشخص' }
  const paths = index.groupPaths(buyer)
  const path = paths.get(manager)
  if (path) return affiliationFromPath(path.every((edge) => edge.kind === 'control') ? 'internal' : 'group', path)
  const managerPaths = index.groupPaths(manager)
  for (const [key, prefix] of paths) {
    for (const next of index.stakes.get(key) || []) {
      if (managerPaths.has(next.key)) {
        return affiliationFromPath('related', [...prefix, next.evidence, ...[...managerPaths.get(next.key)].reverse()])
      }
    }
  }
  return { status: 'unverified', relationship: 'در منابع ثبت‌شده، ارتباطی برای این جفت احراز نشده است.' }
}

export function holderAffiliation(name, managedHolder, fund, index) {
  const direct = fundAffiliation(name, fund, index)
  if (!['unverified', 'unknown'].includes(direct.status)) return direct
  if (!managedHolder?.name) return sharedHolderKeyword(name, managedHolder, fund) || direct
  const buyerManager = identityName(managedHolder.managerLegalName || managedHolder.name)
  const destinationManager = identityName(fund.managerLegalName || fund.manager)
  const sameManager = managedHolder.managerRegNo && fund.managerRegNo
    ? String(managedHolder.managerRegNo) === String(fund.managerRegNo)
    : buyerManager && buyerManager === destinationManager
  if (managedHolder.fund && sameManager) {
    const legalManager = managedHolder.managerLegalName || fund.managerLegalName || fund.manager
    return { ...affiliationFromPath('internal', [{
      from: managedHolder.fund, to: fund.symbol || fund.name, relationship: `مدیر مشترک: ${legalManager}`,
      source: managedHolder.source, url: managedHolder.url, date: managedHolder.date, private: managedHolder.private,
    }]), sharedManager: true }
  }
  const resolved = identityName(managedHolder.name) === identityName(fund.manager) ? direct : fundAffiliation(managedHolder.name, fund, index)
  if (!['unverified', 'unknown'].includes(resolved.status)) return resolved
  return sharedHolderKeyword(name, managedHolder, fund) || resolved
}

function annualizedReturn(fund, period) {
  const rate = fund?.returns?.[period]
  if (!Number.isFinite(rate) || rate <= -100 || !fund.returnDate) return null
  const days = period === 'monthly' ? 30 : 90
  return { value: ((1 + rate / 100) ** (365 / days) - 1) * 100, date: fund.returnDate, source: fund.returnSource }
}

export function annualizedMonthly(fund) {
  return annualizedReturn(fund, 'monthly')
}

export function realizedHoldingReturn(fund, period) {
  if (Number(fund.category ?? fund.type) === 4) {
    if (fund.isETF) return fund.marketRealizedReturns?.[period]?.annualized ?? null
    return annualizedReturn(fund, period)?.value ?? null
  }
  const rate = fund.returns?.[period]
  return Number.isFinite(rate) ? rate : null
}

export function weeklyActivity(market, target, workspace, days) {
  const cutoff = new Date(String(market.newest).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'))
  cutoff.setUTCDate(cutoff.getUTCDate() - days + 1)
  const since = Number(cutoff.toISOString().slice(0, 10).replaceAll('-', ''))
  const funds = new Map(market.catalog.funds.map((fund) => [fund.code, fund]))
  const index = relationIndex(workspace)
  const managedHolders = fundHolderIndex(market.catalog, index)
  const current = new Map()
  const targetHoldings = new Map()
  for (const row of market.holdings) {
    if (!current.has(row[2])) current.set(row[2], new Set())
    current.get(row[2]).add(row[1])
    if (row[1] === target.code && (!targetHoldings.has(row[2]) || row[0] > targetHoldings.get(row[2]).date)) {
      targetHoldings.set(row[2], { date: row[0], value: row[5], ownership: row[7] })
    }
  }
  const groups = new Map()
  for (const [day, code, key, event, , , amount] of market.rows) {
    const fund = funds.get(code), actor = market.catalog.holders[key]
    if (day < since || !fund || fund.category !== target.category || actor?.kind !== 'legal' || /^BFM/i.test(actor.name)) continue
    const id = `${code}|${key}`
    const row = groups.get(id) || { fund, key, name: actor.name, buy: 0, sell: 0, buyDays: 0, sellDays: 0, enter: 0, exit: 0, latest: 0 }
    if (event === 'up' && amount != null) { row.buy += amount; row.buyDays += 1 }
    else if (event === 'down' && amount != null) { row.sell -= amount; row.sellDays += 1 }
    else if (event === 'enter' || event === 'exit') row[event] += 1
    else continue
    row.latest = Math.max(row.latest, day)
    groups.set(id, row)
  }
  const targetRate = annualizedMonthly(target)
  const rows = [...groups.values()].map((row) => {
    const managedHolder = managedHolders.get(row.key)
    const affiliation = holderAffiliation(row.name, managedHolder, row.fund, index)
    const targetAffiliation = holderAffiliation(row.name, managedHolder, target, index)
    const rate = annualizedMonthly(row.fund)
    const gap = rate && targetRate && rate.date === targetRate.date && rate.source === targetRate.source ? targetRate.value - rate.value : null
    const breadth = current.get(row.key)?.size || 0
    const net = row.buy - row.sell
    const candidate = row.fund.code !== target.code && affiliation.status === 'unverified' && targetAffiliation.status === 'unverified' && net > 0
    return { ...row, targetHolding: targetHoldings.get(row.key) || null, affiliation, targetAffiliation, rate, gap, breadth, net, candidate }
  }).sort((a, b) => b.buy - a.buy || b.sell - a.sell || b.latest - a.latest)
  return { rows, since, targetRate }
}

export function holderProfile(market, key, workspace) {
  const actor = market.catalog.holders[key]
  if (!actor) return null
  const funds = new Map(market.catalog.funds.map((fund) => [fund.code, fund]))
  const index = relationIndex(workspace)
  const managedHolder = fundHolderIndex(market.catalog, index).get(key)
  const identity = identityName(actor.name)
  const connections = index.edges.flatMap((edge) => {
    const other = identityName(edge.from?.name) === identity ? edge.to : identityName(edge.to?.name) === identity ? edge.from : null
    return other ? [{ ...edge, other }] : []
  })
  const publicLinks = publicAffiliations.filter((edge) => [edge.from, edge.to].some((name) => identityName(name) === identity))
  const holdings = market.holdings.filter((row) => row[2] === key && funds.has(row[1])).map((row) => ({
    fund: funds.get(row[1]), date: row[0], value: row[5], ownership: row[7],
    affiliation: holderAffiliation(actor.name, managedHolder, funds.get(row[1]), index),
  })).sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
  const activity = market.rows.filter((row) => row[2] === key && funds.has(row[1]) && row[3] !== 'percent')
    .sort((a, b) => b[0] - a[0]).map((row) => ({ fund: funds.get(row[1]), date: row[0], event: row[3], value: row[6] }))
  return { actor, holdings, activity, publicLinks, connections }
}
