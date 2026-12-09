// ── Fipiran data layer ──────────────────────────────────────────────────────
// Fund snapshots are served by Rasad's API. The server persists Fipiran data,
// merges sparse reporting days, and only contacts the source when data is absent.
import { supplementalTsetmcFunds } from '../data/supplementalTsetmcFunds'
import { classifyTradeMethod, TRADE_METHOD } from './fundClassification'
import { getFundCapacityStatus } from './fundCapacity'
import { normalizeFundWebsiteUrl } from './fundWebsite'
import { buildDataCoverage } from './dataCoverage'
import { managerIdentity as splitManagerName } from './managerIdentity.js'
import { unitAdjustmentFactor, suspectedUnitAction, comparableRangeReturn, adjustedMarketReturn } from './fundUnitAdjustments.js'

export { normalizeFundWebsiteUrl } from './fundWebsite'
export { buildDataCoverage } from './dataCoverage'

// fundType numeric codes → Persian labels (derived from live data sampling)
export const FUND_TYPES = {
  4: 'درآمد ثابت',
  5: 'کالایی',
  6: 'سهامی',
  7: 'مختلط',
  11: 'بازارگردانی',
  12: 'جسورانه',
  13: 'پروژه',
  16: 'خصوصی',
  17: 'نیکوکاری',
  18: 'املاک و مستغلات',
  21: 'بخشی',
  22: 'اهرمی',
  23: 'شاخصی',
  24: 'تضمین اصل سرمایه',
  25: 'بازنشستگی',
}

// Tabs shown on the homepage "top performers" table
export const CATEGORIES = [
  { id: 6, label: 'سهامی' },
  { id: 4, label: 'درآمد ثابت' },
  { id: 7, label: 'مختلط' },
  { id: 22, label: 'اهرمی' },
  { id: 5, label: 'کالایی' },
  { id: 23, label: 'شاخصی' },
  { id: 21, label: 'بخشی' },
]

// ── Formatting helpers ───────────────────────────────────────────────────────
export const faNum = (n, opts) =>
  n !== null && n !== undefined && n !== '' && Number.isFinite(Number(n))
    ? Number(n).toLocaleString('fa-IR', opts)
    : '—'

// fundSize/netAsset are in Rial. 1 میلیارد تومان = 10^10 Rial.
export const toBillionToman = (rial) => rial / 1e10

export const fmtSize = (rial) =>
  Number.isFinite(Number(rial)) && Number(rial) > 0
    ? faNum(Math.round(toBillionToman(Number(rial))), { maximumFractionDigits: 0 })
    : '—'

export const fmtPercent = (v) =>
  Number.isFinite(v) ? faNum(v.toFixed(1)) + '٪' : '—'

// Gregorian yyyy-mm-dd → Jalali display string, e.g. "۲۱ خرداد ۱۴۰۵"
export const toJalali = (iso) => {
  try {
    return new Date(iso + 'T00:00:00').toLocaleDateString('fa-IR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    })
  } catch {
    return iso
  }
}

export const toMonthlyScheduleLabel = (iso) => {
  try {
    const day = new Date(iso + 'T00:00:00').toLocaleDateString('fa-IR', {
      day: 'numeric',
    })
    return `${day}ام هر ماه`
  } catch {
    return null
  }
}

// Local-component ISO (avoids UTC day-shift; Iran is UTC+3:30).
const toISO = (d) => {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
export const todayISO = () => toISO(new Date())
export const dateToISO = toISO

// ISO of `months` calendar-months before the given ISO date.
export const monthsBeforeISO = (iso, months = 1) => {
  const d = new Date(iso + 'T00:00:00')
  d.setMonth(d.getMonth() - months)
  return toISO(d)
}

export const shiftISO = (iso, days) => {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return toISO(d)
}

export const daysBetween = (isoA, isoB) => {
  const a = new Date(isoA + 'T00:00:00')
  const b = new Date(isoB + 'T00:00:00')
  return Math.round(Math.abs(b - a) / 86400000)
}

const isoToTseDate = (iso) => Number(String(iso || '').replaceAll('-', ''))
const tseDateToISO = (date) => {
  const value = String(date || '')
  return value.length === 8 ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : null
}

// ── Normalization ────────────────────────────────────────────────────────────
const positiveOrNull = (value) => {
  const number = Number(value)
  return value !== null && value !== undefined && value !== '' && Number.isFinite(number) && number > 0
    ? number
    : null
}

function normalize(it) {
  // صندوق‌های ضمان و گارانتی → دسته مختلط (type 7)
  const rawName = it.name || ''
  const charity = it.fundType === 17 || rawName.includes('نیکوکاری')
  const sourceInsCode = String(it.insCode || '').trim()
  const sourceRegNo = String(it.regNo || '').trim()
  const tsetmcIdentityOverride = sourceRegNo === '11316'
    ? { insCode: '60410592153141114', symbol: 'دلتا' }
    : null
  const fundType = charity
    ? 17
    : (rawName.includes('ضمان') || rawName.includes('گارانتی'))
        ? 7
        : it.fundType
  const name = cleanFundDisplayName(rawName, { ...it, type: fundType })
  const tradeMethod = classifyTradeMethod(it)
  const compAvailable = ['stock', 'bond', 'cash', 'deposit', 'other']
    .some((field) => Number(it[field]) > 0)

  const fund = {
    regNo: it.regNo,
    name,
    symbol: tsetmcIdentityOverride?.symbol || it.smallSymbolName || null,
    type: fundType,
    typeLabel: FUND_TYPES[fundType] || 'سایر',
    // صندوق‌های نیکوکاری: گاهی type آن‌ها 4/6/7 ثبت می‌شه، نه 17
    isCharity: charity,
    sizeRial: positiveOrNull(it.fundSize) ?? positiveOrNull(it.netAsset),
    manager: splitManagerName(it.manager).displayName,
    managerId: it._rasadManagerId || splitManagerName(it.manager).canonicalKey || null,
    insCode: tsetmcIdentityOverride?.insCode || it.insCode || null,
    // Number of invested units (netAsset = units × NAV), used for money-flow.
    units: positiveOrNull(it.investedUnits),
    // Same-source unit count reserved for pure subscription/redemption flow.
    flowUnits: positiveOrNull(it._rasadFlowUnits) ?? positiveOrNull(it.investedUnits),
    flowUnitsSource: it._rasadFlowUnitsSource || it._rasadUnitsSource || 'fipiran',
    flowUnitsDate: it._rasadFlowUnitsDate || it._rasadUnitsDate || it._rasadDataDate || null,
    flowNav: positiveOrNull(it._rasadFlowNav) ?? positiveOrNull(it.cancelNav),
    // NAV used as the basis for range-return computation (redemption NAV,
    // falling back to statistical/issue NAV when missing).
    navRet: positiveOrNull(it.cancelNav) ?? positiveOrNull(it.statisticalNav) ?? positiveOrNull(it.issueNav),
    // Raw NAVs (for reserve / bubble metrics)
    statNav: positiveOrNull(it.statisticalNav),
    cancelNav: positiveOrNull(it.cancelNav),
    issueNav: positiveOrNull(it.issueNav),
    oneYearReturn: it.annualEfficiency !== null && it.annualEfficiency !== undefined && it.annualEfficiency !== '' && Number.isFinite(Number(it.annualEfficiency))
      ? Number(it.annualEfficiency)
      : null,
    dailyReturn: it.dailyEfficiency !== null && it.dailyEfficiency !== undefined && Number.isFinite(Number(it.dailyEfficiency)) ? Number(it.dailyEfficiency) : null,
    weeklyReturn: it.weeklyEfficiency !== null && it.weeklyEfficiency !== undefined && Number.isFinite(Number(it.weeklyEfficiency)) ? Number(it.weeklyEfficiency) : null,
    monthlyReturn: it.monthlyEfficiency !== null && it.monthlyEfficiency !== undefined && Number.isFinite(Number(it.monthlyEfficiency)) ? Number(it.monthlyEfficiency) : null,
    quarterlyReturn: it.quarterlyEfficiency !== null && it.quarterlyEfficiency !== undefined && Number.isFinite(Number(it.quarterlyEfficiency)) ? Number(it.quarterlyEfficiency) : null,
    sixMonthReturn: it.sixMonthEfficiency !== null && it.sixMonthEfficiency !== undefined && Number.isFinite(Number(it.sixMonthEfficiency)) ? Number(it.sixMonthEfficiency) : null,
    // Classification
    tradeMethod,
    isETF: tradeMethod === TRADE_METHOD.ETF,
    // Setareh Paydar Sepehr is accumulating, regardless of the upstream payout interval.
    dividendDays: String(it.regNo).trim() === '11239' ? 0 : Number(it.dividendIntervalPeriod) || 0,
    initiationDate: it.initiationDate || null,
    // Asset composition (percentages)
    comp: {
      stock: Number(it.stock) || 0,
      bond: Number(it.bond) || 0,
      cash: Number(it.cash) || 0,
      deposit: Number(it.deposit) || 0,
      other: Number(it.other) || 0,
    },
    compAvailable,
    website: normalizeFundWebsiteUrl(it.websiteAddress),
    dataDate: it._rasadDataDate || null,
    firstSeen: it._rasadFirstSeen || null,
    lastSeen: it._rasadLastSeen || null,
    identitySource: it._rasadIdentitySource || null,
    unitsSource: it._rasadUnitsSource || null,
    unitsDate: it._rasadUnitsDate || null,
    navSource: it._rasadNavSource || null,
    navDate: it._rasadNavDate || null,
    aumSource: it._rasadAumSource || null,
    aumDate: it._rasadAumDate || null,
    returnValue: positiveOrNull(it._rasadReturnValue) ?? positiveOrNull(it.cancelNav) ?? positiveOrNull(it.statisticalNav) ?? positiveOrNull(it.issueNav),
    returnValueSource: it._rasadReturnSource || 'fipiran-nav-fallback',
    returnValueBasis: it._rasadReturnBasis || null,
    returnValueDate: it._rasadReturnDate || it._rasadDataDate || null,
    marketInstruments: Array.isArray(it._rasadMarketInstruments)
      ? it._rasadMarketInstruments.filter((item) => item?.insCode && item?.symbol)
      : [],
    capacityValid: it._rasadCapacityValid === true || it.capacityValid === true,
    fundAtCapacity: it._rasadFundAtCapacity === true || it.fundAtCapacity === true,
    issuedUnits: positiveOrNull(it._rasadIssuedUnits ?? it.issuedUnits),
    maxUnits: positiveOrNull(it._rasadMaxUnits ?? it.maxUnits),
    remainingUnits: Number.isFinite(Number(it._rasadRemainingUnits ?? it.remainingUnits))
      ? Number(it._rasadRemainingUnits ?? it.remainingUnits)
      : null,
    capacityDataDate: it._rasadCapacityDataDate || it.capacityDataDate || null,
  }
  return {
    ...fund,
    id: fundIdentityKey(fund) || fund.regNo,
    fundKey: fundIdentityKey(fund) || fund.regNo,
  }
}

export function normalizeLightFund(item) {
  const returns = item.returns || {}
  return normalize({
    regNo: item.regNo,
    name: item.name,
    fundType: item.type,
    typeOfInvest: item.isETF ? 'Negotiable' : 'IssuanceAndCancellation',
    fundSize: item.aum,
    dailyEfficiency: returns.daily,
    weeklyEfficiency: returns.weekly,
    monthlyEfficiency: returns.monthly,
    quarterlyEfficiency: returns.quarterly,
    sixMonthEfficiency: returns.sixMonth,
    annualEfficiency: returns.annual,
    cancelNav: item.nav,
    statisticalNav: item.nav,
    issueNav: item.nav,
    investedUnits: item.units,
    manager: item.manager,
    smallSymbolName: item.symbol,
    insCode: item.insCode,
    dividendIntervalPeriod: item.dividendDays,
    _rasadIdentityKey: item.id,
    _rasadDataDate: item.dataDate,
    _rasadReturnValue: item.returnValue,
    _rasadReturnBasis: item.returnBasis,
    _rasadReturnDate: item.returnDate,
    _rasadReturnSource: item.returnSource,
    _rasadMarketInstruments: item.marketInstruments,
  })
}

export async function fetchFundList(date, options = {}) {
  const response = await fetch(`/api/funds/list?date=${encodeURIComponent(date)}`, {
    signal: options.signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('خطا در دریافت فهرست صندوق‌ها')
  const payload = await response.json()
  return {
    requestedDate: payload.requestedDate || date,
    date: payload.date || date,
    fetchedAt: payload.fetchedAt || null,
    coverage: payload.coverage || null,
    funds: ensureUniqueFundDisplayNames((payload.items || []).map(normalizeLightFund)),
  }
}

const normalizeSymbolKey = (value) => String(value || '')
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/\s+/g, ' ')
  .trim()

const FUND_NAME_OVERRIDES = {
  // The source currently publishes this as «رمایه گذاری قلک1-بخشی».
  '40473515538481093': 'صندوق سرمایه گذاری بخشی قلک',
  '54362614710319812': 'صندوق سرمایه گذاری بخشی نیروانا',
}

const FUND_TYPE_NAME_PREFIX = {
  4: 'صندوق سرمایه گذاری درآمد ثابت',
  5: 'صندوق سرمایه گذاری کالایی',
  6: 'صندوق سرمایه گذاری سهامی',
  7: 'صندوق سرمایه گذاری مختلط',
  11: 'صندوق سرمایه گذاری بازارگردانی',
  12: 'صندوق سرمایه گذاری جسورانه',
  13: 'صندوق سرمایه گذاری پروژه',
  16: 'صندوق سرمایه گذاری خصوصی',
  17: 'صندوق سرمایه گذاری نیکوکاری',
  18: 'صندوق سرمایه گذاری املاک و مستغلات',
  21: 'صندوق سرمایه گذاری بخشی',
  22: 'صندوق سرمایه گذاری اهرمی',
  23: 'صندوق سرمایه گذاری شاخصی',
  24: 'صندوق سرمایه گذاری تضمین اصل سرمایه',
  25: 'صندوق سرمایه گذاری بازنشستگی',
}

export function cleanFundDisplayName(value, fund = {}) {
  let name = normalizeSymbolKey(value)
  if (!name) return ''

  const insCode = String(fund.insCode || '').trim()
  if (FUND_NAME_OVERRIDES[insCode]) return FUND_NAME_OVERRIDES[insCode]

  const type = Number(fund.type ?? fund.fundType)
  const symbol = normalizeSymbolKey(fund.symbol || fund.smallSymbolName)
  const hasSourceSeriesMarker = /\d+\s*(?:-\s*(?:بخشی|ب))?(?:\s*\([^)]*\))?\s*$/.test(name)
    || /-\s*بخشی\s*$/.test(name)

  // A numeric source suffix is an internal series discriminator, not a fund
  // name. Use the fund's own symbol as its clean, unique public name.
  if (hasSourceSeriesMarker && symbol) {
    const prefix = FUND_TYPE_NAME_PREFIX[type] || 'صندوق سرمایه گذاری'
    return `${prefix} ${symbol}`
  }

  name = name
    .replace(/^صندوق\s+س\.?\s*/g, 'صندوق سرمایه گذاری ')
    .replace(/^ص\.\s*س\.?\s*/g, 'صندوق سرمایه گذاری ')
    .replace(/(^|\s)رمایه\s*گذاری/g, '$1سرمایه گذاری')
    .replace(/^صندوق سرمایه گذاری\s+سرمایه گذاری\s+/g, 'صندوق سرمایه گذاری ')
    .replace(/^صندوق قابل معامله(?: با درآمد ثابت)?\s+/g, '')
    .trim()

  const isSectorStyle = type === 21 && /بخشی|صنایع|قلک|صندوق\s+راهبر/.test(name)
  if (!isSectorStyle) return name

  if (symbol) {
    name = name.replace(new RegExp(`^${symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–—]\\s*`), '')
  }

  name = name
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s*\d+\s*-\s*(?:بخشی|ب)\s*$/g, '')
    .replace(/\s*-\s*بخشی\s*$/g, '')
    .replace(/\s*\d+\s*$/g, '')
    .replace(/راهبرصنایع/g, 'راهبر صنایع')
    .trim()

  name = name
    .replace(/^قابل معامله\s+بخشی\s*/g, '')
    .replace(/^صندوق سرمایه گذاری\s*/g, '')
    .replace(/^صندوق\s*/g, '')
    .replace(/^(?:(?:بخشی|سرمایه گذاری)\s+)+/g, '')
    .trim()

  return name ? `صندوق سرمایه گذاری بخشی ${name}` : 'صندوق سرمایه گذاری بخشی'
}

export function fundIdentityKey(fund) {
  const insCode = fund?.insCode && String(fund.insCode).trim()
  if (insCode) return `ins:${insCode}`
  const regNo = fund?.regNo && String(fund.regNo).trim()
  const symbol = normalizeSymbolKey(fund?.symbol || fund?.smallSymbolName)
  if (regNo && symbol) return `reg-symbol:${regNo}:${symbol}`
  if (regNo) return `reg:${regNo}`
  const name = normalizeSymbolKey(fund?.name)
  const manager = normalizeSymbolKey(fund?.manager)
  return name ? `name:${name}:${manager}` : ''
}

export function normalizeFundSlug(value) {
  return normalizeSymbolKey(value)
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
}

const COLLIDING_FUND_SLUGS = new Set(['نگین'])

export function fundPageSlug(fund) {
  const base = normalizeFundSlug(
    fund?.symbol ||
    fund?.smallSymbolName ||
    fund?.seoSlug ||
    fund?.name ||
    fund?.regNo ||
    fund?.insCode ||
    fundIdentityKey(fund)
  )
  if (COLLIDING_FUND_SLUGS.has(base)) {
    const suffix = normalizeFundSlug(fund?.regNo || fund?.insCode || '')
    if (suffix) return `${base}-${suffix}`
  }
  if (encodeURIComponent(base).length <= 150) return base
  const suffix = normalizeFundSlug(fund?.regNo || fund?.insCode || '')
  let head = ''
  for (const ch of base) {
    const next = `${head}${ch}`.replace(/-+$/g, '')
    if (encodeURIComponent(suffix ? `${next}-${suffix}` : next).length > 150) break
    head = `${head}${ch}`
  }
  return `${head.replace(/-+$/g, '')}${suffix ? `-${suffix}` : ''}`
}

export function fundPagePath(fund) {
  const slug = fundPageSlug(fund)
  return slug ? `/fund/${encodeURIComponent(slug)}` : '/ranking/'
}

export function fundMarketingPath(fund) {
  const slug = fundPageSlug(fund)
  return slug ? `/marketing/fund/${encodeURIComponent(slug)}` : '/marketing/'
}

export function fundSlugMatches(fund, rawSlug) {
  const slug = normalizeFundSlug(decodeURIComponent(String(rawSlug || '')))
  if (!slug) return false
  const candidates = [
    fund?.symbol,
    fund?.smallSymbolName,
    fund?.seoSlug,
    fund?.regNo,
    fund?.insCode,
    fundPageSlug(fund),
    fundIdentityKey(fund),
    cleanFundDisplayName(fund?.name, fund),
    fund?.name,
  ]
  return candidates.some((value) => normalizeFundSlug(value) === slug)
}

function ensureUniqueFundDisplayNames(funds) {
  const groups = new Map()
  for (const fund of funds) {
    const key = normalizeSymbolKey(fund.name)
    if (!key) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(fund)
  }

  const duplicated = new Set(
    [...groups.entries()]
      .filter(([, group]) => new Set(group.map(fundIdentityKey).filter(Boolean)).size > 1)
      .map(([key]) => key)
  )
  if (!duplicated.size) return funds

  return funds.map((fund) => {
    if (!duplicated.has(normalizeSymbolKey(fund.name))) return fund
    const symbol = normalizeSymbolKey(fund.symbol)
    if (!symbol) return fund
    const prefix = FUND_TYPE_NAME_PREFIX[Number(fund.type)] || 'صندوق سرمایه گذاری'
    return { ...fund, name: `${prefix} ${symbol}` }
  })
}

const humanizeTsetmcName = (value) => normalizeSymbolKey(value)
  .replace(/^ص\.?\s*س\.?\s*/, 'صندوق سرمایه گذاری ')
  .replace(/^صندوق\s+س\.?\s*/, 'صندوق سرمایه گذاری ')
  .replace(/درآمدثابت/g, 'درآمد ثابت')
  .replace(/\s*-\s*(?:ثابت|سهام|م|د|ب)\s*$/g, '')
  .trim()

function buildSupplementalTsetmcFund(item, metrics = {}) {
  const type = Number(item.type)
  const fund = {
    ...item,
    name: cleanFundDisplayName(metrics.name || item.name, { ...item, type }),
    symbol: metrics.symbol || item.symbol,
    regNo: item.regNo || `tsetmc-${item.insCode}`,
    type,
    typeLabel: FUND_TYPES[type] || 'سایر',
    isCharity: false,
    isETF: true,
    tradeMethod: TRADE_METHOD.ETF,
    isSupplementalTsetmc: true,
    sizeRial: metrics.sizeRial ?? 0,
    units: metrics.units ?? 0,
    navRet: metrics.navRet ?? 0,
    statNav: 0,
    cancelNav: metrics.navRet ?? 0,
    issueNav: 0,
    oneYearReturn: null,
    dividendDays: 0,
    initiationDate: null,
    rangeReturn: metrics.rangeReturn ?? null,
    rangeSource: metrics.rangeReturn != null ? 'tsetmc' : 'registry',
    marketReturnStartDate: metrics.marketReturnStartDate ?? null,
    marketReturnEndDate: metrics.marketReturnEndDate ?? null,
    rangeDayCount: metrics.rangeDayCount ?? null,
    comp: type === 21
      ? { stock: 100, bond: 0, cash: 0, deposit: 0, other: 0 }
      : { stock: 0, bond: 0, cash: 0, deposit: 0, other: 100 },
    website: null,
    dataDate: metrics.dataDate ?? null,
    stale: false,
    staleDate: null,
  }
  return {
    ...fund,
    id: fundIdentityKey(fund) || fund.regNo,
    fundKey: fundIdentityKey(fund) || fund.regNo,
  }
}

const supplementalTsetmcByInsCode = new Map(supplementalTsetmcFunds.map((fund) => [String(fund.insCode), fund]))

function appendMissingSupplementalFunds(funds, metricsByInsCode = new Map()) {
  const seen = new Set(
    funds.flatMap((fund) => [fund.insCode && String(fund.insCode), normalizeSymbolKey(fund.symbol)]).filter(Boolean)
  )
  const supplemental = supplementalTsetmcFunds
    .filter((fund) => !seen.has(String(fund.insCode)) && !seen.has(normalizeSymbolKey(fund.symbol)))
    .map((fund) => buildSupplementalTsetmcFund(fund, metricsByInsCode.get(String(fund.insCode))))
  return supplemental.length ? [...funds, ...supplemental] : funds
}

function mergeSupplementalMetrics(funds, metricsByInsCode = new Map()) {
  const merged = funds.map((fund) => {
    const insCode = fund.insCode ? String(fund.insCode) : ''
    const registryFund = supplementalTsetmcByInsCode.get(insCode)
    const metric = metricsByInsCode.get(insCode)
    if (!registryFund) return fund
    return {
      ...fund,
      // TSETMC owns tradable-fund identity. Fipiran remains the source for NAV,
      // AUM and returns, but may not rename or reclassify the instrument.
      name: registryFund.name,
      symbol: metric?.symbol ?? registryFund.symbol,
      sizeRial: metric?.sizeRial ?? fund.sizeRial,
      units: metric?.units ?? fund.units,
      navRet: metric?.navRet ?? fund.navRet,
      cancelNav: metric?.navRet ?? fund.cancelNav,
      rangeReturn: metric?.rangeReturn ?? fund.rangeReturn,
      rangeSource: metric?.rangeReturn != null ? 'tsetmc' : fund.rangeSource,
      marketReturnStartDate: metric?.marketReturnStartDate ?? fund.marketReturnStartDate,
      marketReturnEndDate: metric?.marketReturnEndDate ?? fund.marketReturnEndDate,
      rangeDayCount: metric?.rangeDayCount ?? fund.rangeDayCount,
      dataDate: metric?.dataDate ?? fund.dataDate,
    }
  })
  return appendMissingSupplementalFunds(merged, metricsByInsCode)
}

// ── TSETMC Market Quality ─────────────────────────────────────────────────────
const TSETMC_BASE = '/api/tsetmc'
const _tsetmcCache = new Map()
const _tsetmcInflight = new Map()

async function _fetchTsetmc(path) {
  if (_tsetmcCache.has(path)) return _tsetmcCache.get(path)
  if (_tsetmcInflight.has(path)) return _tsetmcInflight.get(path)
  const request = (async () => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 4500)
    try {
      const res = await fetch(`${TSETMC_BASE}/${path}`, { signal: controller.signal })
      if (!res.ok) throw new Error(`tsetmc ${res.status}`)
      const data = await res.json()
      _tsetmcCache.set(path, data)
      return data
    } finally {
      clearTimeout(timeout)
    }
  })()
  _tsetmcInflight.set(path, request)
  request.then(
    () => _tsetmcInflight.delete(path),
    () => _tsetmcInflight.delete(path),
  )
  return request
}

const withFallbackAfter = (promise, timeoutMs, fallback) => Promise.race([
  promise,
  new Promise((resolve) => setTimeout(() => resolve(fallback), timeoutMs)),
])

const isPositiveNumber = (value) => Number.isFinite(Number(value)) && Number(value) > 0

const readServerQualityCache = async (insCode) => {
  try {
    const response = await fetch(`/api/tsetmc-quality-cache?insCode=${encodeURIComponent(insCode)}`)
    if (!response.ok) return null
    const data = await response.json()
    return data.quality || null
  } catch {
    return null
  }
}

const writeServerQualityCache = (insCode, quality) => {
  try {
    fetch('/api/tsetmc-quality-cache', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ insCode, quality }),
      keepalive: true,
    }).catch(() => {})
  } catch {}
}

const mergeWithCachedQuality = (current, cached) => {
  if (!cached) return current
  const capacity = current.capacityValid ? current : cached
  return {
    ...current,
    mmVolBT: isPositiveNumber(current.mmVolBT) ? current.mmVolBT : cached.mmVolBT ?? current.mmVolBT,
    changePct: Number.isFinite(Number(current.changePct)) ? current.changePct : cached.changePct ?? current.changePct,
    trades: isPositiveNumber(current.trades) ? current.trades : cached.trades ?? current.trades,
    volume: isPositiveNumber(current.volume) ? current.volume : cached.volume ?? current.volume,
    pClose: isPositiveNumber(current.pClose) ? current.pClose : cached.pClose ?? current.pClose,
    pLastTrade: isPositiveNumber(current.pLastTrade) ? current.pLastTrade : cached.pLastTrade ?? current.pLastTrade,
    pRedTran: isPositiveNumber(current.pRedTran) ? current.pRedTran : cached.pRedTran ?? current.pRedTran,
    bubblePct: Number.isFinite(current.bubblePct) ? current.bubblePct : cached.bubblePct ?? current.bubblePct,
    pYest: isPositiveNumber(current.pYest) ? current.pYest : cached.pYest ?? current.pYest,
    capacityValid: capacity.capacityValid ?? false,
    fundAtCapacity: capacity.fundAtCapacity ?? false,
    issuedUnits: capacity.issuedUnits ?? current.issuedUnits,
    maxUnits: capacity.maxUnits ?? current.maxUnits,
    remainingUnits: capacity.remainingUnits ?? current.remainingUnits,
    capacityDataDate: capacity.capacityDataDate ?? current.capacityDataDate,
  }
}

export async function fetchTsetmcQuality(insCode) {
  const [price, fund, info, limits, daily] = await Promise.all([
    _fetchTsetmc(`ClosingPrice/GetClosingPriceInfo/${insCode}`).catch(() => ({ closingPriceInfo: null })),
    _fetchTsetmc(`Fund/GetETFByInsCode/${insCode}`).catch(() => ({ etf: null })),
    _fetchTsetmc(`Instrument/GetInstrumentInfo/${insCode}`).catch(() => ({ instrumentInfo: null })),
    _fetchTsetmc(`BestLimits/${insCode}`).catch(() => ({ bestLimits: [] })),
    _fetchTsetmc(`ClosingPrice/GetClosingPriceDailyList/${insCode}/30`).catch(() => ({ closingPriceDaily: [] })),
  ])
  const cp  = price.closingPriceInfo
  const etf = fund.etf
  const inf = info.instrumentInfo
  const pClose     = cp?.pClosing       ?? null
  const pLastTrade = cp?.pDrCotVal      ?? null
  const pRedTran   = etf?.pRedTran      ?? null
  const bubblePct  = calculateMarketBubble(pLastTrade, pRedTran)
  const pYest      = cp?.priceYesterday ?? null
  const changePct  = pClose != null && pYest && pYest > 0 ? ((pClose - pYest) / pYest) * 100 : null

  const bl = limits.bestLimits ?? []
  let mmVolBT = 0
  for (const row of bl) {
    mmVolBT += (row.qTitMeDem ?? 0) * (row.pMeDem ?? 0) / 1e10
    mmVolBT += (row.qTitMeOf ?? 0) * (row.pMeOf  ?? 0) / 1e10
  }

  // خالص خرید حقیقی زنده (امروز) از endpoint زنده GetClientType/{ins}/1/0
  // این endpoint فقط حجم می‌دهد (نه ارزش)، پس ارزش پولی = حجم خالص × قیمت پایانی.
  // دقت این تخمین در برابر مقدار واقعی روزهای کامل‌شده ≈ ۹۹٫۹۹٪ است.
  let netFlowBT = null
  try {
    const ct = await _fetchTsetmc(`ClientType/GetClientType/${insCode}/1/0`)
    const c = ct.clientType
    if (c) {
      const netVol = (c.buy_I_Volume ?? 0) - (c.sell_I_Volume ?? 0)
      const price = pClose ?? pLastTrade ?? 0
      netFlowBT = (netVol * price) / 1e10
    }
  } catch {}

  const dailyList = Array.isArray(daily.closingPriceDaily) ? daily.closingPriceDaily : []
  const latestDaily = [...dailyList]
    .filter((row) => Number(row?.pClosing) > 0 && Number(row?.priceYesterday) > 0)
    .sort((a, b) => b.dEven - a.dEven)[0]
  const stableChangePct = changePct ?? (latestDaily
    ? ((Number(latestDaily.pClosing) - Number(latestDaily.priceYesterday)) / Number(latestDaily.priceYesterday)) * 100
    : null)
  const avgDailyTrades = dailyList.length > 0
    ? dailyList.reduce((s, d) => s + (d.zTotTran ?? 0), 0) / dailyList.length
    : null
  const capacity = getFundCapacityStatus({
    issuedUnits: inf?.etfIssuedUnit,
    maxUnits: inf?.zTitad,
    dataDate: inf?.etfUnitDeven,
  })

  const currentQuality = {
    pClose,
    pLastTrade,
    pRedTran,
    bubblePct,
    pYest,
    changePct: stableChangePct,
    trades:         cp?.zTotTran       ?? null,
    volume:         cp?.qTotTran5J     ?? null,
    avgMonthVol:    inf?.qTotTran5JAvg ?? null,
    mmVolBT:        mmVolBT > 0 ? mmVolBT : null,
    issuedUnits: capacity.issuedUnits,
    maxUnits: capacity.maxUnits,
    remainingUnits: capacity.remainingUnits,
    capacityDataDate: capacity.dataDate,
    capacityValid: capacity.valid,
    fundAtCapacity: capacity.isAtCapacity,
    netFlowBT,
    avgDailyTrades,
  }
  const isLiveBoardValid = isPositiveNumber(currentQuality.mmVolBT) && Number.isFinite(Number(currentQuality.changePct))
  const cachedQuality = await readServerQualityCache(insCode)
  const mergedQuality = mergeWithCachedQuality(currentQuality, cachedQuality)
  if (isLiveBoardValid || currentQuality.capacityValid) writeServerQualityCache(insCode, mergedQuality)
  return mergedQuality
}

export async function fetchTsetmcFundDetails(insCode) {
  if (!insCode) return null
  const [price, fund, info, limits, daily, clientType, clientHistory, shareholders, trades, intraday] = await Promise.all([
    _fetchTsetmc(`ClosingPrice/GetClosingPriceInfo/${insCode}`).catch(() => ({})),
    _fetchTsetmc(`Fund/GetETFByInsCode/${insCode}`).catch(() => ({ etf: null })),
    _fetchTsetmc(`Instrument/GetInstrumentInfo/${insCode}`).catch(() => ({})),
    _fetchTsetmc(`BestLimits/${insCode}`).catch(() => ({ bestLimits: [] })),
    _fetchTsetmc(`ClosingPrice/GetClosingPriceDailyList/${insCode}/120`).catch(() => ({ closingPriceDaily: [] })),
    _fetchTsetmc(`ClientType/GetClientType/${insCode}/1/0`).catch(() => ({ clientType: null })),
    _fetchTsetmc(`ClientType/GetClientTypeHistory/${insCode}`).catch(() => ({ clientType: [] })),
    _fetchTsetmc(`Shareholder/GetInstrumentShareHolderLast/${insCode}`).catch(() => ({ shareHolder: [] })),
    _fetchTsetmc(`Trade/GetTrade/${insCode}`).catch(() => ({ trade: [] })),
    _fetchTsetmc(`Trade/GetTradeIntraDay/${insCode}`).catch(() => ({ tradeIntraDay: [] })),
  ])
  const cp = price.closingPriceInfo || {}
  const etf = fund.etf || {}
  const inf = info.instrumentInfo || {}
  const pClose = cp.pClosing ?? null
  const pLastTrade = cp.pDrCotVal ?? null
  const pRedTran = etf.pRedTran ?? null
  const pYest = cp.priceYesterday ?? null
  const client = clientType.clientType || null
  const clientNetVolume = client ? (client.buy_I_Volume ?? 0) - (client.sell_I_Volume ?? 0) : null
  const clientNetValueBT = client && (pClose || pLastTrade) ? (clientNetVolume * (pClose || pLastTrade)) / 1e10 : null
  const capacity = getFundCapacityStatus({
    issuedUnits: inf?.etfIssuedUnit,
    maxUnits: inf?.zTitad,
    dataDate: inf?.etfUnitDeven,
  })
  return {
    pClose,
    pLastTrade,
    pRedTran,
    pYest,
    changePct: pClose != null && pYest > 0 ? ((pClose - pYest) / pYest) * 100 : null,
    bubblePct: calculateMarketBubble(pLastTrade, pRedTran),
    tradesCount: cp.zTotTran ?? null,
    volume: cp.qTotTran5J ?? null,
    valueBT: cp.qTotCap ? cp.qTotCap / 1e10 : null,
    avgMonthVol: inf.qTotTran5JAvg ?? null,
    capacityValid: capacity.valid,
    fundAtCapacity: capacity.isAtCapacity,
    issuedUnits: capacity.issuedUnits,
    maxUnits: capacity.maxUnits,
    remainingUnits: capacity.remainingUnits,
    capacityDataDate: capacity.dataDate,
    bestLimits: (limits.bestLimits || []).slice(0, 5),
    daily: (daily.closingPriceDaily || [])
      .filter((row) => Number(row?.pClosing) > 0)
      .sort((a, b) => Number(a.dEven) - Number(b.dEven)),
    clientType: client,
    clientHistory: Array.isArray(clientHistory.clientType) ? clientHistory.clientType : [],
    clientNetVolume,
    clientNetValueBT,
    shareholders: shareholders.shareHolder || [],
    trades: (trades.trade || []).slice(-20),
    intraday: (intraday.tradeIntraDay || []).slice(-120),
  }
}

export function scoreBoardMarketMaker(mmVolBT, sizeRial) {
  if (!mmVolBT || !sizeRial || sizeRial <= 0) return 0
  const aumBT = sizeRial / 1e10
  const aumHemat = sizeRial / 1e13
  const pct = (mmVolBT / aumBT) * 100
  const targetPct =
    aumHemat > 50 ? 6 :
    aumHemat >= 20 ? 7 :
    aumHemat >= 10 ? 10 :
    aumHemat >= 5 ? 15 :
    aumHemat >= 1 ? 20 :
    30
  if (pct >= targetPct) return 10
  return Math.max(0, Math.min(9, Math.floor((pct / targetPct) * 10)))
}

export function scoreBoardBubble(pct) {
  if (pct == null) return null
  if (pct >= -0.1  && pct <= 0.1) return 5
  if (pct >= -0.5  && pct < -0.1) return 5
  if (pct >= -1.0  && pct < -0.5) return 4
  if (pct >= -3.0  && pct < -1.0) return 3
  if (pct < -3.0) return 2
  if (pct > 0.1   && pct <= 0.5) return 4
  if (pct > 0.5   && pct <= 1.0) return 2
  if (pct > 1.0   && pct <= 3.0) return 1
  return 0
}

export function scoreBoardVolume(avgMonthVol, sizeRial, navRet) {
  if (!avgMonthVol || !sizeRial || !navRet || sizeRial <= 0 || navRet <= 0) return 0
  const totalUnits = sizeRial / navRet
  const volPct = (avgMonthVol / totalUnits) * 100
  if (volPct >= 5) return 10
  return Math.max(0, Math.min(9, Math.floor((volPct / 5) * 10)))
}

export function scoreBoardChangeRate(changePct) {
  if (changePct == null) return 0
  if (changePct >= 0.14) return 5
  if (changePct >= 0.13) return 3
  if (changePct >= 0.12) return 1
  return 0
}

export function scoreBoardTrades(avgDailyTrades, sizeRial) {
  if (!avgDailyTrades || !sizeRial || sizeRial <= 0) return 0
  const aumBT = sizeRial / 1e10
  const ideal = aumBT * 0.20
  if (ideal <= 0) return 0
  const ratio = avgDailyTrades / ideal
  const steps = Math.max(0, Math.floor((1 - ratio) / 0.05))
  return Math.max(0, 5 - steps)
}

export function computeBoardQualityScore(fund, tsetmcQuality) {
  if (!fund || !tsetmcQuality) return null
  const bubblePct = tsetmcQuality.bubblePct
  const mm = scoreBoardMarketMaker(tsetmcQuality.mmVolBT, fund.sizeRial)
  const bubble = scoreBoardBubble(bubblePct) ?? 0
  const vol = scoreBoardVolume(tsetmcQuality.avgMonthVol, fund.sizeRial, fund.navRet)
  const chg = scoreBoardChangeRate(tsetmcQuality.changePct)
  const trd = scoreBoardTrades(tsetmcQuality.avgDailyTrades, fund.sizeRial)
  return { bubblePct, mm, bubble, vol, chg, trd, total: mm + bubble + vol + chg + trd }
}

async function fetchTsetmcDailyList(insCode, count = 90) {
  const payload = await _fetchTsetmc(`ClosingPrice/GetClosingPriceDailyList/${insCode}/${count}`)
  return Array.isArray(payload.closingPriceDaily) ? payload.closingPriceDaily : []
}

const pickDailyOnOrBefore = (dailyList, iso, priceField) => {
  const target = isoToTseDate(iso)
  if (!Number.isFinite(target)) return null
  return dailyList
    .filter((row) => row?.dEven <= target && Number(row?.[priceField]) > 0)
    .sort((a, b) => b.dEven - a.dEven)[0] || null
}

async function mapWithConcurrency(items, limit, mapper) {
  const out = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      out[index] = await mapper(items[index], index)
    }
  })
  await Promise.all(workers)
  return out
}

export async function fetchEtfMarketRangeReturn(fund, startISO, endISO, priceField = 'pDrCotVal') {
  if (!fund?.insCode) return null
  const count = Math.min(500, Math.max(60, daysBetween(startISO, endISO) + 35))
  const dailyList = await fetchTsetmcDailyList(fund.insCode, count)
  return etfMarketRangeFromDaily(dailyList, startISO, endISO, priceField)
}

export async function fetchEtfMarketPeriodReturns(insCode, periods, endISO) {
  const count = Math.min(500, Math.max(60, ...periods.map(({ start }) => daysBetween(start, endISO) + 35)))
  const rows = await fetchTsetmcDailyList(insCode, count)
  return Object.fromEntries(periods.map(({ key, start }) => {
    const result = etfMarketRangeFromDaily(rows, start, endISO, 'pClosing')
    return [key, result?.marketReturnStartDate && daysBetween(result.marketReturnStartDate, start) <= 7
      && daysBetween(result.marketReturnEndDate, endISO) <= 7 ? result.rangeReturn : null]
  }))
}

function etfMarketRangeFromDaily(dailyList, startISO, endISO, priceField) {
  const startRow = pickDailyOnOrBefore(dailyList, startISO, priceField)
  const endRow = pickDailyOnOrBefore(dailyList, endISO, priceField)
  const startPrice = Number(startRow?.[priceField])
  const endPrice = Number(endRow?.[priceField])
  const marketStartDate = tseDateToISO(startRow?.dEven)
  const marketEndDate = tseDateToISO(endRow?.dEven)
  const dayCount = marketStartDate && marketEndDate ? daysBetween(marketStartDate, marketEndDate) : null
  if (!(startPrice > 0) || !(endPrice > 0) || !dayCount) return null
  return {
    rangeReturn: adjustedMarketReturn(dailyList, startRow, endRow, priceField),
    rangeSource: 'market',
    rangePriceField: priceField,
    marketStartPrice: startPrice,
    marketEndPrice: endPrice,
    marketReturnStartDate: marketStartDate,
    marketReturnEndDate: marketEndDate,
    rangeDayCount: dayCount,
  }
}

async function fetchSupplementalTsetmcMetric(fund, startISO, endISO) {
  if (!fund?.insCode) return null
  const count = Math.min(500, Math.max(60, daysBetween(startISO, endISO) + 35))
  const [infoPayload, etfPayload, dailyList] = await Promise.all([
    _fetchTsetmc(`Instrument/GetInstrumentInfo/${fund.insCode}`).catch(() => null),
    _fetchTsetmc(`Fund/GetETFByInsCode/${fund.insCode}`).catch(() => null),
    fetchTsetmcDailyList(fund.insCode, count).catch(() => []),
  ])
  const info = infoPayload?.instrumentInfo
  const etf = etfPayload?.etf
  const units = Number(info?.etfIssuedUnit) || Number(info?.zTitad) || 0
  const nav = Number(etf?.pRedTran) || 0
  const startRow = pickDailyOnOrBefore(dailyList, startISO, 'pDrCotVal')
  const endRow = pickDailyOnOrBefore(dailyList, endISO, 'pDrCotVal')
  const startPrice = Number(startRow?.pDrCotVal)
  const endPrice = Number(endRow?.pDrCotVal)
  const marketReturnStartDate = tseDateToISO(startRow?.dEven)
  const marketReturnEndDate = tseDateToISO(endRow?.dEven)
  const rangeDayCount = marketReturnStartDate && marketReturnEndDate
    ? daysBetween(marketReturnStartDate, marketReturnEndDate)
    : null
  return {
    name: humanizeTsetmcName(info?.lVal30) || null,
    symbol: normalizeSymbolKey(info?.lVal18AFC) || null,
    units,
    navRet: nav,
    sizeRial: units > 0 && nav > 0 ? units * nav : 0,
    rangeReturn: startPrice > 0 && endPrice > 0 ? adjustedMarketReturn(dailyList, startRow, endRow) : null,
    marketReturnStartDate,
    marketReturnEndDate,
    rangeDayCount,
    dataDate: marketReturnEndDate,
  }
}

async function fetchSupplementalTsetmcMetrics(startISO, endISO) {
  const entries = await mapWithConcurrency(supplementalTsetmcFunds, 6, async (fund) => {
    try {
      return [String(fund.insCode), await fetchSupplementalTsetmcMetric(fund, startISO, endISO)]
    } catch {
      return [String(fund.insCode), null]
    }
  })
  return new Map(entries.filter(([, metric]) => metric))
}

export async function fetchEtfDividendEvent(fund, endISO, priceField = 'pDrCotVal') {
  if (!fund?.insCode) return null
  const dailyList = await fetchTsetmcDailyList(fund.insCode, 120)
  const endDate = isoToTseDate(endISO)
  const events = dailyList
    .filter((row) => row?.dEven <= endDate && Number(row?.[priceField]) > 0 && Number(row?.priceYesterday) > 0)
    .map((row) => ({
      date: tseDateToISO(row.dEven),
      returnPct: (Number(row[priceField]) / Number(row.priceYesterday) - 1) * 100,
    }))
    // Small negative ticks are ordinary market noise; monthly payouts create a
    // materially larger ex-dividend drop in fixed-income ETFs.
    .filter((event) => event.date && event.returnPct <= -0.5)
    .sort((a, b) => b.date.localeCompare(a.date))

  const latest = events[0]
  if (!latest) return null
  const previous = events[1]
  const fallbackDays = Number(fund.dividendDays) > 0 ? Number(fund.dividendDays) * (365 / 12) : 365 / 12
  const intervalDays = previous ? daysBetween(previous.date, latest.date) : fallbackDays
  const monthlyReturn = Math.abs(latest.returnPct)
  return {
    dividendDate: latest.date,
    dividendDayOfMonth: Number(new Date(latest.date + 'T00:00:00').toLocaleDateString('en-US-u-ca-persian', { day: 'numeric' })),
    dividendPeriodReturn: monthlyReturn,
    dividendIntervalDays: intervalDays,
    dividendAnnualizedReturn: intervalDays > 0
      ? (Math.pow(1 + monthlyReturn / 100, 365 / intervalDays) - 1) * 100
      : null,
  }
}

// ETF premium/discount based exclusively on TSETMC's last trade and redemption NAV.
export const calculateMarketBubble = (lastTrade, redemptionNav) =>
  Number.isFinite(Number(lastTrade)) && Number(lastTrade) > 0 &&
  Number.isFinite(Number(redemptionNav)) && Number(redemptionNav) > 0
    ? ((Number(lastTrade) - Number(redemptionNav)) / Number(redemptionNav)) * 100
    : null

export async function fetchCodalNews(count = 100) {
  const data = await _fetchTsetmc(`Codal/GetPreparedData/${count}`)
  return data.preparedData ?? []
}

// ── Fetching ─────────────────────────────────────────────────────────────────
// Caches resolved snapshots by requested start date, and dedupes in-flight
// requests so React StrictMode's double-invoke (and rapid re-renders) don't
// fire duplicate walk-back chains that Fipiran throttles.
const _cache = new Map() // completed snapshots by requested date
const _inflight = new Map()
const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

const snapshotTransfers = new Map()
async function fetchSnapshotFromServer(date, storedOnly = false, fundType = null) {
  const deadline = Date.now() + 20 * 60 * 1000
  let failures = 0
  while (Date.now() < deadline) {
    try {
      // The server already materializes snapshots. Bypass the browser's HTTP
      // cache so a completed TSETMC ingestion becomes visible immediately.
      const key = `${date}:${storedOnly}:${fundType ?? 'all'}`
      const previous = snapshotTransfers.get(key)
      const response = await fetch(`/api/funds/compare?date=${encodeURIComponent(date)}&view=compact${storedOnly ? '&source=stored' : ''}${fundType == null ? '' : `&type=${encodeURIComponent(fundType)}`}`, {
        cache: 'no-store',
        headers: previous?.etag ? { 'If-None-Match': previous.etag } : {},
      })
      if (response.status === 304 && previous) return previous.payload
      if (response.status === 202) {
        await wait(2000)
        continue
      }
      if (response.ok) {
        const payload = await response.json()
        snapshotTransfers.set(key, { payload, etag: response.headers.get('ETag') })
        if (snapshotTransfers.size > 32) snapshotTransfers.delete(snapshotTransfers.keys().next().value)
        return payload
      }
      if (response.status !== 429 && response.status < 500) {
        const error = new Error('داده‌ای برای این بازه پیدا نشد')
        error.retryable = false
        throw error
      }
      throw new Error('پاسخ موقت نامعتبر از سرور داده')
    } catch (error) {
      if (error.retryable === false) throw error
      failures += 1
      if (failures >= 4) throw error
      await wait(750 * failures)
    }
  }
  throw new Error('دریافت این بازه بیش از حد معمول طول کشید؛ دوباره تلاش کنید')
}

// Fetches the all-funds comparison snapshot for a date, walking back day-by-day
// (holidays/weekends have no data) until a populated snapshot is found.
export function fetchFundCompare(startDate, { storedOnly = false, reuseLive = false, fundType = null } = {}) {
  const liveDate = startDate === todayISO()
  const key = `${startDate}:${storedOnly}:${fundType ?? 'all'}`
  const cached = _cache.get(key)
  if (cached && (liveDate
    ? reuseLive && Date.now() - cached.receivedAt < 10000
    : !storedOnly || Date.now() - cached.receivedAt < 60000)) {
    return Promise.resolve(cached)
  }
  if (_inflight.has(key)) return _inflight.get(key)

  const promise = (async () => {
    const payload = await fetchSnapshotFromServer(startDate, storedOnly, fundType)
    const normalized = (payload.funds || payload.items || []).map(normalize)
    const latestTsetmcDate = normalized.reduce((latest, fund) =>
      fund.returnValueSource === 'tsetmc-market' && fund.returnValueDate > latest ? fund.returnValueDate : latest, '')
    const latestFundDataDate = normalized.reduce((latest, fund) =>
      fund.returnValueSource !== 'tsetmc-market' && fund.dataDate > latest ? fund.dataDate : latest, '')
    const normalizedFunds = normalized.map((fund) => {
      const freshnessDate = fund.returnValueSource === 'tsetmc-market' ? fund.returnValueDate : fund.dataDate
      const freshnessBaseline = fund.returnValueSource === 'tsetmc-market' ? latestTsetmcDate : latestFundDataDate
      const stale = Boolean(freshnessDate && freshnessBaseline && freshnessDate < freshnessBaseline)
      return {
        ...fund,
        stale,
        staleDate: stale ? freshnessDate : null,
        dataDate: fund.dataDate || null,
      }
    })
    // Every page reads the same permanent server-side catalog. The browser no
    // longer owns or appends a second, independently changing fund list.
    const funds = ensureUniqueFundDisplayNames(normalizedFunds)
    const out = {
      receivedAt: Date.now(),
      requestedDate: payload.requestedDate || startDate,
      date: payload.date,
      fetchedAt: payload.fetchedAt || null,
      funds,
      staleFundsCount: funds.filter((fund) => fund.stale).length,
      coverage: buildDataCoverage({
        funds,
        requestedDate: payload.requestedDate || startDate,
        dataDate: payload.date,
        lastReceivedAt: payload.fetchedAt || null,
        sources: payload.coverage?.sources || [],
      }),
    }
    _cache.set(key, out)
    return out
  })()

  _inflight.set(key, promise)
  promise.then(
    () => _inflight.delete(key),
    () => _inflight.delete(key),
  )
  return promise
}

// ── Range returns ────────────────────────────────────────────────────────────
// Computes each fund's return over a custom [start, end] window by diffing its
// NAV between the two daily snapshots. Returns the END snapshot's funds (for
// name/symbol/size/type) enriched with `rangeReturn` (percent).
// Both snapshots are already completed by fetchFundCompare's mandatory union.
export async function fetchRangeReturns(startISO, endISO, options = {}) {
  const {
    useEtfMarketReturns = false,
    etfMarketTypes = null,
    marketPriceField = 'pDrCotVal',
    includeRedemptionNavReturn = false,
  } = options
  // Fetch both endpoints in parallel
  const navKey = (row) => JSON.stringify([String(row.regNo || '').trim(), String(row.symbol || '').trim().replace(/ك/g, 'ک').replace(/[يى]/g, 'ی')])
  const fetchFipiranNav = async (date) => {
    const response = await fetch(`/api/funds/compare?date=${encodeURIComponent(date)}&view=fipiran-nav`)
    if (!response.ok) throw new Error('Fipiran NAV unavailable')
    const payload = await response.json()
    if (payload.source !== 'fipiran') throw new Error('Unexpected NAV source')
    return new Map(payload.items.map((row) => [navKey(row), row]))
  }
  const [endSnap, startSnap, navEnd, navStart] = await Promise.all([
    fetchFundCompare(endISO, options),
    fetchFundCompare(startISO, options),
    includeRedemptionNavReturn ? fetchFipiranNav(endISO).catch(() => null) : null,
    includeRedemptionNavReturn ? fetchFipiranNav(startISO).catch(() => null) : null,
  ])

  const startById = new Map(startSnap.funds.map((f) => [fundIdentityKey(f), f]))

  const identitiesByReg = new Map()
  if (includeRedemptionNavReturn) {
    for (const fund of [...startSnap.funds, ...endSnap.funds]) {
      const reg = String(fund.regNo || '').trim()
      if (!reg) continue
      if (!identitiesByReg.has(reg)) identitiesByReg.set(reg, new Set())
      identitiesByReg.get(reg).add(fundIdentityKey(fund))
    }
  }
  const observationFor = (observations, fund) => {
    if (!observations) return null
    const reg = String(fund.regNo || '').trim()
    const exact = observations.get(navKey(fund))
    if (identitiesByReg.get(reg)?.size !== 1) return fund.symbol ? exact : null
    // Some historical Fipiran rows omit the symbol. Only match the
    // registration number alone when it maps to a single fund identity.
    const unsymbolized = observations.get(navKey({ regNo: reg }))
    return unsymbolized && (!exact || unsymbolized.date > exact.date) ? unsymbolized : exact
  }
  const funds = endSnap.funds.map((f) => {
    const s = startById.get(fundIdentityKey(f))
    const startValue = positiveOrNull(s?.returnValue) ?? positiveOrNull(s?.navRet)
    const endValue = positiveOrNull(f.returnValue) ?? positiveOrNull(f.navRet)
    const rangeReturn = startValue && endValue ? comparableRangeReturn(s, f, fundIdentityKey(f)) : null
    const tsetmcMarket = s?.returnValueSource === 'tsetmc-market' && f.returnValueSource === 'tsetmc-market'
    const a = observationFor(navStart, s || f)
    const b = observationFor(navEnd, f)
    const navStartDate = a?.date ?? null
    const navEndDate = b?.date ?? null
    const navReturn = a?.nav > 0 && b?.nav > 0 &&
      navStartDate && navEndDate && navStartDate < navEndDate
      ? comparableRangeReturn(
        { units: a.units, returnValue: a.nav, returnValueDate: navStartDate, returnValueSource: 'fipiran-nav', returnValueBasis: null },
        { units: b.units, returnValue: b.nav, returnValueDate: navEndDate, returnValueSource: 'fipiran-nav', returnValueBasis: null },
        fundIdentityKey(f),
      ) : null
    return {
      ...f,
      ...(includeRedemptionNavReturn ? {
        navRangeReturn: navReturn, navRangeStartDate: navStartDate, navRangeEndDate: navEndDate,
      } : {}),
      rangeReturn,
      rangeSource: tsetmcMarket ? 'market' : 'nav',
      rangeReturnStartDate: s?.returnValueDate ?? null,
      rangeReturnEndDate: f.returnValueDate ?? null,
      marketReturnStartDate: tsetmcMarket ? s.returnValueDate : null,
      marketReturnEndDate: tsetmcMarket ? f.returnValueDate : null,
      rangeDayCount: daysBetween(startSnap.date, endSnap.date),
      flowUnitsStart: s ? s.flowUnits : null,
      flowNavStart: s?.flowNav ?? null,
      flowUnitsStartSource: s?.flowUnitsSource || null,
      flowUnitsStartDate: s?.flowUnitsDate || null,
      flowRangeStart: startISO,
      flowRangeEnd: endISO,
      sizeStartRial: s?.sizeRial > 0 ? s.sizeRial : null,
      startDataDate: s?.dataDate ?? null,
      startDataStale: Boolean(s?.stale),
    }
  })

  let outFunds = funds
  if (useEtfMarketReturns) {
    const allowedTypes = Array.isArray(etfMarketTypes) ? new Set(etfMarketTypes) : null
    const marketCandidates = funds.filter((fund) =>
      fund.isETF &&
      fund.insCode &&
      (!allowedTypes || allowedTypes.has(fund.type))
    )
    const marketByFundKey = new Map()
    await mapWithConcurrency(marketCandidates, 6, async (fund) => {
      try {
        const market = await fetchEtfMarketRangeReturn(fund, startISO, endISO, marketPriceField)
        if (market) marketByFundKey.set(fundIdentityKey(fund), market)
      } catch {}
    })
    outFunds = funds.map((fund) => marketByFundKey.has(fundIdentityKey(fund)) ? { ...fund, ...marketByFundKey.get(fundIdentityKey(fund)) } : fund)
  }

  outFunds = ensureUniqueFundDisplayNames(outFunds)

  return {
    startDate: startSnap.date,
    endDate: endSnap.date,
    staleFundsCount: outFunds.filter((fund) => fund.stale).length,
    staleDate: null,
    funds: outFunds,
    coverage: buildDataCoverage({
      funds: outFunds,
      requestedDate: endSnap.requestedDate || endISO,
      dataDate: endSnap.date,
      lastReceivedAt: endSnap.fetchedAt,
      sources: endSnap.coverage?.sources || [],
      calculated: true,
    }),
  }
}

// Top N funds of a category by range return. Drops broken outliers and charity funds.
export function topByRange(funds, typeId, n = 10) {
  return funds
    .filter((f) => f.type === typeId && !f.isCharity)
    .filter((f) => Number.isFinite(f.rangeReturn) && Math.abs(f.rangeReturn) < 10000)
    .sort((a, b) => b.rangeReturn - a.rangeReturn)
    .slice(0, n)
}

// ── Aggregate-by-category (اطلاعات تجمیعی صفحه) ───────────────────────────────
// Category groups for the aggregate page. `types: 'rest'` catches every type
// not claimed by a named group.
export const AGG_CATEGORIES = [
  { label: 'درآمد ثابت', types: [4] },
  { label: 'اهرمی', types: [22] },
  { label: 'سهامی کلاسیک', types: [6] },
  { label: 'بخشی', types: [21] },
  { label: 'مختلط', types: [7] },
  { label: 'کالایی', types: [5] },
  { label: 'شاخصی', types: [23] },
  { label: 'سایر', types: 'rest' },
]

const NAMED_AGG_TYPES = [4, 22, 6, 21, 7, 5, 23]
const validReturn = (r) => Number.isFinite(r) && Math.abs(r) < 10000

export function estimateFundFlowRial(fund) {
  const endUnits = Number(fund?.flowUnits)
  const startUnits = Number(fund?.flowUnitsStart)
  const nav = Number(fund?.flowNav ?? fund?.navRet)
  const startDate = String(fund?.flowUnitsStartDate || '')
  const endDate = String(fund?.flowUnitsDate || '')
  const rangeStart = String(fund?.flowRangeStart || '')
  const rangeEnd = String(fund?.flowRangeEnd || '')
  const startSource = String(fund?.flowUnitsStartSource || '').split('-')[0]
  const endSource = String(fund?.flowUnitsSource || '').split('-')[0]
  const validDates = startDate && endDate && startDate < endDate &&
    (!rangeStart || startDate <= rangeStart) && (!rangeEnd || endDate <= rangeEnd)
  const sameSource = startSource && endSource && startSource === endSource
  const factor = unitAdjustmentFactor(fundIdentityKey(fund), startDate, endDate)
  const suspect = factor === 1 && suspectedUnitAction(startUnits, endUnits, fund?.flowNavStart, nav)
  return endUnits > 0 && startUnits > 0 && nav > 0 && validDates && sameSource && !suspect
    ? (endUnits - startUnits * factor) * nav
    : null
}

// Per category: AUM-weighted average range return, and net money flow over the
// range = Σ (unitsEnd − unitsStart) × NAVend  (Rial → میلیارد تومان).
// Positive flow = net inflow (money entered the category).
export function aggregateByCategory(funds) {
  const rows = AGG_CATEGORIES.map((cat) => {
    const inCat = funds.filter((f) =>
      cat.types === 'rest' ? !NAMED_AGG_TYPES.includes(f.type) : cat.types.includes(f.type)
    )

    let weight = 0
    let weightedReturn = 0
    let flowRial = 0
    for (const f of inCat) {
      if (validReturn(f.rangeReturn) && f.sizeRial > 0) {
        weight += f.sizeRial
        weightedReturn += f.rangeReturn * f.sizeRial
      }
      const fundFlow = estimateFundFlowRial(f)
      if (Number.isFinite(fundFlow)) flowRial += fundFlow
    }

    return {
      label: cat.label,
      count: inCat.length,
      avgReturn: weight > 0 ? weightedReturn / weight : null,
      netFlow: flowRial / 1e10, // میلیارد تومان
    }
  })

  const totalFlow = rows.reduce((s, r) => s + r.netFlow, 0)
  const totalCount = rows.reduce((s, r) => s + r.count, 0)
  return { rows, total: { netFlow: totalFlow, count: totalCount } }
}

// ── Per-fund metrics (fund-info pages) ───────────────────────────────────────
// Years since the fund started operating.
export const yearsSince = (initiation, endISO) => {
  if (!initiation) return null
  const a = new Date(initiation)
  const b = new Date(endISO + 'T00:00:00')
  const y = (b - a) / (365.25 * 24 * 3600 * 1000)
  return y > 0 ? y : null
}

export const isNewFund = (initiation, endISO) => {
  if (!initiation || !endISO) return false
  const started = new Date(initiation)
  const ended = new Date(endISO + 'T23:59:59')
  const days = (ended - started) / 86400000
  return Number.isFinite(days) && days >= 0 && days <= 45
}

// Fund reserve (میلیارد تومان): (statistical − redemption NAV) × units.
export const reserveBillionToman = (f) =>
  f.statNav && f.cancelNav ? ((f.statNav - f.cancelNav) * f.units) / 1e10 : null

// Asset-risk index 0..100 from composition (stocks are the riskiest).
export const riskLevel = (f) => {
  if (f.compAvailable === false) return null
  const c = f.comp || {}
  const r = c.stock * 1 + c.other * 0.6 + c.bond * 0.15
  return Math.max(0, Math.min(100, Math.round(r)))
}

// ── Rasad Score v2 — type-aware scoring ─────────────────────────────────────
// Weights per fund type. Keys: ret=return, size, hist=history, bubble, reserve, riskFit, flow
const TYPE_WEIGHTS = {
  4:  { ret: 0.25, size: 0.20, hist: 0.10, bubble: 0.05, reserve: 0.25, riskFit: 0.10, flow: 0.05 }, // درآمد ثابت
  6:  { ret: 0.45, size: 0.18, hist: 0.12, bubble: 0.10, reserve: 0.00, riskFit: 0.05, flow: 0.10 }, // سهامی
  7:  { ret: 0.40, size: 0.20, hist: 0.12, bubble: 0.05, reserve: 0.08, riskFit: 0.05, flow: 0.10 }, // مختلط
  21: { ret: 0.45, size: 0.18, hist: 0.12, bubble: 0.10, reserve: 0.00, riskFit: 0.05, flow: 0.10 }, // بخشی
  22: { ret: 0.35, size: 0.15, hist: 0.10, bubble: 0.30, reserve: 0.00, riskFit: 0.00, flow: 0.10 }, // اهرمی
  5:  { ret: 0.30, size: 0.20, hist: 0.12, bubble: 0.28, reserve: 0.00, riskFit: 0.00, flow: 0.10 }, // کالایی
  23: { ret: 0.30, size: 0.25, hist: 0.15, bubble: 0.20, reserve: 0.00, riskFit: 0.00, flow: 0.10 }, // شاخصی
  24: { ret: 0.25, size: 0.25, hist: 0.15, bubble: 0.00, reserve: 0.30, riskFit: 0.05, flow: 0.00 }, // تضمین اصل
}
const DEFAULT_WEIGHTS = { ret: 0.40, size: 0.25, hist: 0.20, bubble: 0.00, reserve: 0.00, riskFit: 0.00, flow: 0.15 }

// Normalize array of values to 0..1 range (returns Map: index→normVal)
function normMap(arr) {
  const finite = arr.filter(Number.isFinite)
  if (finite.length < 2) return arr.map(() => 0.5)
  const mn = Math.min(...finite)
  const mx = Math.max(...finite)
  return arr.map((v) => (Number.isFinite(v) ? (mx > mn ? (v - mn) / (mx - mn) : 0.5) : null))
}

export function enrichFunds(funds, endISO) {
  // Group funds by type for within-type normalization
  const byType = new Map()
  funds.forEach((f, i) => {
    const t = f.type
    if (!byType.has(t)) byType.set(t, [])
    byType.get(t).push({ f, i })
  })

  // Pre-compute per-fund metrics (type-independent)
  const metrics = funds.map((f) => ({
    years:   yearsSince(f.initiationDate, endISO),
    reserve: reserveBillionToman(f),
    bubble:  null,
    risk:    riskLevel(f),
  }))

  // Build score array
  const scores = new Array(funds.length).fill(null)

  for (const [type, group] of byType) {
    const w = TYPE_WEIGHTS[type] ?? DEFAULT_WEIGHTS

    // Build raw vectors within the group
    const rets    = group.map(({ f }) => Number.isFinite(f.rangeReturn) && Math.abs(f.rangeReturn) < 10000 ? f.rangeReturn : null)
    const logSizes = group.map(({ f }) => f.sizeRial > 0 ? Math.log10(f.sizeRial) : null)
    const hists   = group.map(({ i }) => metrics[i].years)
    const bubbles = group.map(({ f, i }) => {
      // For non-ETF funds in types where bubble matters, treat as neutral
      if (!f.isETF && [4, 6, 7, 21, 24].includes(type)) return null
      return metrics[i].bubble
    })
    const reserves = group.map(({ i }) => metrics[i].reserve)
    // riskFit: درآمد ثابت باید سهام کم داشته باشه → score = 1 - stock%/100
    const riskFits = group.map(({ f }) =>
      type === 4 ? Math.max(0, 1 - (f.comp?.stock || 0) / 100) : null
    )
    // flow: positive = inflow (good sign), normalize within group
    const flows = group.map(({ f }) => estimateFundFlowRial(f))

    // Normalize each dimension
    const nRet     = normMap(rets)
    const nSize    = normMap(logSizes)
    const nHist    = normMap(hists)
    // Bubble: lower abs bubble = better; threshold-aware
    const nBubble  = bubbles.map((b) => {
      if (b == null) return w.bubble > 0 ? 0.5 : null
      if (Math.abs(b) < 2) return 1.0            // حباب زیر ۲٪ — عالی
      if (Math.abs(b) > 10) return 0.0           // حباب بالای ۱۰٪ — بد
      return 1 - (Math.abs(b) - 2) / 8
    })
    const nReserve = normMap(reserves)            // higher reserve = better
    const nRiskFit = normMap(riskFits)
    const nFlow    = normMap(flows)

    group.forEach(({ f, i }, gi) => {
      const get = (arr, fallback = 0.5) => arr[gi] ?? fallback

      // Redistribute bubble weight to return when bubble not applicable
      let wBubble = w.bubble
      let wRet    = w.ret
      if (nBubble[gi] === 0.5 && !f.isETF) { wRet += wBubble; wBubble = 0 }

      const raw =
        get(nRet)     * wRet     +
        get(nSize)    * w.size   +
        get(nHist)    * w.hist   +
        get(nBubble)  * wBubble  +
        get(nReserve) * w.reserve +
        get(nRiskFit) * w.riskFit +
        get(nFlow)    * w.flow

      // ── جریمه‌ها ──
      let penalty = 0

      // ۱. ذخیره منفی
      const res = metrics[i].reserve
      if (res != null && res < 0) {
        const aumBT = Math.max((f.sizeRial || 0) / 1e10, 1)
        const severity = [4, 24].includes(type) ? 5 : 3  // درآمد ثابت/تضمین = سخت‌تر
        penalty += Math.min(Math.abs(res) / aumBT * severity * 0.1, 0.45)
      }

      // ۲. حباب بالا در ETF (آستانه‌ای)
      const bub = metrics[i].bubble
      if (f.isETF && bub != null && Math.abs(bub) > 10)
        penalty += Math.min((Math.abs(bub) - 10) / 20, 0.25)

      // ۳. صندوق خیلی کوچک (زیر ۵۰۰ میلیارد تومان)
      const tooSmall = f.sizeRial > 0 && f.sizeRial < 5e12
      const score01 = Math.max(0, raw - penalty)
      let rasadScore = Math.max(10, Math.min(100, Math.round(10 + score01 * 90)))
      if (tooSmall) rasadScore = Math.min(rasadScore, 70)

      scores[i] = rasadScore
    })
  }

  return funds.map((f, i) => ({
    ...f,
    years:      metrics[i].years,
    reserve:    metrics[i].reserve,
    bubble:     metrics[i].bubble,
    risk:       metrics[i].risk,
    rasadScore: f.sizeRial > 0 || Number.isFinite(f.rangeReturn) ? (scores[i] ?? null) : null,
    isNew:      isNewFund(f.initiationDate, endISO),
  }))
}

// ── Manager aggregation (مدیران صندوق‌ها صفحه) ─────────────────────────────
// Canonical manager identities come from Rasad's curated shared catalog.

// Aggregates all funds by manager group. Merges entities with the same brand
// (e.g. سبدگردان کاریزما + مشاور سرمایه‌گذاری کاریزما → گروه کاریزما).
export function computeManagers(funds, endISO) {
  const groups = new Map() // core → { entityTypes: Set, funds[] }

  for (const f of funds) {
    const { core, canonicalKey, entityType, displayName, registered } = splitManagerName(f.manager)
    if (!canonicalKey) continue
    if (!groups.has(canonicalKey)) groups.set(canonicalKey, { core, displayName, registered, entityTypes: new Set(), funds: [] })
    const g = groups.get(canonicalKey)
    g.entityTypes.add(entityType)
    g.funds.push(f)
  }

  const ENTITY_LABEL = {
    'سبدگردان': 'سبدگردان',
    'مشاور': 'مشاور سرمایه‌گذاری',
    'کارگزاری': 'کارگزاری',
    'سرمایه‌گذاری': 'سرمایه‌گذاری',
    'تامین سرمایه': 'تامین سرمایه',
    'هلدینگ': 'هلدینگ',
    'گروه مالی': 'گروه مالی',
    'گروه': 'گروه',
  }

  return Array.from(groups.entries())
    .map(([canonicalKey, g]) => {
      const core = g.core
      const types = [...g.entityTypes].filter(Boolean)
      const multiType = types.length > 1

      const displayName = g.registered ? g.displayName : multiType
        ? `گروه ${core}`
        : types.length === 1
          ? `${ENTITY_LABEL[types[0]] ?? types[0]} ${core}`.trim()
          : core

      // AUM (billion toman)
      const aumBT = g.funds.reduce((s, f) => s + (f.sizeRial || 0), 0) / 1e10

      // Money flow over the period (billion toman)
      let flowBT = 0
      for (const f of g.funds) {
        const fundFlow = estimateFundFlowRial(f)
        if (Number.isFinite(fundFlow)) flowBT += fundFlow / 1e10
      }
      const startAumBT = aumBT - flowBT
      const flowPct = startAumBT > 0.1 ? (flowBT / startAumBT) * 100 : null

      // Earliest fund (seniority)
      const dates = g.funds.map((f) => f.initiationDate).filter(Boolean).sort()
      const years = dates.length ? yearsSince(dates[0], endISO) : null

      return {
        id: canonicalKey,
        name: displayName,
        core,
        aumBT,
        aumTBT: aumBT / 1000,
        flowBT,
        flowPct,
        fundCount: g.funds.length,
        years,
        isGroup: multiType,
        funds: g.funds,
      }
    })
    .sort((a, b) => b.aumBT - a.aumBT)
}

// ── Marketing performance (مارکتینگ صندوق‌ها صفحه) ──────────────────────────
// Compares each fund's actual net flow to what it "deserved" based on its
// start-of-period market share within its category. A fund that attracts
// more than its proportional share outperformed marketing-wise.
//
// Works correctly for both inflow and outflow categories:
//   expectedFlow = marketShare × categoryTotalFlow
//   delta        = actualFlow − expectedFlow
//   relativePerf = delta / |expectedFlow| × 100

const MARKETING_LEVELS = [
  { label: 'بیگ بنگ',    color: '#A78BFA', bg: 'rgba(167,139,250,0.18)', icon: '🚀', score: 5 },
  { label: 'بوم',         color: '#00FF9D', bg: 'rgba(0,255,157,0.14)',   icon: '💥', score: 4 },
  { label: 'بسیار موفق', color: '#00D4FF', bg: 'rgba(0,212,255,0.12)',   icon: '⭐', score: 3 },
  { label: 'موفق',        color: '#60A5FA', bg: 'rgba(96,165,250,0.10)',  icon: '↑',  score: 2 },
  { label: 'بی‌تاثیر',   color: '#8A94A6', bg: 'rgba(138,148,166,0.08)', icon: '→',  score: 1 },
  { label: 'ناموفق',      color: '#FF3B6B', bg: 'rgba(255,59,107,0.12)', icon: '↓',  score: 0 },
]
export { MARKETING_LEVELS }

function marketingLevel(relativePerf) {
  if (relativePerf == null) return null
  if (relativePerf > 100) return MARKETING_LEVELS[0]
  if (relativePerf > 30)  return MARKETING_LEVELS[1]
  if (relativePerf > 0)   return MARKETING_LEVELS[2]
  if (relativePerf > -20) return MARKETING_LEVELS[3]
  if (relativePerf > -50) return MARKETING_LEVELS[4]
  return MARKETING_LEVELS[5]
}

export function computeMarketing(funds, typeId) {
  const catFunds = typeId === 0
    ? funds.filter((f) => !f.isCharity)
    : funds.filter((f) => f.type === typeId && !f.isCharity)

  // Per-fund: flow and implied start AUM
  const enriched = catFunds.map((f) => {
    const estimatedFlow = estimateFundFlowRial(f)
    const flowRial = Number.isFinite(estimatedFlow) ? estimatedFlow : null
    const startAumRial = f.sizeStartRial > 0 ? f.sizeStartRial : null
    return { ...f, flowRial, startAumRial }
  })

  const catStartAum = enriched.reduce((s, f) => s + f.startAumRial, 0)
  const catFlow = enriched.reduce((s, f) => s + f.flowRial, 0)
  const absCatFlow = Math.abs(catFlow)

  return enriched.map((f) => {
    const marketSharePct = catStartAum > 0 ? (f.startAumRial / catStartAum) * 100 : 0
    const expectedFlowRial = (marketSharePct / 100) * catFlow
    const deltaRial = f.flowRial - expectedFlowRial

    // Guard: very small expected flow → avoid divide-by-zero; clamp relative perf
    const absExpected = Math.abs(expectedFlowRial)
    const minDenominator = absCatFlow * 0.001 // 0.1% of category flow
    const denom = Math.max(absExpected, minDenominator)
    const relativePerf = denom > 0 ? (deltaRial / denom) * 100 : 0

    const level = marketingLevel(relativePerf)

    return {
      ...f,
      marketSharePct,
      flowBT: f.flowRial == null ? null : f.flowRial / 1e10,
      expectedFlowBT: f.flowRial == null || f.startAumRial == null ? null : expectedFlowRial / 1e10,
      deltaAbsBT: f.flowRial == null || f.startAumRial == null ? null : deltaRial / 1e10,
      relativePerf: f.flowRial == null || f.startAumRial == null ? null : relativePerf,
      marketingLevel: f.flowRial == null || f.startAumRial == null ? null : level,
      marketingScore: f.flowRial == null || f.startAumRial == null ? null : level?.score ?? 0,
    }
  })
}

// Split fixed-income (type 4) funds into 4 sub-categories:
//   tradeable (ETF) vs issuance/redemption × dividend vs accumulating
export function splitFixedIncome(funds) {
  const fi = funds.filter((f) => f.type === 4)
  return {
    etfDividend:          fi.filter((f) => f.tradeMethod === TRADE_METHOD.ETF && f.dividendDays > 0),
    etfAccumulating:      fi.filter((f) => f.tradeMethod === TRADE_METHOD.ETF && f.dividendDays <= 0),
    issuanceDividend:     fi.filter((f) => f.tradeMethod === TRADE_METHOD.ISSUANCE && f.dividendDays > 0),
    issuanceAccumulating: fi.filter((f) => f.tradeMethod === TRADE_METHOD.ISSUANCE && f.dividendDays <= 0),
    unverified:            fi.filter((f) => f.tradeMethod === TRADE_METHOD.UNVERIFIED),
  }
}

export const cashflowKind = (fund) => Number(fund?.dividendDays) > 0 ? 'dividend' : 'accumulating'

export const cashflowKindLabel = (fund) =>
  cashflowKind(fund) === 'dividend' ? 'تقسیم سودی' : 'جمع شونده'

export const comparableGroupKey = (fund) => `${fund?.type ?? 'unknown'}:${cashflowKind(fund)}`

// ── AUM Segmentation (بخشبندی صندوق‌ها) ─────────────────────────────────────
// Divides funds of a given type into 7 AUM-based segments (Seg1=smallest, Seg7=largest)
// using heptile (7-quantile) breakpoints derived from the actual data distribution.

const TYPE_ABBR = { 4: 'FI', 6: 'EQ', 7: 'MX', 22: 'LV', 5: 'CM', 23: 'IX', 21: 'SC' }

// Segment colors from cool-blue (small) to warm-gold (large)
const SEG_COLORS = [
  '#60A5FA', // Seg1 – blue
  '#34D399', // Seg2 – teal
  '#A78BFA', // Seg3 – violet
  '#00D4FF', // Seg4 – cyan
  '#FBBF24', // Seg5 – amber
  '#F97316', // Seg6 – orange
  '#FF3B6B', // Seg7 – red/gold (mega)
]

function segmentGroup(groupFunds, abbr, colorOffset = 0) {
  const sorted = [...groupFunds].sort((a, b) => b.sizeRial - a.sizeRial)
  const n = sorted.length
  if (n === 0) return []
  const segments = []
  for (let seg = 1; seg <= 7; seg++) {
    const startIdx = Math.floor(((seg - 1) * n) / 7)
    const endIdx   = Math.floor((seg * n) / 7)
    const segFunds = sorted.slice(startIdx, endIdx)
    if (segFunds.length === 0) continue
    const minBT   = segFunds[0].sizeRial / 1e10
    const maxBT   = segFunds[segFunds.length - 1].sizeRial / 1e10
    const totalBT = segFunds.reduce((s, f) => s + f.sizeRial / 1e10, 0)
    segments.push({
      label:   `Seg${seg}-${abbr}`,
      seg,
      color:   SEG_COLORS[(seg - 1 + colorOffset) % SEG_COLORS.length],
      funds:   segFunds,
      count:   segFunds.length,
      minBT,
      maxBT,
      totalBT,
      meanBT: totalBT / segFunds.length,
    })
  }
  return segments
}

export function computeSegmentation(funds, typeId) {
  const abbr = TYPE_ABBR[typeId] ?? 'XX'
  const typeFunds = funds.filter((f) => f.type === typeId && !f.isCharity && f.sizeRial > 0)

  if (typeFunds.length === 0) return []

  // درآمد ثابت: دو گروه جداگانه (تقسیم سودی / جمع‌شونده)
  if (typeId === 4) {
    const dividend     = typeFunds.filter((f) => f.dividendDays > 0)
    const accumulating = typeFunds.filter((f) => f.dividendDays <= 0)
    return [
      ...segmentGroup(dividend,     'FI-تقسیم', 0),
      ...segmentGroup(accumulating, 'FI-جمع',   3),
    ]
  }

  return segmentGroup(typeFunds, abbr, 0)
}

// ── Rankings (رتبه‌بندی بازدهی و AUM) ────────────────────────────────────────
// mode: 'return' | 'aum'
// Returns rows sorted by rank asc, each with: rank, priorRank, rankChange, value
export function computeRankings(currentFunds, priorFunds, typeId, mode, options = {}) {
  const extraFilter = typeof options.filter === 'function' ? options.filter : () => true
  const filter = (arr) =>
    typeId === 0
      ? arr.filter(extraFilter)
      : arr.filter((f) => f.type === typeId && extraFilter(f))

  const getValue =
    mode === 'return'
      ? (f) => (Number.isFinite(f.rangeReturn) && Math.abs(f.rangeReturn) < 10000 ? f.rangeReturn : null)
      : (f) => (f.sizeRial > 0 ? f.sizeRial : null)

  const rank = (arr) => {
    const groups = new Map()
    filter(arr)
      .filter((f) => getValue(f) != null)
      .forEach((f) => {
        const key = comparableGroupKey(f)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(f)
      })

    const rankedGroups = typeId === 0 ? [...groups.values()] : [filter(arr).filter((f) => getValue(f) != null)]
    return rankedGroups.flatMap((group) =>
      group
        .sort((a, b) => getValue(b) - getValue(a))
        .map((f, i) => ({ fundKey: fundIdentityKey(f), rank: i + 1, total: group.length }))
    )
  }

  const currRanked = rank(currentFunds)
  const priorRankMap = new Map(rank(priorFunds).map((r) => [r.fundKey, r]))

  const currById = new Map(filter(currentFunds).map((f) => [fundIdentityKey(f), f]))

  const rankedRows = currRanked.map(({ fundKey, rank: r, total }) => {
    const f = currById.get(fundKey)
    const priorRank = priorRankMap.get(fundKey)?.rank ?? null
    return {
      ...f,
      rank: r,
      totalRanked: total,
      value: getValue(f),
      priorRank,
      rankChange: priorRank != null ? priorRank - r : null,
    }
  })
  const rankedKeys = new Set(currRanked.map((row) => row.fundKey))
  const unrankedRows = filter(currentFunds)
    .filter((fund) => !rankedKeys.has(fundIdentityKey(fund)))
    .map((fund) => ({
      ...fund,
      rank: null,
      totalRanked: currRanked.length,
      value: null,
      priorRank: priorRankMap.get(fundIdentityKey(fund))?.rank ?? null,
      rankChange: null,
    }))
  return [...rankedRows, ...unrankedRows]
}
