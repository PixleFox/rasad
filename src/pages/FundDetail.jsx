import { useEffect, useMemo, useState } from 'react'
import { comparableRangeReturn } from '../lib/fundUnitAdjustments.js'
import { Link, useLocation, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { benchmarkReturns, benchmarkReturnsDate } from '../data/benchmarkReturns'
import { useGoldPortfolioMetrics } from '../hooks/useGoldPortfolioMetrics'
import { useLeveragedPortfolio } from '../hooks/useLeveragedPortfolio'
import { useLiveFundRefresh } from '../hooks/useLiveFundRefresh'
import { commoditySubtype } from '../lib/commodity'
import {
  CATEGORIES,
  FUND_TYPES,
  cleanFundDisplayName,
  estimateFundFlowRial,
  faNum,
  fetchTsetmcFundDetails,
  fetchTsetmcQuality,
  fetchEtfMarketPeriodReturns,
  fmtPercent,
  fmtSize,
  fundIdentityKey,
  fundMarketingPath,
  fundPagePath,
  fundSlugMatches,
  monthsBeforeISO,
  todayISO,
  toJalali,
} from '../lib/fipiran'
import { normalizeFundWebsiteUrl } from '../lib/fundWebsite'
import FundCapacityBadge from '../components/FundCapacityBadge'

const windows = [
  { key: 'm1', label: '۱ ماهه', months: 1 },
  { key: 'm3', label: '۳ ماهه', months: 3 },
  { key: 'm6', label: '۶ ماهه', months: 6 },
  { key: 'y1', label: '۱ ساله', months: 12 },
]

const valid = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))
const positive = (v) => valid(v) && Number(v) > 0 ? Number(v) : null
const bt = (rial) => (valid(rial) ? Number(rial) / 1e10 : null)
const daysBetween = (a, b) => Math.round(Math.abs(new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000)

function normalizeDetailFund(item, snapshotDate) {
  const type = Number(item.type ?? item.fundType)
  const fund = {
    regNo: item.regNo,
    name: cleanFundDisplayName(item.name, { ...item, type }),
    symbol: item.symbol || item.smallSymbolName || null,
    type,
    typeLabel: FUND_TYPES[type] || 'سایر',
    isCharity: type === 17 || String(item.name || '').includes('نیکوکاری'),
    sizeRial: positive(item.sizeRial) ?? positive(item.aum) ?? positive(item.fundSize) ?? positive(item.netAsset),
    manager: item.manager || item.fundManager || '',
    insCode: item.insCode || null,
    units: positive(item.units) ?? positive(item.investedUnits),
    navRet: positive(item.navRet) ?? positive(item.nav) ?? positive(item.cancelNav) ?? positive(item.statisticalNav) ?? positive(item.issueNav),
    statNav: positive(item.statNav) ?? positive(item.statisticalNav) ?? positive(item.nav),
    cancelNav: positive(item.cancelNav) ?? positive(item.nav),
    issueNav: positive(item.issueNav) ?? positive(item.nav),
    oneYearReturn: valid(item.oneYearReturn ?? item.returns?.annual ?? item.annualEfficiency) ? Number(item.oneYearReturn ?? item.returns?.annual ?? item.annualEfficiency) : null,
    monthlyReturn: valid(item.monthlyReturn ?? item.returns?.monthly ?? item.monthlyEfficiency) ? Number(item.monthlyReturn ?? item.returns?.monthly ?? item.monthlyEfficiency) : null,
    quarterlyReturn: valid(item.quarterlyReturn ?? item.returns?.quarterly ?? item.quarterlyEfficiency) ? Number(item.quarterlyReturn ?? item.returns?.quarterly ?? item.quarterlyEfficiency) : null,
    sixMonthReturn: valid(item.sixMonthReturn ?? item.returns?.sixMonth ?? item.sixMonthEfficiency) ? Number(item.sixMonthReturn ?? item.returns?.sixMonth ?? item.sixMonthEfficiency) : null,
    annualReturn: valid(item.annualReturn ?? item.oneYearReturn ?? item.returns?.annual ?? item.annualEfficiency) ? Number(item.annualReturn ?? item.oneYearReturn ?? item.returns?.annual ?? item.annualEfficiency) : null,
    isETF: item.isETF ?? item.typeOfInvest === 'Negotiable',
    dividendDays: Number(item.dividendDays ?? item.dividendIntervalPeriod) || 0,
    initiationDate: item.initiationDate || null,
    investmentManager: item.investmentManager || '',
    custodian: item.custodian || '',
    auditor: item.auditor || '',
    guarantor: item.guarantor && item.guarantor !== '----' ? item.guarantor : '',
    unitsSubDAY: Number(item.unitsSubDAY) || 0,
    unitsRedDAY: Number(item.unitsRedDAY) || 0,
    comp: {
      stock: Number(item.stock ?? item.comp?.stock) || 0,
      bond: Number(item.bond ?? item.comp?.bond) || 0,
      cash: Number(item.cash ?? item.comp?.cash) || 0,
      deposit: Number(item.deposit ?? item.comp?.deposit) || 0,
      other: Number(item.other ?? item.comp?.other) || 0,
      fundUnit: Number(item.fundUnit ?? item.comp?.fundUnit) || 0,
      commodity: Number(item.commodity ?? item.comp?.commodity) || 0,
    },
    website: normalizeFundWebsiteUrl(item.website || item.websiteAddress),
    dataDate: item.dataDate || item._rasadDataDate || null,
    aumDate: item.aumDate || item._rasadAumDate || null,
    aumSource: item.aumSource || item._rasadAumSource || null,
    identitySource: item.identitySource || item._rasadIdentitySource || null,
    unitsSource: item.unitsSource || item._rasadUnitsSource || null,
    navSource: item.navSource || item._rasadNavSource || null,
    returnValue: positive(item.returnValue) ?? positive(item._rasadReturnValue) ?? positive(item.navRet) ?? positive(item.cancelNav) ?? positive(item.statisticalNav) ?? positive(item.issueNav),
    returnValueSource: item.returnValueSource || item.returnSource || item._rasadReturnSource || 'fipiran-nav-fallback',
    returnValueBasis: item.returnValueBasis || item.returnBasis || item._rasadReturnBasis || null,
    returnValueDate: item.returnValueDate || item.returnDate || item._rasadReturnDate || item.dataDate || item._rasadDataDate || snapshotDate,
  }
  return {
    ...fund,
    stale: fund.dataDate !== snapshotDate,
    staleDate: fund.dataDate !== snapshotDate ? fund.dataDate : null,
  }
}

async function fetchSnapshotLiteUncached(date, timeoutMs = 7000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`/api/funds/list?date=${encodeURIComponent(date)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
    if (response.status === 202) throw new Error('داده هنوز در حال آماده‌سازی است')
    if (!response.ok) throw new Error('پاسخ نامعتبر از سرور داده')
    const payload = await response.json()
    const snapshotDate = payload.date || date
    const sourceRows = payload.funds || payload.items || []
    if (!sourceRows.length) throw new Error('داده‌ای برای این بازه پیدا نشد')
    return {
      date: snapshotDate,
      requestedDate: payload.requestedDate || date,
      fetchedAt: payload.fetchedAt || null,
      funds: sourceRows.map((item) => normalizeDetailFund(item, snapshotDate)),
    }
  } catch (error) {
    // Fund pages already carry a prerendered, per-fund fallback. Do not enter the
    // global comparison loader's long retry loop and keep the page waiting.
    throw error
  } finally {
    clearTimeout(timer)
  }
}

async function fetchFundDetail(date, fundId) {
  const response = await fetch(`/api/funds/detail?date=${encodeURIComponent(date)}&id=${encodeURIComponent(fundId)}`)
  if (!response.ok) throw new Error('جزئیات صندوق در دسترس نیست')
  return response.json()
}

const detailSnapshotCache = new Map()
const detailSnapshotInflight = new Map()

function fetchSnapshotLite(date, timeoutMs = 7000) {
  if (detailSnapshotCache.has(date)) return Promise.resolve(detailSnapshotCache.get(date))
  if (detailSnapshotInflight.has(date)) return detailSnapshotInflight.get(date)
  const request = fetchSnapshotLiteUncached(date, timeoutMs)
    .then((snapshot) => {
      detailSnapshotCache.set(date, snapshot)
      return snapshot
    })
  detailSnapshotInflight.set(date, request)
  request.then(
    () => detailSnapshotInflight.delete(date),
    () => detailSnapshotInflight.delete(date),
  )
  return request
}

async function fetchFundMarketQuality(fund) {
  if (!fund?.insCode) return null

  try {
    const quality = await fetchTsetmcQuality(fund.insCode)
    if (quality && (valid(quality.bubblePct) || valid(quality.pLastTrade))) return quality
  } catch {
    // The server-side cache below keeps fund pages useful when TSETMC is unavailable.
  }

  try {
    const response = await fetch(`/api/tsetmc-quality-cache?insCode=${encodeURIComponent(fund.insCode)}`, { cache: 'no-store' })
    if (!response.ok) return null
    const payload = await response.json()
    return payload?.quality || null
  } catch {
    return null
  }
}

async function fetchRangeLite(startISO, endSnap) {
  const startSnap = await fetchSnapshotLite(startISO)
  const startById = new Map(startSnap.funds.map((fund) => [fundIdentityKey(fund), fund]))
  return {
    startDate: startSnap.date,
    endDate: endSnap.date,
    funds: endSnap.funds.map((fund) => {
      const start = startById.get(fundIdentityKey(fund))
      const startValue = positive(start?.returnValue) ?? positive(start?.navRet)
      const endValue = positive(fund.returnValue) ?? positive(fund.navRet)
      const rangeReturn = startValue && endValue ? comparableRangeReturn(start, fund, fundIdentityKey(fund)) : null
      const tsetmcMarket = start?.returnValueSource === 'tsetmc-market' && fund.returnValueSource === 'tsetmc-market'
      return {
        ...fund,
        rangeReturn,
        rangeSource: tsetmcMarket ? 'market' : 'nav',
        marketReturnStartDate: tsetmcMarket ? start.returnValueDate : null,
        marketReturnEndDate: tsetmcMarket ? fund.returnValueDate : null,
        rangeDayCount: daysBetween(startSnap.date, endSnap.date),
        unitsStart: start ? start.units : null,
        sizeStartRial: start?.sizeRial > 0 ? start.sizeRial : null,
        startDataDate: start?.dataDate ?? null,
        startDataStale: Boolean(start?.stale),
      }
    }),
  }
}

const signedBt = (rial) => {
  if (!valid(rial)) return '—'
  const value = bt(rial)
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${faNum(Math.abs(value).toFixed(Math.abs(value) >= 10 ? 0 : 1))} میلیارد تومان`
}

const dailySubscriptionFlowRial = (fund) => {
  const units = Number(fund?.unitsSubDAY || 0) - Number(fund?.unitsRedDAY || 0)
  const nav = Number(fund?.navRet || fund?.cancelNav || fund?.statNav || 0)
  return units && nav > 0 ? units * nav : null
}

const formatTime = (hEven) => {
  const raw = String(Math.trunc(Number(hEven) || 0)).padStart(6, '0')
  return `${raw.slice(0, 2)}:${raw.slice(2, 4)}`
}

const cleanFaText = (value) => String(value || '')
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/\s+/g, ' ')
  .trim()

const peerReturn = (fund) => {
  if (valid(fund.rangeReturn)) return Number(fund.rangeReturn)
  if (valid(fund.monthlyReturn)) return Number(fund.monthlyReturn)
  if (valid(fund.monthlyEfficiency)) return Number(fund.monthlyEfficiency)
  return null
}

const isComparablePeer = (fund, base) => {
  if (Number(fund?.type) !== Number(base?.type)) return false
  if (Number(base?.type) !== 5) return true
  return commoditySubtype(fund) === commoditySubtype(base)
}

const peerGroupLabel = (fund) => {
  if (Number(fund?.type) !== 5) return FUND_TYPES[Number(fund?.type)] || 'هم‌نوع'
  const subtype = commoditySubtype(fund)
  if (subtype === 'gold') return 'طلای هم‌نوع'
  if (subtype === 'silver') return 'نقره هم‌نوع'
  return 'کالایی هم‌نوع'
}

const benchmarkForFund = (fund) => {
  const type = Number(fund?.type)
  const text = cleanFaText(`${fund?.name || ''} ${fund?.symbol || ''}`)
  if ([6, 22, 23].includes(type)) return benchmarkReturns.market
  if (type !== 21) return null
  const rules = [
    [/دارو|دوا|سلامت|شفا|درمان/, 'pharma'],
    [/خودرو|خودران|اتومبیل|قطعه/, 'auto'],
    [/شیمی|پترو|نفت|پالایش|فرآورده|فراورده/, 'chemical'],
    [/فلز|فولاد|مس|معدن|کانه/, 'metals'],
    [/غذا|لبنی|زراعت|کشاورزی|دام/, 'food'],
    [/سیمان|آهک|گچ/, 'cement'],
    [/بانک|اعتبار/, 'bank'],
    [/رایانه|دیجیتال|فناوری|اطلاعات/, 'it'],
    [/ساختمان|املاک|انبوه|مستغل/, 'realEstate'],
    [/سرمایه/, 'investment'],
  ]
  const match = rules.find(([pattern]) => pattern.test(text))
  return match ? benchmarkReturns[match[1]] : benchmarkReturns.equalWeight
}

function setMeta(selector, attrs) {
  let el = document.head.querySelector(selector)
  if (!el) {
    el = document.createElement('meta')
    document.head.appendChild(el)
  }
  Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value))
}

function setJsonLd(id, data) {
  let el = document.head.querySelector(`script[data-fund-jsonld="${id}"]`)
  if (!data) {
    el?.remove()
    return
  }
  if (!el) {
    el = document.createElement('script')
    el.type = 'application/ld+json'
    el.setAttribute('data-fund-jsonld', id)
    document.head.appendChild(el)
  }
  el.textContent = JSON.stringify(data)
}

function MetricCard({ label, value, hint, color = '#00D4FF' }) {
  return (
    <div className="rounded-2xl border border-neon-cyan/10 bg-surface/55 p-4 backdrop-blur-sm">
      <p className="text-xs text-text-muted font-dana mb-2" style={{ fontWeight: 700 }}>{label}</p>
      <p className="text-lg sm:text-xl font-dana tabular-nums" style={{ fontWeight: 900, color, textShadow: `0 0 18px ${color}35` }}>
        {value}
      </p>
      {hint && <p className="text-[0.7rem] text-text-muted/70 font-dana mt-1" style={{ fontWeight: 600 }}>{hint}</p>}
    </div>
  )
}

const allocationPercent = (value) => valid(value) ? `${faNum(Number(value).toFixed(2))}٪` : '—'
const signedPercent = (value) => valid(value)
  ? `${Number(value) >= 0 ? '+' : '−'}${faNum(Math.abs(Number(value)).toFixed(2))}٪`
  : '—'
const metricColor = (value, neutral = '#FDE68A') => !valid(value)
  ? '#8A94A6'
  : neutral || (Math.abs(Number(value)) < 0.1 ? '#8A94A6' : Number(value) > 0 ? '#FF3B6B' : '#00D4FF')
const monthlyChangeHint = (base, change, previousDate) => valid(change)
  ? `${base}؛ نسبت به ${previousDate || 'ماه قبل'} ${Number(change) > 0 ? '+' : ''}${faNum(Number(change).toFixed(2))} واحد درصد`
  : base

function GoldPortfolioPanel({ data }) {
  const sourceDate = data?.goldPortfolioReportDate || data?.goldPortfolioRequestedDate || null
  const sourceHint = data?.goldPortfolioLoading
    ? 'در حال دریافت صورت وضعیت پورتفو…'
    : data?.goldPortfolioStatusDetail || (sourceDate ? `صورت وضعیت پورتفو منتهی به ${sourceDate}` : 'گزارش قابل‌استفاده کدال موجود نیست')
  const bubbleCards = [
    ['درصد شمش', allocationPercent(data?.goldBarAssetPct), monthlyChangeHint('سهم شمش طلا از پورتفوی صندوق', data?.goldBarAssetPctChange, data?.previousGoldPortfolioReportDate), metricColor(data?.goldBarAssetPct)],
    ['درصد سکه', allocationPercent(data?.goldCoinAssetPct), monthlyChangeHint('سهم گواهی سکه از پورتفوی صندوق', data?.goldCoinAssetPctChange, data?.previousGoldPortfolioReportDate), metricColor(data?.goldCoinAssetPct)],
    ['حباب NAV', signedPercent(data?.marketBubble), 'قیمت بازار در برابر NAV ابطال', metricColor(data?.marketBubble, null)],
    ['حباب ذاتی', signedPercent(data?.intrinsicBubble), 'میانگین وزنی حباب شمش و سکه', metricColor(data?.intrinsicBubble, null)],
    ['حباب کل', signedPercent(data?.totalGoldBubble), 'حباب NAV + حباب ذاتی', metricColor(data?.totalGoldBubble, null)],
  ]
  return (
    <section className="mb-6 rounded-3xl border border-amber-300/15 bg-gradient-to-br from-amber-300/[0.07] via-surface/55 to-neon-cyan/[0.04] p-5 backdrop-blur-sm">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>ترکیب طلا و حباب‌های صندوق</h2>
          <p className="text-xs text-text-muted mt-1 font-dana" style={{ fontWeight: 650 }}>{sourceHint}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/gold-fund-bubble/" className="text-xs text-neon-cyan hover:text-white font-dana" style={{ fontWeight: 850 }}>
            جدول حباب همه صندوق‌های طلا
          </Link>
          {data?.goldPortfolioSourceUrl && (
            <a href={data.goldPortfolioSourceUrl} target="_blank" rel="noreferrer" className="text-xs text-amber-200 hover:text-amber-100 font-dana" style={{ fontWeight: 800 }}>
              مشاهده گزارش کدال
            </a>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {bubbleCards.map(([label, value, hint, color]) => (
          <MetricCard key={label} label={label} value={value} hint={hint} color={color} />
        ))}
      </div>
      <p className="mt-4 text-[0.72rem] leading-6 text-text-muted/80 font-dana" style={{ fontWeight: 650 }}>
        حباب ذاتی از وزن واقعی شمش و سکه در آخرین صورت وضعیت پورتفو و قیمت رسمی بورس کالا محاسبه می‌شود؛ حباب کل حاصل جمع حباب NAV و حباب ذاتی است.
      </p>
    </section>
  )
}

function LeveragedPortfolioPanel({ data }) {
  const [expanded, setExpanded] = useState(false)
  const [comparisonMode, setComparisonMode] = useState(false)
  const holdings = data?.holdings || []
  const orderedHoldings = comparisonMode
    ? [...holdings].sort((a, b) => Math.abs(Number(b.assetPctChange || 0)) - Math.abs(Number(a.assetPctChange || 0)))
    : holdings
  const visible = expanded ? orderedHoldings : orderedHoldings.slice(0, 12)
  const sourceDate = data?.reportEndDate || data?.requestedReportEndDate || null
  const sourceHint = data?.loading
    ? 'در حال دریافت صورت وضعیت پورتفو…'
    : data?.status === 'ok' && sourceDate
      ? `${data?.isDateFallback ? 'نزدیک‌ترین گزارش کدال' : 'صورت وضعیت پورتفو'} منتهی به ${sourceDate}`
      : data?.statusDetail || 'گزارش قابل‌استفاده کدال موجود نیست'
  return (
    <section className="mb-6 rounded-3xl border border-neon-pink/15 bg-gradient-to-br from-neon-pink/[0.07] via-surface/55 to-neon-violet/[0.04] p-5 backdrop-blur-sm">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>ریز سهام پورتفوی صندوق</h2>
          <p className="text-xs text-text-muted mt-1 font-dana" style={{ fontWeight: 650 }}>{sourceHint}</p>
        </div>
        <div className="flex flex-wrap gap-2">{data?.hasNewReport && <button type="button" onClick={() => setComparisonMode((value) => !value)} className={`rounded-xl border px-3 py-2 text-xs font-dana ${comparisonMode ? 'border-neon-pink/35 bg-neon-pink/[0.12] text-neon-pink' : 'border-white/10 bg-white/[0.035] text-text-muted'}`} style={{ fontWeight: 850 }}>{comparisonMode ? 'مرتب‌سازی بر اساس وزن فعلی' : 'بیشترین تغییر نسبت به ماه قبل'}</button>}{data?.sourceUrl && <a href={data.sourceUrl} target="_blank" rel="noreferrer" className="px-2 py-2 text-xs text-neon-pink hover:text-pink-200 font-dana" style={{ fontWeight: 800 }}>مشاهده گزارش کدال</a>}</div>
      </div>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <MetricCard label="تعداد نمادهای سهامی" value={valid(data?.holdingCount) ? faNum(data.holdingCount) : data?.loading ? '…' : '—'} hint="ردیف‌های دارای مانده مثبت" color="#FF6B9E" />
        <MetricCard label="سهم سهام از کل دارایی" value={allocationPercent(data?.stockAssetPct)} hint="جمع درصد ردیف‌های سهام" color="#A78BFA" />
      </div>
      {visible.length ? (
        <>
          <div className="space-y-2 md:hidden">{visible.map((holding, index) => <article key={`${holding.name}-${holding.symbol || ''}-${index}`} className="rounded-xl border border-white/8 bg-black/15 p-3"><div className="flex items-start justify-between gap-3"><strong className="text-xs text-white">{holding.name}{holding.symbol && <span className="mr-1 text-neon-cyan">({holding.symbol})</span>}</strong><span className="shrink-0 text-xs text-neon-pink">{allocationPercent(holding.assetPct)}</span></div><div className="mt-3 grid grid-cols-2 gap-2 text-[0.62rem]"><span className="text-text-muted">تغییر وزن: <b className={Number(holding.assetPctChange) > 0 ? 'text-rose-300' : 'text-cyan-300'}>{valid(holding.assetPctChange) ? `${Number(holding.assetPctChange) > 0 ? '+' : ''}${faNum(Number(holding.assetPctChange).toFixed(2))}` : '—'}</b></span><span className="text-text-muted">ارزش: {valid(holding.marketValue) ? `${faNum((Number(holding.marketValue) / 1e10).toFixed(1))} میلیارد` : '—'}</span></div></article>)}</div>
          <div className="hidden overflow-x-auto rounded-2xl border border-white/8 md:block">
            <table className="w-full min-w-[980px] text-sm font-dana">
              <thead className="bg-white/[0.045] text-text-muted">
                <tr><th className="px-4 py-3 text-right">سهم</th><th className="px-4 py-3 text-left">تعداد فعلی</th><th className="px-4 py-3 text-left">تغییر تعداد</th><th className="px-4 py-3 text-left">درصد ماه قبل</th><th className="px-4 py-3 text-left">درصد فعلی</th><th className="px-4 py-3 text-left">تغییر وزن</th><th className="px-4 py-3 text-left">ارزش بازار</th></tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {visible.map((holding, index) => (
                  <tr key={`${holding.name}-${holding.symbol || ''}-${index}`} className="hover:bg-white/[0.025]">
                    <td className="px-4 py-3 text-white"><span style={{ fontWeight: 800 }}>{holding.name}</span>{holding.symbol && <span className="mr-2 text-xs text-neon-cyan">({holding.symbol})</span>}{holding.changeStatus === 'new' && <small className="mr-2 rounded-full bg-rose-300/10 px-2 py-0.5 text-rose-300">خرید جدید</small>}{holding.changeStatus === 'exited' && <small className="mr-2 rounded-full bg-cyan-300/10 px-2 py-0.5 text-cyan-300">خروج کامل</small>}</td>
                    <td className="px-4 py-3 text-left tabular-nums text-text-primary">{faNum(Math.round(Number(holding.quantity || 0)))}</td>
                    <td className={`px-4 py-3 text-left tabular-nums ${Number(holding.quantityChange) > 0 ? 'text-rose-300' : Number(holding.quantityChange) < 0 ? 'text-cyan-300' : 'text-text-muted'}`}>{valid(holding.quantityChange) ? `${Number(holding.quantityChange) > 0 ? '+' : ''}${faNum(Math.round(Number(holding.quantityChange)))}` : '—'}</td>
                    <td className="px-4 py-3 text-left tabular-nums text-text-muted">{allocationPercent(holding.previousAssetPct)}</td>
                    <td className="px-4 py-3 text-left tabular-nums text-neon-pink" style={{ fontWeight: 850 }}>{allocationPercent(holding.assetPct)}</td>
                    <td className={`px-4 py-3 text-left tabular-nums ${Number(holding.assetPctChange) > 0 ? 'text-rose-300' : Number(holding.assetPctChange) < 0 ? 'text-cyan-300' : 'text-text-muted'}`} style={{ fontWeight: 850 }}>{valid(holding.assetPctChange) ? `${Number(holding.assetPctChange) > 0 ? '+' : ''}${faNum(Number(holding.assetPctChange).toFixed(2))} واحد درصد` : '—'}</td>
                    <td className="px-4 py-3 text-left tabular-nums text-text-muted">{valid(holding.marketValue) ? `${faNum((Number(holding.marketValue) / 1e10).toFixed(1))} میلیارد تومان` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {holdings.length > 12 && <button type="button" onClick={() => setExpanded((value) => !value)} className="mt-3 rounded-xl border border-neon-pink/20 bg-neon-pink/[0.06] px-4 py-2 text-xs text-neon-pink font-dana hover:bg-neon-pink/[0.1]" style={{ fontWeight: 850 }}>{expanded ? 'نمایش ۱۲ سهم اول' : `نمایش همه ${faNum(holdings.length)} سهم`}</button>}
        </>
      ) : !data?.loading && <p className="rounded-2xl border border-white/5 bg-white/[0.02] p-4 text-sm text-text-muted">ریز سهام قابل‌استفاده برای این گزارش موجود نیست.</p>}
      <p className="mt-4 text-[0.72rem] leading-6 text-text-muted/80 font-dana" style={{ fontWeight: 650 }}>تعداد و درصد هر سهم از آخرین صورت وضعیت پورتفوی منتشرشده در کدال استخراج شده است؛ {data?.hasNewReport ? `تغییرات با گزارش ${data.previousReportEndDate} مقایسه شده‌اند. ` : 'تا انتشار گزارش جدید، تغییر ماهانه نمایش داده نمی‌شود. '}قراردادهای مشتقه از جدول سهام کنار گذاشته می‌شوند.</p>
    </section>
  )
}

function PercentBar({ item }) {
  const value = valid(item.return) ? Number(item.return) : null
  const avg = valid(item.avg) ? Number(item.avg) : null
  const color = value == null ? '#8A94A6' : value >= 0 ? '#00FF9D' : '#FF3B6B'
  const width = value == null ? 0 : Math.max(6, Math.min(100, Math.abs(value) * 4))
  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.025] p-3">
      <div className="flex items-center justify-between gap-3 mb-2">
        <span className="text-sm text-text-primary font-dana" style={{ fontWeight: 800 }}>{item.label}</span>
        <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 900, color }}>{fmtPercent(value)}</span>
      </div>
      <div className="h-2 rounded-full bg-white/5 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${width}%`, background: color, boxShadow: `0 0 16px ${color}70` }} />
      </div>
      <p className="text-[0.68rem] text-text-muted/70 mt-2 font-dana" style={{ fontWeight: 600 }}>
        میانگین هم‌گروه: {fmtPercent(avg)}
      </p>
    </div>
  )
}

function ReturnChart({ items }) {
  const points = items
    .map((item, index) => ({ ...item, index, value: valid(item.return) ? Number(item.return) : null }))
    .filter((item) => item.value !== null)
  const values = points.map((p) => p.value)
  const min = Math.min(0, ...values)
  const max = Math.max(0, ...values)
  const span = max - min || 1
  const toX = (index) => 42 + (index / Math.max(items.length - 1, 1)) * 476
  const toY = (value) => 204 - ((value - min) / span) * 142
  const d = points.map((p, i) => `${i ? 'L' : 'M'} ${toX(p.index)} ${toY(p.value)}`).join(' ')
  const zeroY = toY(0)

  return (
    <div className="rounded-3xl border border-neon-cyan/10 bg-surface/45 p-5 backdrop-blur-sm">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>نمودار بازدهی</h2>
          <p className="text-xs text-text-muted mt-1 font-dana" style={{ fontWeight: 650 }}>نمای فشرده عملکرد صندوق در بازه‌های کلیدی</p>
        </div>
        <span className="rounded-full border border-neon-green/20 bg-neon-green/10 px-3 py-1 text-xs text-neon-green font-dana" style={{ fontWeight: 850 }}>
          {fmtPercent(items[0]?.return)} ماهانه
        </span>
      </div>
      <svg viewBox="0 0 560 250" className="w-full h-56 overflow-visible" role="img" aria-label="نمودار بازدهی صندوق">
        <defs>
          <linearGradient id="fundReturnGlow" x1="0" x2="1">
            <stop offset="0%" stopColor="#7C3AED" />
            <stop offset="55%" stopColor="#00D4FF" />
            <stop offset="100%" stopColor="#00FF9D" />
          </linearGradient>
          <filter id="returnGlow">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        {[0, 1, 2, 3].map((i) => (
          <line key={i} x1="32" x2="530" y1={62 + i * 47} y2={62 + i * 47} stroke="rgba(255,255,255,.06)" />
        ))}
        <line x1="32" x2="530" y1={zeroY} y2={zeroY} stroke="rgba(138,148,166,.22)" strokeDasharray="6 8" />
        {d && <path d={d} fill="none" stroke="url(#fundReturnGlow)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" filter="url(#returnGlow)" />}
        {points.map((p) => (
          <g key={p.label}>
            <circle cx={toX(p.index)} cy={toY(p.value)} r="7" fill={p.value >= 0 ? '#00FF9D' : '#FF3B6B'} stroke="#07101c" strokeWidth="4" />
            <text x={toX(p.index)} y={toY(p.value) - 16} textAnchor="middle" fill={p.value >= 0 ? '#00FF9D' : '#FF3B6B'} fontSize="20" fontWeight="900">
              {fmtPercent(p.value)}
            </text>
          </g>
        ))}
        {items.map((item, index) => (
          <text key={item.label} x={toX(index)} y="236" textAnchor="middle" fill="#8A94A6" fontSize="18" fontWeight="800">{item.label}</text>
        ))}
      </svg>
    </div>
  )
}

function BenchmarkChart({ items, benchmark, peerLabel = 'هم‌نوع' }) {
  const rows = items.map((item) => ({
    key: item.label,
    fund: valid(item.return) ? Number(item.return) : null,
    avg: valid(item.avg) ? Number(item.avg) : null,
    benchmark: valid(benchmark?.returns?.[item.key]) ? Number(benchmark.returns[item.key]) : null,
  }))
  const values = rows.flatMap((row) => [row.fund, row.avg, row.benchmark]).filter((value) => valid(value))
  const maxAbs = Math.max(1, ...values.map((value) => Math.abs(Number(value))))
  const bar = (value, color) => {
    const missing = !valid(value)
    const width = missing ? 3 : Math.max(6, Math.min(100, Math.abs(Number(value)) / maxAbs * 100))
    return (
      <div className="flex items-center gap-2">
        <span className="w-20 text-[0.68rem] text-left font-dana tabular-nums" style={{ color: missing ? '#8A94A6' : color, fontWeight: 850 }}>
          {missing ? '—' : fmtPercent(Number(value))}
        </span>
        <div className="flex-1 h-2 rounded-full bg-white/5 overflow-hidden">
          <div className="h-full rounded-full" style={{ width: `${width}%`, background: missing ? '#8A94A655' : color, boxShadow: missing ? 'none' : `0 0 14px ${color}70` }} />
        </div>
      </div>
    )
  }
  return (
    <div className="rounded-3xl border border-neon-cyan/10 bg-surface/45 p-5 backdrop-blur-sm">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-5">
        <div>
          <h2 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>مقایسه بازدهی</h2>
          <p className="text-xs text-text-muted mt-1 font-dana leading-6" style={{ fontWeight: 650 }}>
            صندوق در برابر میانگین {peerLabel}{benchmark ? ` و ${benchmark.label}` : ''}
          </p>
        </div>
        {benchmark && (
          <span className="rounded-full border border-neon-violet/25 bg-neon-violet/10 px-3 py-1 text-[0.68rem] text-neon-violet font-dana" style={{ fontWeight: 850 }}>
            شاخص: {benchmark.source} · {benchmarkReturnsDate}
          </span>
        )}
      </div>
      <div className="space-y-4">
        {rows.map((row) => (
          <div key={row.key} className="grid md:grid-cols-[80px_1fr] gap-2 md:items-center rounded-2xl border border-white/5 bg-white/[0.02] p-3">
            <span className="text-sm text-white font-dana" style={{ fontWeight: 900 }}>{row.key}</span>
            <div className="space-y-2">
              <div className="grid grid-cols-[78px_1fr] items-center gap-2">
                <span className="text-[0.68rem] text-neon-green font-dana" style={{ fontWeight: 800 }}>صندوق</span>
                {bar(row.fund, '#00FF9D')}
              </div>
              <div className="grid grid-cols-[78px_1fr] items-center gap-2">
                <span className="text-[0.68rem] text-neon-cyan font-dana" style={{ fontWeight: 800 }}>{peerLabel}</span>
                {bar(row.avg, '#00D4FF')}
              </div>
              {benchmark && (
                <div className="grid grid-cols-[78px_1fr] items-center gap-2">
                  <span className="text-[0.68rem] text-neon-violet font-dana" style={{ fontWeight: 800 }}>شاخص</span>
                  {bar(row.benchmark, '#7C3AED')}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function CompositionChart({ fund }) {
  const items = [
    { label: 'سهام', value: fund.comp?.stock, color: '#00D4FF' },
    { label: 'اوراق', value: fund.comp?.bond, color: '#00FF9D' },
    { label: 'سپرده', value: fund.comp?.deposit, color: '#FBBF24' },
    { label: 'نقد', value: fund.comp?.cash, color: '#7C3AED' },
    { label: 'واحد صندوق', value: fund.comp?.fundUnit, color: '#38BDF8' },
    { label: 'کالا', value: fund.comp?.commodity, color: '#F59E0B' },
    { label: 'سایر', value: fund.comp?.other, color: '#FF3B6B' },
  ].filter((item) => valid(item.value) && Number(item.value) > 0.05)
  const total = items.reduce((sum, item) => sum + Number(item.value), 0) || 1
  const majorItems = items.filter((item) => Number(item.value) >= 5)
  const minorItems = items.filter((item) => Number(item.value) < 5)
  let offset = 25
  return (
    <div className="rounded-3xl border border-neon-violet/15 bg-surface/45 p-5 backdrop-blur-sm">
      <h2 className="text-xl text-white font-dana mb-1" style={{ fontWeight: 900 }}>ترکیب دارایی</h2>
      <p className="text-xs text-text-muted mb-4 font-dana" style={{ fontWeight: 650 }}>برای فهم سریع جنس ریسک صندوق</p>
      <div className="flex flex-col sm:flex-row items-center gap-5">
        <div className="relative w-40 h-40 shrink-0">
          <svg viewBox="0 0 42 42" className="w-full h-full -rotate-90">
            <circle cx="21" cy="21" r="15.9" fill="transparent" stroke="rgba(255,255,255,.06)" strokeWidth="6" />
            {items.map((item) => {
              const dash = (Number(item.value) / total) * 100
              const circle = <circle key={item.label} cx="21" cy="21" r="15.9" fill="transparent" stroke={item.color} strokeWidth="6" strokeDasharray={`${dash} ${100 - dash}`} strokeDashoffset={offset} strokeLinecap="round" />
              offset -= dash
              return circle
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-white text-2xl font-dana" style={{ fontWeight: 950 }}>{items.length}</span>
            <span className="text-text-muted text-[0.65rem]">طبقه دارایی</span>
          </div>
        </div>
        <div className="w-full space-y-2">
          {items.length ? items.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-sm text-text-primary font-dana" style={{ fontWeight: 750 }}>
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: item.color, boxShadow: `0 0 12px ${item.color}` }} />
                {item.label}
              </span>
              <span className="text-sm tabular-nums font-dana" style={{ color: item.color, fontWeight: 900 }}>{fmtPercent(Number(item.value))}</span>
            </div>
          )) : <p className="text-sm text-text-muted">ترکیب دارایی برای این صندوق در داده فعلی موجود نیست.</p>}
          {items.length > 0 && (
            <div className="grid grid-cols-2 gap-2 pt-2">
              <div className="rounded-xl border border-white/6 bg-white/[0.025] p-2">
                <p className="text-[0.65rem] text-text-muted mb-1">ترکیب عمده</p>
                <p className="text-xs text-text-primary leading-6">{majorItems.map((item) => item.label).join('، ') || '—'}</p>
              </div>
              <div className="rounded-xl border border-white/6 bg-white/[0.025] p-2">
                <p className="text-[0.65rem] text-text-muted mb-1">ترکیب خرد</p>
                <p className="text-xs text-text-primary leading-6">{minorItems.map((item) => item.label).join('، ') || '—'}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function FlowMiniChart({ items, currentFlow, flowLabel = 'ماهانه' }) {
  const rows = items.map((item) => ({ ...item, value: valid(item.flow) ? Number(item.flow) / 1e10 : null }))
  const maxAbs = Math.max(1, ...rows.map((row) => Math.abs(row.value || 0)))
  return (
    <div className="rounded-3xl border border-neon-green/10 bg-surface/45 p-5">
      <h2 className="text-xl text-white font-dana mb-1" style={{ fontWeight: 900 }}>نمودار جریان پول</h2>
      <p className="text-xs text-text-muted mb-4 font-dana" style={{ fontWeight: 650 }}>ورود/خروج پول، به میلیارد تومان · {flowLabel}</p>
      <div className="flex items-end gap-3 h-44 border-b border-white/10 pb-2">
        {rows.map((row) => {
          const h = row.value === null ? 8 : Math.max(10, Math.abs(row.value) / maxAbs * 130)
          const positive = (row.value || 0) >= 0
          const color = row.value === null ? '#8A94A6' : positive ? '#00FF9D' : '#FF3B6B'
          return (
            <div key={row.label} className="flex-1 flex flex-col items-center justify-end gap-2">
              <span className="text-[0.65rem] font-dana tabular-nums" style={{ color, fontWeight: 850 }}>{row.value === null ? '—' : faNum(row.value.toFixed(Math.abs(row.value) >= 10 ? 0 : 1))}</span>
              <div className="w-full max-w-16 rounded-t-xl" style={{ height: h, background: `linear-gradient(180deg, ${color}, ${color}33)`, boxShadow: `0 0 16px ${color}45` }} />
              <span className="text-[0.65rem] text-text-muted font-dana" style={{ fontWeight: 750 }}>{row.label}</span>
            </div>
          )
        })}
      </div>
      <p className="text-text-muted text-sm leading-8 font-dana mt-4" style={{ fontWeight: 650 }}>
        برآورد جریان پول {flowLabel} این صندوق {signedBt(currentFlow)} است.
      </p>
    </div>
  )
}

function PriceChart({ details }) {
  const rows = (details?.daily || []).slice(-45)
  const values = rows.map((row) => Number(row.pClosing)).filter((v) => v > 0)
  if (!values.length) {
    return <EmptyPanel title="نمودار قیمتی" text="داده قیمتی قابل نمایش برای این نماد موجود نیست." />
  }
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const toX = (i) => 34 + (i / Math.max(rows.length - 1, 1)) * 486
  const toY = (v) => 194 - ((v - min) / span) * 132
  const d = rows.map((row, i) => `${i ? 'L' : 'M'} ${toX(i)} ${toY(Number(row.pClosing))}`).join(' ')
  const dateLabel = (dEven) => {
    const value = String(dEven || '')
    if (value.length !== 8) return '—'
    return toJalali(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`).replace(/۱۴۰۵|۱۴۰۴/g, '').trim()
  }
  const tickIndexes = [...new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1].filter((i) => i >= 0))]
  return (
    <div className="min-w-0 overflow-hidden rounded-3xl border border-neon-cyan/10 bg-surface/45 p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>نمودار قیمتی</h2>
          <p className="text-xs text-text-muted mt-1">قیمت پایانی، آخرین روزهای معاملاتی</p>
        </div>
        <span className="text-neon-cyan font-dana tabular-nums" style={{ fontWeight: 900 }}>{faNum(values.at(-1))}</span>
      </div>
      <svg viewBox="0 0 560 230" className="block w-full max-w-full h-52">
        {[0, 1, 2].map((i) => <line key={i} x1="28" x2="530" y1={62 + i * 52} y2={62 + i * 52} stroke="rgba(255,255,255,.06)" />)}
        <path d={d} fill="none" stroke="#00D4FF" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" style={{ filter: 'drop-shadow(0 0 10px rgba(0,212,255,.45))' }} />
        {tickIndexes.map((i) => (
          <g key={i}>
            <circle cx={toX(i)} cy={toY(Number(rows[i].pClosing))} r="4" fill="#00D4FF" />
            <text x={toX(i)} y="222" textAnchor="middle" fill="#8A94A6" fontSize="14" fontWeight="700">{dateLabel(rows[i].dEven)}</text>
          </g>
        ))}
        <text x="32" y="35" fill="#8A94A6" fontSize="16">{faNum(max)}</text>
        <text x="32" y="210" fill="#8A94A6" fontSize="16">{faNum(min)}</text>
      </svg>
    </div>
  )
}

function OrderBook({ details }) {
  const rows = details?.bestLimits || []
  const best = rows[0] || null
  const spread = best && valid(best.pMeOf) && valid(best.pMeDem) ? Number(best.pMeOf) - Number(best.pMeDem) : null
  const bidValue = rows.reduce((sum, row) => sum + (Number(row.qTitMeDem || 0) * Number(row.pMeDem || 0)), 0) / 1e10
  const askValue = rows.reduce((sum, row) => sum + (Number(row.qTitMeOf || 0) * Number(row.pMeOf || 0)), 0) / 1e10
  const totalDepth = Math.max(1, bidValue + askValue)
  return (
    <div className="min-w-0 overflow-hidden rounded-3xl border border-neon-cyan/10 bg-surface/45 p-5">
      <h2 className="text-xl text-white font-dana mb-4" style={{ fontWeight: 900 }}>تابلو عرضه و تقاضا</h2>
      {rows.length ? (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-2">
            <MetricCard label="بهترین خرید" value={faNum(best?.pMeDem)} color="#00FF9D" hint={faNum(best?.qTitMeDem) + ' واحد'} />
            <MetricCard label="شکاف مظنه" value={valid(spread) ? faNum(spread) : '—'} color="#00D4FF" hint="فروش − خرید" />
            <MetricCard label="بهترین فروش" value={faNum(best?.pMeOf)} color="#FF3B6B" hint={faNum(best?.qTitMeOf) + ' واحد'} />
          </div>
          <div className="rounded-2xl border border-white/8 bg-white/[0.025] p-3">
            <div className="mb-2 flex items-center justify-between text-xs text-text-muted">
              <span>عمق خرید: <b className="text-neon-green">{faNum(bidValue.toFixed(1))}</b> میلیارد تومان</span>
              <span>عمق فروش: <b className="text-neon-pink">{faNum(askValue.toFixed(1))}</b> میلیارد تومان</span>
            </div>
            <div className="flex h-3 overflow-hidden rounded-full bg-white/5">
              <div style={{ width: `${(bidValue / totalDepth) * 100}%` }} className="bg-neon-green shadow-[0_0_14px_rgba(0,255,157,.45)]" />
              <div style={{ width: `${(askValue / totalDepth) * 100}%` }} className="bg-neon-pink shadow-[0_0_14px_rgba(255,59,107,.45)]" />
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-white/8">
            <div className="grid min-w-0 grid-cols-5 bg-white/[0.04] px-2 py-2 text-[0.55rem] text-text-muted font-dana sm:px-3 sm:text-xs">
              <span>ردیف</span><span>حجم خرید</span><span>قیمت خرید</span><span>قیمت فروش</span><span>حجم فروش</span>
            </div>
            {rows.map((row) => (
              <div key={row.number} className="grid min-w-0 grid-cols-5 px-2 py-2 text-[0.58rem] sm:px-3 sm:text-sm border-t border-white/6 font-dana tabular-nums">
                <span className="text-text-muted">{faNum(row.number)}</span>
                <span className="text-neon-green">{faNum(row.qTitMeDem)}</span>
                <span className="text-neon-green">{faNum(row.pMeDem)}</span>
                <span className="text-neon-pink">{faNum(row.pMeOf)}</span>
                <span className="text-neon-pink">{faNum(row.qTitMeOf)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : <p className="text-sm text-text-muted">داده عرضه و تقاضا برای این نماد موجود نیست.</p>}
    </div>
  )
}

function ClientTypePanel({ details }) {
  const c = details?.clientType
  if (!c) return <EmptyPanel title="معاملات حقیقی و حقوقی" text="داده تفکیکی حقیقی/حقوقی برای این نماد موجود نیست." />
  const rows = [
    ['خرید حقیقی', c.buy_I_Volume, c.buy_CountI, '#00FF9D'],
    ['فروش حقیقی', c.sell_I_Volume, c.sell_CountI, '#FF3B6B'],
    ['خرید حقوقی', c.buy_N_Volume, c.buy_CountN, '#00D4FF'],
    ['فروش حقوقی', c.sell_N_Volume, c.sell_CountN, '#FBBF24'],
  ]
  const hasReliableRows = rows.some(([, volume, count]) => Number(volume) > 0 || Number(count) > 0)
  if (!hasReliableRows) return <EmptyPanel title="معاملات حقیقی و حقوقی" text="منبع بازار برای این نماد داده تفکیکی معتبری برنگردانده است؛ صفر نمایش داده نمی‌شود چون نبود داده با معامله صفر یکسان نیست." />
  return (
    <div className="min-w-0 overflow-hidden rounded-3xl border border-neon-violet/15 bg-surface/45 p-5">
      <h2 className="text-lg sm:text-xl text-white font-dana mb-1 break-words" style={{ fontWeight: 900 }}>معاملات تفکیکی اشخاص حقیقی و حقوقی</h2>
      <p className="text-xs text-text-muted mb-4">خالص حقیقی: <span className={details.clientNetValueBT >= 0 ? 'text-neon-green' : 'text-neon-pink'}>{valid(details.clientNetValueBT) ? `${faNum(details.clientNetValueBT.toFixed(1))} میلیارد تومان` : '—'}</span></p>
      <div className="grid sm:grid-cols-2 gap-3">
        {rows.map(([label, volume, count, color]) => (
          <div key={label} className="rounded-2xl border border-white/6 bg-white/[0.025] p-3">
            <p className="text-xs text-text-muted mb-1">{label}</p>
            <p className="text-lg font-dana tabular-nums" style={{ color, fontWeight: 900 }}>{faNum(volume)}</p>
            <p className="text-[0.7rem] text-text-muted mt-1">{faNum(count)} کد</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function ShareholdersPanel({ details }) {
  const rows = details?.shareholders || []
  const maxPct = Math.max(1, ...rows.map((row) => Number(row.perOfShares || 0)))
  return (
    <div className="min-w-0 overflow-hidden rounded-3xl border border-neon-green/10 bg-surface/45 p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>سهامداران عمده</h2>
        {rows.length ? <span className="rounded-full border border-neon-green/20 bg-neon-green/10 px-3 py-1 text-xs text-neon-green">{faNum(rows.length)} ردیف</span> : null}
      </div>
      {rows.length ? (
        <div className="space-y-2">
          {rows.slice(0, 6).map((row, index) => (
            <div key={`${row.shareHolderShareID || index}`} className="rounded-xl border border-white/6 bg-white/[0.025] px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-text-primary font-dana truncate" style={{ fontWeight: 800 }}>{cleanFaText(row.shareHolderName)}</span>
                <span className="text-neon-cyan text-sm font-dana tabular-nums" style={{ fontWeight: 900 }}>{fmtPercent(Number(row.perOfShares))}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/5">
                <div className="h-full rounded-full bg-neon-cyan shadow-[0_0_12px_rgba(0,212,255,.45)]" style={{ width: `${Math.max(4, (Number(row.perOfShares || 0) / maxPct) * 100)}%` }} />
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-[0.7rem] text-text-muted">
                <span>تعداد: {faNum(row.numberOfShares)}</span>
                {valid(row.changeAmount) && Number(row.changeAmount) !== 0 ? (
                  <span className={Number(row.changeAmount) > 0 ? 'text-neon-green' : 'text-neon-pink'}>
                    تغییر: {Number(row.changeAmount) > 0 ? '+' : '−'}{faNum(Math.abs(Number(row.changeAmount)))}
                  </span>
                ) : <span>بدون تغییر مهم</span>}
              </div>
            </div>
          ))}
        </div>
      ) : <p className="text-sm text-text-muted">داده سهامداران عمده برای این نماد موجود نیست.</p>}
    </div>
  )
}

function EmptyPanel({ title, text }) {
  return (
    <div className="rounded-3xl border border-white/8 bg-surface/45 p-5">
      <h2 className="text-xl text-white font-dana mb-2" style={{ fontWeight: 900 }}>{title}</h2>
      <p className="text-sm text-text-muted">{text}</p>
    </div>
  )
}

function LoadingPanel({ title, text = 'در حال دریافت آخرین داده…' }) {
  return (
    <div className="rounded-3xl border border-neon-cyan/10 bg-surface/45 p-5 animate-pulse">
      <h2 className="text-lg text-white font-dana mb-3" style={{ fontWeight: 900 }}>{title}</h2>
      <div className="h-4 w-2/3 rounded-full bg-white/8 mb-2" />
      <p className="text-xs text-text-muted">{text}</p>
    </div>
  )
}

function SectionTitle({ eyebrow, title, description, aside }) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="mb-1 text-[0.68rem] text-neon-cyan font-dana" style={{ fontWeight: 900 }}>{eyebrow}</p>}
        <h2 className="text-2xl text-white font-dana sm:text-3xl" style={{ fontWeight: 950 }}>{title}</h2>
        {description && <p className="mt-2 max-w-2xl text-xs leading-6 text-text-muted font-dana" style={{ fontWeight: 650 }}>{description}</p>}
      </div>
      {aside}
    </div>
  )
}

function DecisionTile({ number, title, value, verdict, color = '#00D4FF', loading = false }) {
  return (
    <article className="group relative overflow-hidden rounded-2xl border bg-[#0c1928] p-4 shadow-[0_12px_32px_rgba(0,0,0,.18)] transition-transform hover:-translate-y-0.5" style={{ borderColor: `${color}55` }}>
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }} />
      <span className="absolute left-3 top-2 text-4xl font-black text-white/[0.055]">{number}</span>
      <p className="mb-3 text-xs text-[#b9c5d5] font-dana" style={{ fontWeight: 900 }}>{title}</p>
      <p className="min-h-9 text-2xl text-white font-dana tabular-nums lg:text-[1.75rem]" style={{ fontWeight: 950, textShadow: '0 2px 14px rgba(0,0,0,.55)' }}>
        {loading ? <span className="inline-block h-6 w-20 animate-pulse rounded-lg bg-white/8" /> : value}
      </p>
      <p className="mt-2 min-h-10 text-xs leading-6 text-[#9eacc0] font-dana" style={{ fontWeight: 750 }}>{verdict}</p>
    </article>
  )
}

function InflationPowerCard({ annualReturn, goldFundReturn, verdict }) {
  const [amount, setAmount] = useState(500)
  const [inflation, setInflation] = useState(null)
  const [markets, setMarkets] = useState(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/inflation/latest')
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => { if (!cancelled && valid(payload?.point_to_point)) setInflation(payload) })
      .catch(() => {})
    fetch('/api/market-benchmarks/latest')
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => { if (!cancelled && payload?.markets) setMarkets(payload) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  const fundReturn = valid(annualReturn) ? Number(annualReturn) : null
  const inflationReturn = valid(inflation?.point_to_point) ? Number(inflation.point_to_point) : null
  const fundValue = fundReturn === null ? null : amount * (1 + fundReturn / 100)
  const inflationLine = inflationReturn === null ? null : amount * (1 + inflationReturn / 100)
  const realReturn = fundReturn === null || inflationReturn === null ? null : ((1 + fundReturn / 100) / (1 + inflationReturn / 100) - 1) * 100
  const difference = fundValue === null || inflationLine === null ? null : fundValue - inflationLine
  const winning = valid(difference) && difference >= 0
  const comparisonItems = [
    { key: 'fund', label: 'این صندوق', returnPct: fundReturn, color: '#00FF9D' },
    { key: 'stock-index', label: 'شاخص کل', returnPct: valid(markets?.markets?.stockIndex?.returnPct) ? Number(markets.markets.stockIndex.returnPct) : null, color: '#C084FC' },
    { key: 'gold-fund', label: 'صندوق طلا', returnPct: valid(goldFundReturn) ? Number(goldFundReturn) : null, color: '#00D4FF' },
    { key: 'gold', label: 'طلای ۱۸', returnPct: valid(markets?.markets?.gold?.returnPct) ? Number(markets.markets.gold.returnPct) : null, color: '#F6C85F' },
    { key: 'usd', label: 'دلار', returnPct: valid(markets?.markets?.usd?.returnPct) ? Number(markets.markets.usd.returnPct) : null, color: '#60A5FA' },
    { key: 'bitcoin', label: 'بیت‌کوین', returnPct: valid(markets?.markets?.bitcoin?.returnPct) ? Number(markets.markets.bitcoin.returnPct) : null, color: '#F7931A' },
    { key: 'inflation', label: 'تورم', returnPct: inflationReturn, color: '#D8B85D' },
  ]
  const comparisonValues = comparisonItems.map((item) => valid(item.returnPct) ? amount * (1 + Number(item.returnPct) / 100) : null)
  const maxComparisonValue = Math.max(1, ...comparisonValues.filter((value) => valid(value) && Number(value) > 0).map(Number))
  const comparisonHeight = (returnPct) => {
    if (!valid(returnPct)) return '12%'
    const value = amount * (1 + Number(returnPct) / 100)
    return `${Math.max(12, Math.min(100, value / maxComparisonValue * 100))}%`
  }
  const money = (value) => {
    if (!valid(value)) return '—'
    const numeric = Number(value)
    if (Math.abs(numeric) >= 1000) {
      const billions = numeric / 1000
      return `${faNum(billions, { maximumFractionDigits: billions >= 10 ? 1 : 2 })} میلیارد تومان`
    }
    return `${faNum(Math.round(numeric))} میلیون تومان`
  }
  const chartMoney = (value) => {
    if (!valid(value)) return '—'
    const numeric = Number(value)
    if (Math.abs(numeric) >= 1000) {
      const billions = numeric / 1000
      return `${faNum(billions, { maximumFractionDigits: billions >= 10 ? 1 : 2 })} میلیارد`
    }
    return `${faNum(Math.round(numeric))} میلیون`
  }
  const amountLabel = (value) => value >= 1000
    ? `${faNum(value / 1000)} میلیارد`
    : `${faNum(value)} میلیون`

  return (
    <div className="relative overflow-hidden rounded-[1.6rem] border border-[#d7b85d]/70 bg-[#06131d] p-4 shadow-[0_30px_90px_rgba(0,0,0,.42),inset_0_0_45px_rgba(215,184,93,.04)] sm:p-5">
      <div className="absolute inset-0 opacity-70" style={{ background: 'radial-gradient(circle at 50% -10%, rgba(218,184,87,.16), transparent 34%), radial-gradient(circle at 75% 62%, rgba(0,255,157,.08), transparent 30%)' }} />
      <div className="absolute inset-x-16 top-0 h-px bg-gradient-to-r from-transparent via-[#ffe19a] to-transparent shadow-[0_0_16px_#e7c76c]" />
      <div className="relative">
        <div className="text-center">
          <h2 className="bg-gradient-to-b from-[#fff4c8] to-[#e9bd59] bg-clip-text text-2xl leading-tight text-transparent font-dana sm:text-3xl" style={{ fontWeight: 950 }}>سرمایه‌ات در برابر بازارها</h2>
          <p className="mt-1 text-xs text-[#95a4b7] font-dana sm:text-sm" style={{ fontWeight: 800 }}>اگر یک سال پیش سرمایه‌گذاری می‌کردی</p>
        </div>

        <div className="mt-4 grid grid-cols-4 gap-2">
          {[100, 500, 1000, 5000].map((value) => <button key={value} type="button" onClick={() => setAmount(value)} className={`rounded-xl border px-1 py-2.5 text-[0.62rem] font-dana transition-all sm:text-[0.68rem] ${amount === value ? 'scale-[1.03] border-[#ffe49a] bg-gradient-to-b from-[#ffe897] to-[#dcae4a] text-[#171105] shadow-[0_0_24px_rgba(235,194,89,.38)]' : 'border-white/20 bg-[#071622]/75 text-white hover:border-[#d7b85d]/55 hover:bg-white/[.05]'}`} style={{ fontWeight: 950 }}>{amountLabel(value)}</button>)}
        </div>

        <div className="relative mt-4">
          <div className="pointer-events-none absolute inset-x-1 bottom-9 top-8 opacity-30" style={{ backgroundImage: 'repeating-linear-gradient(to top, rgba(161,177,193,.3) 0, rgba(161,177,193,.3) 1px, transparent 1px, transparent 25%)' }} />
          <div className="relative grid grid-cols-7 gap-1 border-b border-[#d7b85d]/55 px-1">
            {comparisonItems.map((item) => (
              <div key={item.key} className="min-w-0 text-center" title={valid(item.returnPct) ? `${item.label}: ${fmtPercent(item.returnPct)} · ارزش امروز ${money(amount * (1 + Number(item.returnPct) / 100))}` : `${item.label}: داده در حال دریافت`}>
                <div className="flex h-8 items-end justify-center pb-1">
                  <p className="whitespace-nowrap text-[0.58rem] font-dana tabular-nums sm:text-[0.65rem]" style={{ color: valid(item.returnPct) ? item.color : '#778397', fontWeight: 950 }}>{valid(item.returnPct) ? fmtPercent(item.returnPct) : '…'}</p>
                </div>
                <div className="flex h-[145px] items-end justify-center">
                  <div className="w-[64%] min-w-[20px] shrink-0 rounded-t-lg border transition-[height] duration-700" style={{ height: comparisonHeight(item.returnPct), borderColor: `${item.color}aa`, background: valid(item.returnPct) ? `linear-gradient(180deg, ${item.color}ee 0%, ${item.color}55 100%)` : 'rgba(255,255,255,.06)', boxShadow: valid(item.returnPct) ? `0 0 18px ${item.color}3d` : 'none' }} />
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 px-1 pt-2 text-center">
            {comparisonItems.map((item) => <p key={item.key} className="text-[0.52rem] leading-4 font-dana sm:text-[0.58rem]" style={{ color: item.color, fontWeight: 950 }}>{item.label}</p>)}
          </div>
        </div>

        <div className={`relative mt-4 overflow-hidden rounded-2xl border px-3 py-4 text-center ${winning ? 'border-neon-green/50 bg-gradient-to-l from-[#063d31] to-[#062b27]' : 'border-neon-pink/50 bg-gradient-to-l from-[#45152a] to-[#261522]'}`}>
          <div className={`absolute -right-10 top-1/2 h-32 w-32 -translate-y-1/2 rounded-full blur-3xl ${winning ? 'bg-neon-green/20' : 'bg-neon-pink/20'}`} />
          {valid(realReturn) ? <><p className="relative text-[0.62rem] text-[#aab7c7]">نتیجه واقعی بعد از تورم</p><p className={`relative mt-0.5 whitespace-nowrap text-2xl leading-tight font-dana sm:text-3xl ${winning ? 'text-neon-green' : 'text-neon-pink'}`} style={{ fontWeight: 950, textShadow: winning ? '0 0 22px rgba(0,255,157,.25)' : '0 0 22px rgba(255,59,107,.25)' }}>{chartMoney(Math.abs(difference))} {winning ? 'بیشتر' : 'کمتر'}</p><p className="relative mt-1 text-xs text-white font-dana" style={{ fontWeight: 850 }}>قدرت خریدت {faNum(Math.abs(realReturn).toFixed(1))}٪ {winning ? 'بیشتر می‌شد' : 'کمتر می‌شد'}</p></> : <p className="relative text-sm text-text-muted">در حال دریافت آخرین نرخ رسمی تورم…</p>}
        </div>
        <p className="mt-3 overflow-hidden text-ellipsis whitespace-nowrap text-[0.58rem] text-text-muted">{inflation ? `تورم ${inflation.reference_month}: ${inflation.source_name}` : 'تورم در حال دریافت'} · بازارها: TGJU و CoinGecko{markets?.periodEnd ? ` تا ${markets.periodEnd}` : ''}</p>
        <p className="mt-2 overflow-hidden text-ellipsis whitespace-nowrap border-t border-white/8 pt-2 text-[0.58rem] text-text-muted">{verdict}</p>
      </div>
    </div>
  )
}

function calculateMarketRisk(details) {
  const closes = (details?.daily || []).map((row) => Number(row.pClosing)).filter((value) => value > 0).slice(-90)
  if (closes.length < 8) return null
  const returns = closes.slice(1).map((value, index) => value / closes[index] - 1)
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, returns.length - 1)
  let peak = closes[0]
  let maxDrawdown = 0
  closes.forEach((value) => {
    peak = Math.max(peak, value)
    maxDrawdown = Math.min(maxDrawdown, value / peak - 1)
  })
  return {
    volatility: Math.sqrt(variance) * Math.sqrt(252) * 100,
    maxDrawdown: maxDrawdown * 100,
  }
}

function buildDataVerdict({ monthReturn, rank, rankTotal, bubble, flow, peerLabel }) {
  const parts = []
  if (valid(monthReturn)) {
    if (rank && rankTotal && rank <= Math.max(1, Math.ceil(rankTotal * 0.25))) parts.push(`عملکرد یک‌ماهه در یک‌چهارم بالای گروه ${peerLabel} است`)
    else if (rank && rankTotal && rank > Math.ceil(rankTotal * 0.75)) parts.push(`عملکرد یک‌ماهه پایین‌تر از بیشتر صندوق‌های ${peerLabel} است`)
    else parts.push(`بازده یک‌ماهه ${fmtPercent(monthReturn)} ثبت شده`)
  }
  if (valid(bubble)) {
    if (Number(bubble) > 2) parts.push('قیمت بازار با فاصله مثبت از NAV معامله می‌شود')
    else if (Number(bubble) < -1) parts.push('قیمت بازار پایین‌تر از NAV است')
    else parts.push('قیمت بازار نزدیک NAV است')
  }
  if (valid(flow)) parts.push(Number(flow) >= 0 ? 'جریان پول برآوردی مثبت است' : 'جریان پول برآوردی منفی است')
  return parts.slice(0, 3).join('؛ ') || 'برای جمع‌بندی هنوز داده کافی در دسترس نیست.'
}

const percentile = (value, values) => {
  const clean = values.filter(valid).map(Number).sort((a, b) => a - b)
  if (!valid(value) || clean.length < 2) return null
  const below = clean.filter((item) => item < Number(value)).length
  const equal = clean.filter((item) => item === Number(value)).length
  return Math.round(((below + equal * 0.5) / clean.length) * 100)
}

function CompetitiveRadar({ fund, peers }) {
  const axes = [
    ['۱ ماه', 'monthlyReturn'], ['۳ ماه', 'quarterlyReturn'], ['۶ ماه', 'sixMonthReturn'],
    ['۱ سال', 'annualReturn'], ['اندازه', 'sizeRial'],
  ].map(([label, key]) => ({ label, score: percentile(fund[key], peers.map((peer) => peer[key])) }))
  const ready = axes.filter((axis) => valid(axis.score))
  if (ready.length < 3) return <EmptyPanel title="پروفایل رقابتی" text="برای ساخت پروفایل چندبعدی، داده هم‌گروه کافی نیست." />
  const cx = 170
  const cy = 145
  const radius = 98
  const point = (index, score = 100) => {
    const angle = -Math.PI / 2 + index * (Math.PI * 2 / axes.length)
    const r = radius * Number(score || 0) / 100
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]
  }
  const polygon = axes.map((axis, index) => point(index, axis.score ?? 0).join(',')).join(' ')
  return (
    <div className="rounded-3xl border border-neon-violet/15 bg-surface/45 p-5">
      <h3 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>پروفایل رقابتی صندوق</h3>
      <p className="mt-1 text-xs leading-6 text-text-muted">صدک هر معیار در گروه هم‌نوع؛ هرچه به لبه نزدیک‌تر، جایگاه بالاتر</p>
      <svg viewBox="0 0 340 300" className="mx-auto mt-2 block h-72 w-full max-w-md" role="img" aria-label="نمودار راداری جایگاه رقابتی صندوق">
        {[25, 50, 75, 100].map((level) => <polygon key={level} points={axes.map((_, index) => point(index, level).join(',')).join(' ')} fill="none" stroke="rgba(255,255,255,.08)" />)}
        {axes.map((axis, index) => {
          const [x, y] = point(index)
          const [lx, ly] = point(index, 122)
          return <g key={axis.label}><line x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(255,255,255,.08)" /><text x={lx} y={ly} textAnchor="middle" fill="#9AA5B5" fontSize="11" fontWeight="800">{axis.label}</text></g>
        })}
        <polygon points={polygon} fill="rgba(124,58,237,.23)" stroke="#A78BFA" strokeWidth="3" />
        {axes.map((axis, index) => { const [x, y] = point(index, axis.score ?? 0); return <g key={axis.label}><circle cx={x} cy={y} r="5" fill="#00D4FF" /><title>{axis.label}: صدک {axis.score ?? 'ناموجود'}</title></g> })}
        <text x={cx} y={cy + 5} textAnchor="middle" fill="#fff" fontSize="15" fontWeight="900">جایگاه نسبی</text>
      </svg>
      <div className="grid grid-cols-5 gap-1 text-center">{axes.map((axis) => <div key={axis.label}><p className="text-[0.6rem] text-text-muted">{axis.label}</p><p className="mt-1 text-xs text-neon-cyan font-dana" style={{ fontWeight: 900 }}>{valid(axis.score) ? faNum(axis.score) : '—'}</p></div>)}</div>
    </div>
  )
}

function PeerMap({ fund, peers }) {
  const rows = peers.filter((peer) => valid(peer.sizeRial) && Number(peer.sizeRial) > 0 && valid(peer.monthlyReturn))
  if (rows.length < 3) return <EmptyPanel title="نقشه رقبا" text="داده کافی برای مقایسه اندازه و بازده صندوق‌های هم‌نوع موجود نیست." />
  const xs = rows.map((row) => Math.log10(Number(row.sizeRial)))
  const ys = rows.map((row) => Number(row.monthlyReturn))
  const minX = Math.min(...xs); const maxX = Math.max(...xs); const minY = Math.min(...ys); const maxY = Math.max(...ys)
  const toX = (value) => 50 + ((Math.log10(Number(value)) - minX) / (maxX - minX || 1)) * 480
  const toY = (value) => 220 - ((Number(value) - minY) / (maxY - minY || 1)) * 160
  const fundKey = fundIdentityKey(fund)
  return (
    <div className="min-w-0 overflow-hidden rounded-3xl border border-neon-cyan/10 bg-surface/45 p-5">
      <h3 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>نقشه رقبا</h3>
      <p className="mt-1 text-xs leading-6 text-text-muted">رابطه اندازه صندوق و بازده یک‌ماهه؛ نقطه بزرگ‌تر متعلق به این صندوق است</p>
      <svg viewBox="0 0 580 270" className="mt-3 block h-64 w-full" role="img" aria-label="نمودار پراکندگی بازده و اندازه صندوق‌های هم‌نوع">
        {[0, 1, 2, 3].map((i) => <line key={i} x1="42" x2="548" y1={60 + i * 48} y2={60 + i * 48} stroke="rgba(255,255,255,.06)" />)}
        {rows.map((row) => {
          const current = fundIdentityKey(row) === fundKey
          return <g key={fundIdentityKey(row)}><circle cx={toX(row.sizeRial)} cy={toY(row.monthlyReturn)} r={current ? 10 : 5} fill={current ? '#00FF9D' : '#00D4FF'} opacity={current ? 1 : .52} stroke={current ? '#fff' : 'none'} strokeWidth="2"><title>{row.name}: {fmtPercent(row.monthlyReturn)}، {fmtSize(row.sizeRial)} میلیارد تومان</title></circle>{current && <text x={toX(row.sizeRial)} y={toY(row.monthlyReturn) - 15} textAnchor="middle" fill="#00FF9D" fontSize="12" fontWeight="900">{row.symbol || 'این صندوق'}</text>}</g>
        })}
        <text x="290" y="262" textAnchor="middle" fill="#8A94A6" fontSize="11">اندازه صندوق ←</text>
        <text x="16" y="140" textAnchor="middle" fill="#8A94A6" fontSize="11" transform="rotate(-90 16 140)">بازده یک‌ماهه ←</text>
        <text x="48" y="45" fill="#8A94A6" fontSize="10">{fmtPercent(maxY)}</text><text x="48" y="235" fill="#8A94A6" fontSize="10">{fmtPercent(minY)}</text>
      </svg>
      <p className="text-[0.68rem] leading-6 text-text-muted">این نمودار کمک می‌کند صندوق‌های کوچکِ پربازده را با صندوق‌های بزرگ و جاافتاده اشتباه نگیریم.</p>
    </div>
  )
}

function DrawdownChart({ details }) {
  const rows = (details?.daily || []).slice(-120)
  if (rows.length < 8) return <EmptyPanel title="افت از سقف" text="تاریخچه کافی برای محاسبه افت سرمایه موجود نیست." />
  let peak = Number(rows[0].pClosing)
  const values = rows.map((row) => { const price = Number(row.pClosing); peak = Math.max(peak, price); return (price / peak - 1) * 100 })
  const min = Math.min(-1, ...values)
  const toX = (index) => 35 + index / Math.max(1, values.length - 1) * 490
  const toY = (value) => 40 + (Math.abs(value) / Math.abs(min)) * 150
  const line = values.map((value, index) => `${index ? 'L' : 'M'} ${toX(index)} ${toY(value)}`).join(' ')
  const area = `${line} L ${toX(values.length - 1)} 40 L 35 40 Z`
  return <div className="min-w-0 overflow-hidden rounded-3xl border border-neon-pink/12 bg-surface/45 p-5"><h3 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>افت از سقف قیمت</h3><p className="mt-1 text-xs text-text-muted">نشان می‌دهد سرمایه در مسیر ۱۲۰ روز اخیر تا چه اندازه از سقف قبلی پایین آمده است.</p><svg viewBox="0 0 560 225" className="mt-3 block h-52 w-full"><defs><linearGradient id="drawdownFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FF3B6B" stopOpacity=".08"/><stop offset="1" stopColor="#FF3B6B" stopOpacity=".42"/></linearGradient></defs><line x1="30" x2="535" y1="40" y2="40" stroke="rgba(255,255,255,.12)"/><path d={area} fill="url(#drawdownFill)"/><path d={line} fill="none" stroke="#FF6B8F" strokeWidth="3"/><text x="36" y="28" fill="#8A94A6" fontSize="11">سقف ۰٪</text><text x="36" y="210" fill="#FF6B8F" fontSize="12" fontWeight="900">کمینه {fmtPercent(min)}</text></svg></div>
}

function LiquidityHistoryChart({ details }) {
  const rows = (details?.daily || []).slice(-30).filter((row) => valid(row.qTotCap) || valid(row.qTotTran5J))
  if (rows.length < 5) return <EmptyPanel title="روند نقدشوندگی" text="داده تاریخی ارزش معاملات برای این نماد کافی نیست." />
  const values = rows.map((row) => valid(row.qTotCap) ? Number(row.qTotCap) / 1e10 : Number(row.qTotTran5J))
  const max = Math.max(1, ...values)
  const avg = values.reduce((sum, value) => sum + value, 0) / values.length
  return <div className="rounded-3xl border border-neon-green/10 bg-surface/45 p-5"><h3 className="text-xl text-white font-dana" style={{ fontWeight: 900 }}>روند نقدشوندگی</h3><p className="mt-1 text-xs text-text-muted">ارزش معاملات ۳۰ روز اخیر، میلیارد تومان</p><div className="mt-6 flex h-44 items-end gap-1 border-b border-white/10">{values.map((value, index) => <div key={index} className="group relative flex-1 rounded-t-sm bg-neon-cyan/45 hover:bg-neon-green" style={{ height: `${Math.max(4, value / max * 100)}%` }}><span className="absolute bottom-full left-1/2 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-[#020711] px-1.5 py-1 text-[0.55rem] text-white group-hover:block">{faNum(value.toFixed(1))}</span></div>)}</div><div className="mt-3 flex justify-between text-xs text-text-muted"><span>میانگین: <b className="text-neon-cyan">{faNum(avg.toFixed(1))} میلیارد</b></span><span>بیشینه: <b className="text-neon-green">{faNum(max.toFixed(1))} میلیارد</b></span></div></div>
}

function FlowSummary({ value, label, dataDate }) {
  if (!valid(value)) return null
  const color = Number(value) >= 0 ? '#00FF9D' : '#FF3B6B'
  return (
    <div className="rounded-3xl border border-neon-green/10 bg-surface/45 p-5">
      <h2 className="text-xl text-white font-dana mb-1" style={{ fontWeight: 900 }}>جریان پول</h2>
      <p className="text-xs text-text-muted mb-5">برآورد {label} · داده پایه {toJalali(dataDate)}</p>
      <p className="text-2xl font-dana tabular-nums" style={{ color, fontWeight: 950 }}>{signedBt(value)}</p>
      <p className="mt-3 text-xs leading-6 text-text-muted">این عدد فقط وقتی نمایش داده می‌شود که تغییر واحدها یا داده صدور و ابطال قابل محاسبه باشد.</p>
    </div>
  )
}

export default function FundDetail() {
  const liveVersion = useLiveFundRefresh(true)
  const { fundSlug } = useParams()
  const location = useLocation()
  const [state, setState] = useState({
    loading: true,
    refreshing: false,
    error: null,
    snapshot: null,
    snapshotComplete: false,
    ranges: {},
    market: null,
    marketLoading: false,
    tseDetails: null,
    tseLoading: false,
  })

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const end = todayISO()
      const bootData = window.__RASAD_FUND_DATA__ || null
      const bootFund = location.state?.fund || bootData?.fund || bootData || null
      const bootPeers = Array.isArray(bootData?.peers) ? bootData.peers : []
      const fallbackFund = bootFund && fundSlugMatches(bootFund, fundSlug)
        ? normalizeDetailFund(bootFund, bootFund.dataDate || bootFund._rasadDataDate || end)
        : null
      const fallbackPeers = bootPeers.map((peer) => normalizeDetailFund(peer, peer.dataDate || peer._rasadDataDate || end))
      if (fallbackFund) {
        setState((s) => ({
          ...s,
          loading: false,
          refreshing: true,
          error: null,
          snapshot: { date: fallbackFund.dataDate || end, funds: [fallbackFund, ...fallbackPeers] },
          snapshotComplete: false,
          ranges: {},
        }))
      } else {
        setState((s) => ({ ...s, loading: true, refreshing: false, error: null, snapshotComplete: false }))
      }
      try {
        const snapshot = await fetchSnapshotLite(end)
        const fund = snapshot.funds.find((f) => fundSlugMatches(f, fundSlug))
        if (!fund) throw new Error('صندوق در آخرین اسنپ‌شات پیدا نشد')
        if (!cancelled) {
          setState((s) => ({
            ...s,
            loading: false,
            refreshing: false,
            error: null,
            snapshot,
            snapshotComplete: true,
          }))
        }

        // Paint the lightweight catalog first; enrich only this fund afterwards.
        fetchFundDetail(end, fundIdentityKey(fund))
          .then((payload) => {
            if (cancelled || !payload?.item) return
            const detailed = normalizeDetailFund(payload.item, payload.date || snapshot.date)
            setState((s) => ({
              ...s,
              snapshot: s.snapshot ? {
                ...s.snapshot,
                funds: s.snapshot.funds.map((row) => fundIdentityKey(row) === fundIdentityKey(fund) ? detailed : row),
              } : s.snapshot,
            }))
          })
          .catch(() => {})

        // Only the one-month snapshot is needed for money-flow estimation.
        // The official snapshot already includes 1/3/6/12-month returns.
        fetchRangeLite(monthsBeforeISO(end, 1), snapshot)
          .then((range) => {
            if (!cancelled) setState((s) => ({ ...s, ranges: { ...s.ranges, m1: range } }))
          })
          .catch(() => {})
      } catch (e) {
        if (!cancelled) {
          if (!fallbackFund) {
            setState((s) => ({ ...s, loading: false, refreshing: false, error: e.message || 'خطا در دریافت اطلاعات صندوق', snapshot: null }))
          } else {
            setState((s) => ({ ...s, refreshing: false }))
          }
        }
      }
    }
    load()
    return () => { cancelled = true }
  }, [fundSlug, location.state, liveVersion])

  const baseFund = useMemo(() => state.snapshot?.funds?.find((fund) => fundSlugMatches(fund, fundSlug)) || null, [state.snapshot, fundSlug])

  const marketReturnCode = baseFund?.isETF && [
    baseFund.monthlyReturn, baseFund.quarterlyReturn, baseFund.sixMonthReturn, baseFund.annualReturn,
  ].some((value) => !valid(value)) ? baseFund.insCode : null
  const marketReturnDate = state.snapshot?.date
  const [marketReturnFallback, setMarketReturnFallback] = useState(null)
  useEffect(() => {
    if (!marketReturnCode || !marketReturnDate) return
    let active = true
    const periods = windows.map(({ key, months }) => ({ key, start: monthsBeforeISO(marketReturnDate, months) }))
    fetchEtfMarketPeriodReturns(marketReturnCode, periods, marketReturnDate)
      .then((values) => { if (active) setMarketReturnFallback({ code: marketReturnCode, date: marketReturnDate, values }) })
      .catch(() => {})
    return () => { active = false }
  }, [marketReturnCode, marketReturnDate, liveVersion])

  useEffect(() => {
    if (!baseFund?.insCode) {
      setState((s) => ({ ...s, market: null, marketLoading: false, tseDetails: null, tseLoading: false }))
      return
    }
    let cancelled = false
    setState((s) => ({ ...s, marketLoading: true, tseLoading: true }))
    const timer = window.setTimeout(() => {
      fetchFundMarketQuality(baseFund)
        .then((market) => { if (!cancelled) setState((s) => ({ ...s, market, marketLoading: false })) })
        .catch(() => { if (!cancelled) setState((s) => ({ ...s, marketLoading: false })) })
      fetchTsetmcFundDetails(baseFund.insCode)
        .then((tseDetails) => { if (!cancelled) setState((s) => ({ ...s, tseDetails, tseLoading: false })) })
        .catch(() => { if (!cancelled) setState((s) => ({ ...s, tseLoading: false })) })
    }, 900)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [baseFund?.insCode])

  const model = useMemo(() => {
    if (!state.snapshot) return null
    const base = state.snapshot.funds.find((f) => fundSlugMatches(f, fundSlug)) ||
      Object.values(state.ranges).flatMap((r) => r.funds || []).find((f) => fundSlugMatches(f, fundSlug))
    if (!base) return null
    const key = fundIdentityKey(base)
    const byWindow = Object.fromEntries(windows.map((w) => [
      w.key,
      (state.ranges[w.key]?.funds || []).find((f) => fundIdentityKey(f) === key || fundSlugMatches(f, fundSlug)) || null,
    ]))
    // The historical comparison row is lightweight. It is only for flow
    // estimation and must not overwrite the enriched composition/identity.
    const fund = { ...base, name: cleanFundDisplayName(base.name, base) }
    const rangeItems = windows.map((w) => {
      const snapshotAvgField = {
        m1: 'monthlyReturn',
        m3: 'quarterlyReturn',
        m6: 'sixMonthReturn',
        y1: 'annualReturn',
      }[w.key]
      const snapshotRows = state.snapshotComplete
        ? (state.snapshot.funds || []).filter((f) => isComparablePeer(f, fund) && valid(f[snapshotAvgField]) && f.sizeRial > 0 && !f.stale)
        : []
      const snapshotWeight = snapshotRows.reduce((sum, f) => sum + Number(f.sizeRial || 0), 0)
      const avg = snapshotWeight
        ? snapshotRows.reduce((sum, f) => sum + Number(f[snapshotAvgField]) * Number(f.sizeRial || 0), 0) / snapshotWeight
        : null
      const fallbackReturn = {
        m1: fund.monthlyReturn,
        m3: fund.quarterlyReturn,
        m6: fund.sixMonthReturn,
        y1: fund.annualReturn ?? fund.oneYearReturn,
      }[w.key]
      const marketReturn = marketReturnFallback?.code === fund.insCode && marketReturnFallback?.date === state.snapshot.date
        ? marketReturnFallback.values[w.key] : null
      return { key: w.key, label: w.label, return: fallbackReturn ?? marketReturn, avg, marketDerived: !valid(fallbackReturn) && valid(marketReturn) }
    })
    const goldFundRows = state.snapshotComplete
      ? (state.snapshot.funds || []).filter((item) => Number(item.type) === 5 && commoditySubtype(item) === 'gold' && valid(item.annualReturn ?? item.oneYearReturn) && item.sizeRial > 0 && !item.stale)
      : []
    const goldFundWeight = goldFundRows.reduce((sum, item) => sum + Number(item.sizeRial || 0), 0)
    const goldFundAnnualReturn = goldFundWeight
      ? goldFundRows.reduce((sum, item) => sum + Number(item.annualReturn ?? item.oneYearReturn) * Number(item.sizeRial || 0), 0) / goldFundWeight
      : null
    const monthPeers = (state.snapshot.funds || [])
      .filter((f) => isComparablePeer(f, fund) && fundIdentityKey(f) !== key && valid(peerReturn(f)) && !f.stale)
      .sort((a, b) => Number(peerReturn(b)) - Number(peerReturn(a)))
    const peerUniverse = (state.snapshot.funds || [])
      .filter((f) => isComparablePeer(f, fund) && !f.stale)
    const rankRows = state.snapshotComplete
      ? [...monthPeers, fund].filter((f) => valid(peerReturn(f))).sort((a, b) => Number(peerReturn(b)) - Number(peerReturn(a)))
      : []
    const rank = rankRows.findIndex((f) => fundIdentityKey(f) === key) + 1
    const rangeFlow = estimateFundFlowRial(byWindow.m1 || fund)
    const dayFlowRial = dailySubscriptionFlowRial(fund)
    const flow = valid(rangeFlow) ? rangeFlow : dayFlowRial
    const flowLabel = valid(rangeFlow) ? 'ماهانه' : (valid(dayFlowRial) ? 'آخرین روز صدور/ابطال' : 'ناموجود')
    return {
      fund,
      key,
      dataDate: state.snapshot.date,
      rangeItems,
      goldFundAnnualReturn,
      flow,
      flowLabel,
      rank: state.snapshotComplete && rank > 0 ? rank : null,
      rankTotal: state.snapshotComplete ? rankRows.length : null,
      peerGroupLabel: peerGroupLabel(fund),
      peerDataComplete: state.snapshotComplete,
      peerUniverse,
      similar: monthPeers.slice(0, 5).map((peer) => ({ ...peer, displayReturn: peerReturn(peer) })),
      benchmark: benchmarkForFund(fund),
      market: state.market,
      tseDetails: state.tseDetails,
    }
  }, [state, fundSlug, marketReturnFallback])

  const isGoldCommodity = Number(model?.fund?.type) === 5 && commoditySubtype(model?.fund) === 'gold'
  const goldMetricInput = useMemo(() => isGoldCommodity && model?.fund
    ? [{ ...model.fund, marketBubble: state.market?.bubblePct ?? null }]
    : [], [isGoldCommodity, model?.fund, state.market?.bubblePct])
  const goldMetricRows = useGoldPortfolioMetrics(goldMetricInput, isGoldCommodity)
  const goldMetric = goldMetricRows[0] || null
  const isLeveragedFund = Number(model?.fund?.type) === 22
  const leveragedPortfolio = useLeveragedPortfolio(model?.fund, isLeveragedFund)
  const isMarketFund = Boolean(model?.fund?.insCode && model?.fund?.isETF !== false)
  useEffect(() => {
    if (!model?.fund) return
    const { fund } = model
    const symbol = fund.symbol || fund.smallSymbolName || ''
    const titleName = symbol || fund.name
    const canonical = `https://ra100.ir${fundPagePath(fund)}`
    const benchmarkTitle = benchmarkForFund(fund)?.label
    const description = `اطلاعات صندوق ${fund.name}${symbol ? ` با نماد ${symbol}` : ''}: بازدهی، دارایی، جریان پول، تابلو معاملات، ترکیب دارایی و مقایسه با میانگین صندوق‌های هم‌نوع${benchmarkTitle ? ` و ${benchmarkTitle}` : ''} در رصد.`
    document.title = `${titleName} | تحلیل و مقایسه بازدهی صندوق | رصد`
    setMeta('meta[name="description"]', { name: 'description', content: description })
    setMeta('meta[name="keywords"]', { name: 'keywords', content: `${fund.name}، ${symbol}، صندوق سرمایه گذاری ${symbol}، بازدهی ${symbol}، قیمت ${symbol}، رصد` })
    setMeta('meta[property="og:title"]', { property: 'og:title', content: document.title })
    setMeta('meta[property="og:description"]', { property: 'og:description', content: description })
    setMeta('meta[property="og:url"]', { property: 'og:url', content: canonical })
    let link = document.head.querySelector('link[rel="canonical"]')
    if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link) }
    link.href = canonical
    setJsonLd('breadcrumb', {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'رصد', item: 'https://ra100.ir/' },
        { '@type': 'ListItem', position: 2, name: 'صندوق‌ها', item: 'https://ra100.ir/ranking/' },
        { '@type': 'ListItem', position: 3, name: fund.name, item: canonical },
      ],
    })
    setJsonLd('fund', {
      '@context': 'https://schema.org',
      '@type': 'FinancialProduct',
      name: fund.name,
      alternateName: symbol ? [symbol] : undefined,
      provider: fund.manager ? { '@type': 'Organization', name: fund.manager } : undefined,
      category: FUND_TYPES[Number(fund.type)] || 'صندوق سرمایه‌گذاری',
      url: canonical,
      description,
      inLanguage: 'fa-IR',
    })
  }, [model])

  if (state.loading) return (
    <main className="min-h-[70vh] flex items-center justify-center px-4">
      <div className="flex items-center gap-3 text-neon-cyan font-dana" style={{ fontWeight: 800 }}>
        <span className="w-4 h-4 rounded-full border-2 border-neon-cyan/30 border-t-neon-cyan animate-spin" />
        در حال آماده‌سازی صفحه صندوق…
      </div>
    </main>
  )

  if (state.error || !model) return (
    <main className="min-h-[70vh] flex items-center justify-center px-4">
      <div className="max-w-lg rounded-3xl border border-neon-pink/20 bg-surface/60 p-8 text-center">
        <h1 className="text-xl text-white font-dana mb-3" style={{ fontWeight: 900 }}>صندوق پیدا نشد</h1>
        <p className="text-text-muted text-sm font-dana mb-5" style={{ fontWeight: 600 }}>{state.error || 'برای این آدرس اطلاعات صندوقی پیدا نکردیم.'}</p>
        <Link to="/ranking/" className="text-neon-cyan font-dana text-sm" style={{ fontWeight: 800 }}>برگشت به رتبه‌بندی صندوق‌ها</Link>
      </div>
    </main>
  )

  const { fund, rangeItems, market, tseDetails } = model
  const symbol = fund.symbol || fund.smallSymbolName
  const monthReturn = rangeItems[0]?.return
  const annualReturn = rangeItems[3]?.return
  const bubbleColor = !valid(market?.bubblePct) ? '#8A94A6' : market.bubblePct <= 0 ? '#00FF9D' : '#FF3B6B'
  const marketRisk = calculateMarketRisk(tseDetails)
  const bestLimit = tseDetails?.bestLimits?.[0]
  const spreadPct = bestLimit && valid(bestLimit.pMeOf) && valid(bestLimit.pMeDem) && Number(bestLimit.pMeDem) > 0
    ? (Number(bestLimit.pMeOf) / Number(bestLimit.pMeDem) - 1) * 100
    : null
  const dataVerdict = buildDataVerdict({
    monthReturn,
    rank: model.rank,
    rankTotal: model.rankTotal,
    bubble: market?.bubblePct,
    flow: model.flow,
    peerLabel: model.peerGroupLabel,
  })

  return (
    <main className="relative overflow-hidden px-3 pb-20 pt-20 sm:px-4 sm:pt-28 lg:pt-32">
      <div className="absolute inset-0 pointer-events-none opacity-40" style={{ background: 'radial-gradient(circle at 78% 8%, rgba(0,212,255,.18), transparent 29%), radial-gradient(circle at 12% 34%, rgba(124,58,237,.10), transparent 27%), radial-gradient(circle at 20% 88%, rgba(0,255,157,.08), transparent 30%)' }} />
      <div className="max-w-7xl mx-auto relative z-10">
        <motion.header initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="mb-5 overflow-hidden rounded-[2rem] border border-neon-cyan/15 bg-[#08121f]/90 shadow-[0_28px_80px_rgba(0,0,0,.26)] backdrop-blur-xl">
          <div className="border-b border-white/7 px-5 py-3 sm:px-7">
            <nav className="flex flex-wrap items-center justify-between gap-3 text-[0.68rem] text-text-muted font-dana" style={{ fontWeight: 700 }}>
              <div>
                <Link to="/" className="hover:text-neon-cyan">رصد</Link>
                <span className="mx-2">/</span>
                <Link to="/ranking/" className="hover:text-neon-cyan">صندوق‌ها</Link>
                <span className="mx-2">/</span>
                <span>{symbol || fund.name}</span>
              </div>
              <span className={`inline-flex items-center gap-1.5 ${state.refreshing || state.marketLoading ? 'text-amber-200' : 'text-neon-green'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${state.refreshing || state.marketLoading ? 'animate-pulse bg-amber-200' : 'bg-neon-green'}`} />
                {state.refreshing || state.marketLoading ? 'اطلاعات اصلی آماده است؛ بازار در حال تازه‌سازی' : `داده تا ${toJalali(model.dataDate)}`}
              </span>
            </nav>
          </div>

          <div className="grid gap-7 px-5 py-7 sm:px-7 lg:grid-cols-[1.25fr_.75fr] lg:items-stretch lg:px-9 lg:py-9">
            <div className="lg:flex lg:flex-col lg:justify-center">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 rounded-full border border-neon-cyan/20 bg-neon-cyan/8 px-3 py-1 text-[0.68rem] text-neon-cyan font-dana" style={{ fontWeight: 850 }}>
                  <span className="h-1.5 w-1.5 rounded-full bg-neon-cyan" />
                  {FUND_TYPES[Number(fund.type)] || 'صندوق سرمایه‌گذاری'}
                </span>
                {symbol && <span className="rounded-full border border-white/8 bg-white/[0.035] px-3 py-1 text-[0.68rem] text-text-muted">نماد {symbol}</span>}
                <FundCapacityBadge fund={{ fundAtCapacity: tseDetails?.fundAtCapacity, fundMaxUnits: tseDetails?.maxUnits }} />
              </div>
              <h1 className="text-3xl leading-tight text-white font-dana sm:text-5xl" style={{ fontWeight: 950 }}>{fund.name}</h1>
              <p className="mt-3 text-sm leading-7 text-text-muted font-dana" style={{ fontWeight: 700 }}>
                مدیریت {fund.manager || 'نامشخص'}
                {!state.snapshotComplete && <span className="mr-2 text-amber-200">· نمایش نسخه پایدار ذخیره‌شده</span>}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <a href="#performance" className="rounded-xl bg-neon-cyan px-4 py-2.5 text-xs text-[#04101a] font-dana transition-transform hover:-translate-y-0.5" style={{ fontWeight: 950 }}>دیدن تحلیل عملکرد</a>
                <Link to="/compare" className="rounded-xl border border-white/10 bg-white/[0.035] px-4 py-2.5 text-xs text-white font-dana hover:border-neon-cyan/25" style={{ fontWeight: 850 }}>مقایسه با صندوق دیگر</Link>
                <Link to={fundMarketingPath(fund)} state={{ fund }} className="rounded-xl border border-[#B69CFF]/25 bg-[#B69CFF]/[.07] px-4 py-2.5 text-xs text-[#D7CAFF] font-dana hover:border-[#B69CFF]/50" style={{ fontWeight: 850 }}>نمای بازاریابی صندوق</Link>
                {fund.website && <a href={fund.website} target="_blank" rel="noreferrer" className="rounded-xl px-3 py-2.5 text-xs text-text-muted font-dana hover:text-neon-cyan" style={{ fontWeight: 800 }}>سایت رسمی صندوق ↗</a>}
              </div>
              <div className="mt-7 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[
                  ['قیمت', valid(market?.pLastTrade) ? faNum(market.pLastTrade) : state.marketLoading ? '…' : '—', '#FFFFFF'],
                  ['NAV ابطال', valid(fund.navRet) ? faNum(fund.navRet) : '—', '#FDE68A'],
                  ['حباب NAV', state.marketLoading && !market ? '…' : fmtPercent(market?.bubblePct), bubbleColor],
                  ['بازده ۱ ماه', fmtPercent(monthReturn), valid(monthReturn) && monthReturn < 0 ? '#FF6B8F' : '#00FF9D'],
                  ['بازده ۱ سال', fmtPercent(annualReturn), valid(annualReturn) && annualReturn < 0 ? '#FF6B8F' : '#00FF9D'],
                  ['دارایی', fund.sizeRial > 0 ? `${fmtSize(fund.sizeRial)} میلیارد` : '—', '#00D4FF'],
                ].map(([label, value, color]) => (
                  <div key={label} className="rounded-xl border border-white/8 bg-white/[0.025] px-3 py-3">
                    <p className="text-[0.6rem] text-text-muted">{label}</p>
                    <p className="mt-1 truncate text-sm font-dana tabular-nums sm:text-base" style={{ color, fontWeight: 950 }}>{value}</p>
                  </div>
                ))}
              </div>
            </div>

            <InflationPowerCard annualReturn={annualReturn} goldFundReturn={model.goldFundAnnualReturn} verdict={dataVerdict} />
          </div>

        </motion.header>

        <nav aria-label="بخش‌های صفحه صندوق" className="no-scrollbar sticky top-20 z-20 mb-7 flex gap-1 overflow-x-auto rounded-2xl border border-white/8 bg-[#07111d]/90 p-1.5 shadow-xl backdrop-blur-xl">
          {[
            ['#today', 'تصمیم امروز'], ['#performance', 'عملکرد'],
            ['#portfolio', 'ترکیب دارایی'], ['#identity', 'شناسنامه و منابع'],
            ...(isMarketFund ? [['#market', 'تابلو و نقدشوندگی']] : []),
          ].map(([href, label]) => <a key={href} href={href} className="shrink-0 rounded-xl px-4 py-2 text-xs text-text-muted font-dana hover:bg-white/[0.05] hover:text-white" style={{ fontWeight: 850 }}>{label}</a>)}
        </nav>

        <section id="today" className="mb-8 scroll-mt-36">
          <SectionTitle eyebrow="در یک نگاه" title="چهار سؤال قبل از تصمیم" description="به‌جای ردیف‌کردن عددها، مهم‌ترین سیگنال‌های قابل اتکای صندوق در یک قاب جمع شده‌اند." />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <DecisionTile number="۱" title="عملکرد نسبت به هم‌نوع" value={model.rank ? `رتبه ${faNum(model.rank)} از ${faNum(model.rankTotal)}` : fmtPercent(monthReturn)} verdict={model.rank ? `${fmtPercent(monthReturn)} در یک ماه؛ میان صندوق‌های ${model.peerGroupLabel}` : state.refreshing ? 'رتبه هم‌گروه در حال تازه‌سازی است.' : `بازده یک‌ماهه در گروه ${model.peerGroupLabel}`} color={valid(monthReturn) && monthReturn < 0 ? '#FF6B8F' : '#00FF9D'} loading={state.refreshing && !valid(monthReturn)} />
            <DecisionTile number="۲" title="قیمت در برابر ارزش خالص" value={isMarketFund ? (state.marketLoading && !market ? '…' : fmtPercent(market?.bubblePct)) : valid(fund.navRet) ? faNum(fund.navRet) : '—'} verdict={isMarketFund ? (!valid(market?.bubblePct) ? 'حباب معتبر هنوز در دسترس نیست.' : Number(market.bubblePct) > 0 ? 'قیمت بازار بالاتر از NAV ابطال است.' : 'قیمت بازار برابر یا پایین‌تر از NAV ابطال است.') : 'NAV ابطال آخرین معیار ارزش‌گذاری موجود است.'} color={isMarketFund ? bubbleColor : '#FDE68A'} loading={isMarketFund && state.marketLoading && !market} />
            <DecisionTile number="۳" title="ورود و خروج سرمایه" value={valid(model.flow) ? signedBt(model.flow) : '—'} verdict={valid(model.flow) ? `برآورد ${model.flowLabel} بر پایه داده ${toJalali(model.dataDate)}` : 'داده کافی برای برآورد معتبر جریان پول وجود ندارد.'} color={!valid(model.flow) ? '#8A94A6' : Number(model.flow) >= 0 ? '#00FF9D' : '#FF6B8F'} />
            <DecisionTile number="۴" title="ریسک بازار" value={marketRisk ? `${faNum(marketRisk.volatility.toFixed(1))}٪ نوسان` : isMarketFund && state.tseLoading ? '…' : '—'} verdict={marketRisk ? `بیشترین افت در داده اخیر: ${fmtPercent(marketRisk.maxDrawdown)}` : isMarketFund ? 'پس از دریافت تاریخچه معاملات محاسبه می‌شود.' : 'برای این نوع صندوق داده بازار روزانه موجود نیست.'} color="#A78BFA" loading={isMarketFund && state.tseLoading && !marketRisk} />
          </div>
        </section>

        <section id="performance" className="mb-8 scroll-mt-36">
          <SectionTitle eyebrow="عملکرد" title="صندوق در برابر رقبای واقعی" description={`بازده هر دوره در کنار میانگین وزنی صندوق‌های ${model.peerGroupLabel} نمایش داده می‌شود تا یک عدد به‌تنهایی قضاوت را منحرف نکند.`} aside={model.rank ? <span className="rounded-full border border-neon-green/20 bg-neon-green/10 px-3 py-1.5 text-xs text-neon-green font-dana" style={{ fontWeight: 900 }}>رتبه یک‌ماهه {faNum(model.rank)} از {faNum(model.rankTotal)}</span> : null} />
          <div className="grid gap-4 lg:grid-cols-5">
            <div className="min-w-0 lg:col-span-3"><BenchmarkChart items={rangeItems} benchmark={model.benchmark} peerLabel={model.peerGroupLabel} /></div>
            <div className="rounded-3xl border border-white/8 bg-[#091421]/75 p-5 lg:col-span-2">
              <h3 className="text-lg text-white font-dana" style={{ fontWeight: 900 }}>کارنامه دوره‌ای</h3>
              <p className="mt-1 text-xs text-text-muted">چهار بازه، بدون شلوغی نمودار</p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                {rangeItems.map((item) => {
                  const delta = valid(item.return) && valid(item.avg) ? Number(item.return) - Number(item.avg) : null
                  return <div key={item.key} className="rounded-2xl border border-white/6 bg-white/[0.025] p-3">
                    <p className="text-[0.68rem] text-text-muted">{item.label}</p>
                    <p className={`mt-2 text-xl font-dana tabular-nums ${valid(item.return) && Number(item.return) < 0 ? 'text-neon-pink' : 'text-neon-green'}`} style={{ fontWeight: 950 }}>{fmtPercent(item.return)}</p>
                    <p className="mt-1 text-[0.65rem] text-text-muted">{valid(delta) ? `${delta >= 0 ? '+' : '−'}${faNum(Math.abs(delta).toFixed(1))} واحد درصد نسبت به هم‌نوع` : 'میانگین هم‌نوع ناموجود'}</p>
                  </div>
                })}
              </div>
              <p className="mt-4 text-[0.68rem] leading-6 text-text-muted">{rangeItems.some((item) => item.marketDerived) && `مبنای بازده ${rangeItems.filter((item) => item.marketDerived).map((item) => item.label).join('، ')}: قیمت پایانی تعدیل‌شدهٔ بورس، نه NAV. `}بازده گذشته تضمینی برای آینده نیست. تاریخ منبع صندوق: {toJalali(fund.dataDate || model.dataDate)}</p>
            </div>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {!state.snapshotComplete ? <div className="min-h-[350px]"><LoadingPanel title="نقشه رقبا" text="در حال تکمیل داده صندوق‌های هم‌نوع…" /></div> : <PeerMap fund={fund} peers={model.peerUniverse} />}
            {!state.snapshotComplete ? <div className="min-h-[350px]"><LoadingPanel title="پروفایل رقابتی" text="در حال محاسبه صدک‌های گروه…" /></div> : <CompetitiveRadar fund={fund} peers={model.peerUniverse} />}
          </div>
        </section>

        <section id="portfolio" className="mb-8 scroll-mt-36">
          <SectionTitle eyebrow="منشأ ریسک" title="داخل صندوق چه خبر است؟" description="ترکیب دارایی باید توضیح دهد بازده و ریسک صندوق از کجا می‌آید، نه اینکه فقط یک نمودار تزئینی باشد." />
          {isGoldCommodity && <GoldPortfolioPanel data={goldMetric} />}
          {isLeveragedFund && <LeveragedPortfolioPanel data={leveragedPortfolio} />}
          {!isGoldCommodity && !isLeveragedFund && <div className="max-w-2xl"><CompositionChart fund={fund} /></div>}
        </section>

        <section id="identity" className="grid scroll-mt-36 gap-4 lg:grid-cols-3 min-w-0">
          <div className="lg:col-span-3"><SectionTitle eyebrow="شفافیت" title="شناسنامه، مشابه‌ها و کیفیت داده" description="هر عدد مهم همراه با دامنه مقایسه و تاریخ منبع ارائه می‌شود تا معلوم باشد دقیقاً چه چیزی را می‌بینید." /></div>
          <div className="rounded-3xl border border-neon-violet/15 bg-surface/45 p-5 backdrop-blur-sm">
            <h2 className="text-xl text-white font-dana mb-4" style={{ fontWeight: 900 }}>خلاصه سریع</h2>
            <dl className="space-y-3">
              {[
                ['نوع صندوق', FUND_TYPES[Number(fund.type)] || '—'],
                ['مدیر صندوق', fund.manager || '—'],
                ['شماره ثبت', fund.regNo || '—'],
                ['NAV ابطال', valid(fund.navRet) ? faNum(fund.navRet) : '—'],
                ['NAV صدور', valid(fund.issueNav) ? faNum(fund.issueNav) : '—'],
                ['متولی', fund.custodian || '—'],
                ['حسابرس', fund.auditor || '—'],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 last:border-0">
                  <dt className="text-xs text-text-muted font-dana" style={{ fontWeight: 700 }}>{label}</dt>
                  <dd className="text-sm text-text-primary font-dana text-left" style={{ fontWeight: 850 }}>{value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="rounded-3xl border border-neon-cyan/10 bg-surface/45 p-5">
            <h2 className="text-xl text-white font-dana mb-4" style={{ fontWeight: 900 }}>صندوق‌های مشابه</h2>
            <div className="space-y-2">
              {model.similar.length ? model.similar.map((peer) => (
                <Link key={fundIdentityKey(peer)} to={fundPagePath(peer)} state={{ fund: peer }} className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.025] border border-white/5 px-3 py-2 hover:border-neon-cyan/25 transition-colors">
                  <span className="text-sm text-text-primary font-dana truncate" style={{ fontWeight: 800 }}>{peer.name}</span>
                  <span className="text-xs text-neon-green font-dana tabular-nums" style={{ fontWeight: 900 }}>{fmtPercent(peer.displayReturn ?? peer.rangeReturn)}</span>
                </Link>
              )) : <p className="text-text-muted text-sm">{model.peerDataComplete ? 'صندوق مشابه کافی برای این گروه پیدا نشد.' : 'فهرست مشابه‌ها پس از تکمیل گروه مقایسه نمایش داده می‌شود.'}</p>}
            </div>
          </div>

          <div className="rounded-3xl border border-white/8 bg-white/[0.025] p-5">
            <h2 className="text-xl text-white font-dana mb-4" style={{ fontWeight: 900 }}>کیفیت و دامنه داده</h2>
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-text-muted">تاریخ صندوق</dt><dd className="text-text-primary">{toJalali(fund.dataDate || model.dataDate)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-text-muted">گروه مقایسه</dt><dd className="text-text-primary">{model.peerGroupLabel}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-text-muted">تعداد قابل مقایسه</dt><dd className="text-text-primary">{model.peerDataComplete ? faNum(model.rankTotal) : 'در حال تکمیل'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-text-muted">وضعیت</dt><dd className={state.snapshotComplete ? 'text-neon-green' : 'text-amber-200'}>{state.snapshotComplete ? 'آخرین داده دریافت‌شده' : 'نسخه ذخیره‌شده پایدار'}</dd></div>
            </dl>
          </div>
        </section>

        {isMarketFund && (
          <section id="market" className="mt-10 min-w-0 scroll-mt-36">
            <SectionTitle eyebrow="بازار" title="تابلو و نقدشوندگی" description="داده بازار مستقل از اطلاعات NAV دریافت می‌شود؛ بنابراین آماده‌شدن آن، نمایش بخش‌های اصلی صفحه را عقب نمی‌اندازد." aside={valid(spreadPct) ? <span className="rounded-full border border-neon-cyan/20 bg-neon-cyan/10 px-3 py-1.5 text-xs text-neon-cyan">شکاف مظنه {faNum(spreadPct.toFixed(3))}٪</span> : null} />
            {state.tseLoading && !tseDetails ? (
              <div className="grid lg:grid-cols-2 gap-4"><LoadingPanel title="نمودار قیمتی" /><LoadingPanel title="تابلو عرضه و تقاضا" /></div>
            ) : tseDetails ? (
              <>
                <div className="grid lg:grid-cols-2 gap-4 min-w-0">
                  <PriceChart details={tseDetails} />
                  <OrderBook details={tseDetails} />
                </div>
                <div className="grid lg:grid-cols-2 gap-4 mt-4 min-w-0">
                  <ClientTypePanel details={tseDetails} />
                  <ShareholdersPanel details={tseDetails} />
                </div>
                <div className="grid lg:grid-cols-2 gap-4 mt-4 min-w-0">
                  <DrawdownChart details={tseDetails} />
                  <LiquidityHistoryChart details={tseDetails} />
                </div>
              </>
            ) : <EmptyPanel title="داده معاملات" text="در حال حاضر داده معتبر بازار برای این نماد در دسترس نیست؛ اطلاعات صندوق و NAV مستقل از این بخش همچنان قابل استفاده است." />}
          </section>
        )}

        <section className="mt-7 rounded-3xl border border-white/8 bg-white/[0.025] p-5">
          <details>
            <summary className="cursor-pointer list-none flex items-center justify-between gap-3 text-xl text-white font-dana" style={{ fontWeight: 900 }}>
              <span>درباره {symbol || fund.name} و پرسش‌های پرتکرار</span>
              <span className="text-neon-cyan text-sm">نمایش</span>
            </summary>
          <div className="mt-5 text-text-muted text-sm leading-8 font-dana space-y-3" style={{ fontWeight: 650 }}>
            <p>
              {fund.name} با نماد {symbol || '—'} در گروه {FUND_TYPES[Number(fund.type)] || 'صندوق‌های سرمایه‌گذاری'} قرار دارد. در این صفحه عملکرد صندوق از چند زاویه دیده می‌شود: بازدهی دوره‌ای، مقایسه با میانگین هم‌نوع{model.benchmark ? ` و ${model.benchmark.label}` : ''}، ترکیب دارایی، وضعیت تابلو معاملات، جریان پول، رفتار حقیقی و حقوقی و سهامداران عمده.
            </p>
            <p>
              هدف صفحه این است که قبل از مقایسه یا تصمیم‌گیری، تصویر فشرده و قابل فهمی از وضعیت صندوق بدهد. اعداد این صفحه برای تحلیل و مقایسه‌اند و به‌تنهایی توصیه خرید یا فروش محسوب نمی‌شوند.
            </p>
            <p>
              برای خواندن این صفحه بهتر است از سه سؤال شروع کنید: صندوق در چند بازه زمانی نسبت به هم‌نوع‌های خودش چطور عمل کرده، ترکیب دارایی آن با ریسک مورد انتظار شما سازگار است یا نه، و در تابلوی معاملات امکان ورود و خروج با هزینه منطقی وجود دارد یا خیر. به همین دلیل رصد فقط یک عدد بازدهی نشان نمی‌دهد و کنار آن NAV، ترکیب دارایی، جریان پول، تابلو عرضه و تقاضا، رفتار حقیقی و حقوقی و سهامداران عمده را هم می‌آورد.
            </p>
            {fund.investmentManager && (
              <p>
                مدیران سرمایه‌گذاری ثبت‌شده برای این صندوق: <span className="text-text-primary">{fund.investmentManager}</span>. این نام‌ها برای شناخت تیم اجرایی صندوق مفیدند، اما کیفیت تصمیم‌گیری را باید با داده عملکرد، ترکیب دارایی و ثبات بازدهی بررسی کرد.
              </p>
            )}
            {(fund.custodian || fund.auditor || fund.guarantor) && (
              <p>
                ارکان اطلاعاتی صندوق در داده فعلی شامل {fund.custodian ? `متولی ${fund.custodian}` : ''}{fund.custodian && fund.auditor ? '، ' : ''}{fund.auditor ? `حسابرس ${fund.auditor}` : ''}{(fund.custodian || fund.auditor) && fund.guarantor ? '، ' : ''}{fund.guarantor ? `ضامن ${fund.guarantor}` : ''} است.
              </p>
            )}
            <h3 className="text-white text-lg pt-2" style={{ fontWeight: 900 }}>پرسش‌های پرتکرار</h3>
            <p><strong className="text-text-primary">بازدهی ماهانه صندوق چقدر است؟</strong> آخرین بازدهی ماهانه ثبت‌شده {fmtPercent(monthReturn)} است.</p>
            <p><strong className="text-text-primary">این بازدهی را با چه چیزی مقایسه کنم؟</strong> اول با میانگین صندوق‌های {FUND_TYPES[Number(fund.type)] || 'هم‌نوع'} مقایسه کنید. {model.benchmark ? `برای این صندوق، شاخص مرجع صفحه ${model.benchmark.label} هم نمایش داده شده است.` : 'برای این دسته، مقایسه هم‌نوع از شاخص عمومی مفیدتر است.'}</p>
            <p><strong className="text-text-primary">جریان پول یعنی چه؟</strong> جریان پول نشان می‌دهد تغییر دارایی صندوق تا چه حد از ورود و خروج سرمایه آمده، نه فقط از رشد یا افت قیمت دارایی‌ها. اگر داده ماهانه کامل نباشد، رصد نوع منبع را در برچسب همان کارت مشخص می‌کند.</p>
            <p><strong className="text-text-primary">تابلو عرضه و تقاضا چه کمکی می‌کند؟</strong> بهترین قیمت خرید و فروش، شکاف مظنه و عمق سفارش‌ها کمک می‌کند بفهمید ورود یا خروج از صندوق چقدر راحت و کم‌هزینه است.</p>
            <p><strong className="text-text-primary">ترکیب دارایی چه اهمیتی دارد؟</strong> ترکیب سهام، اوراق، سپرده، صندوق و سایر دارایی‌ها نشان می‌دهد ریسک صندوق از کجا می‌آید و آیا رفتار آن با انتظاری که از نوع صندوق دارید هماهنگ است یا نه.</p>
            <p><strong className="text-text-primary">سهامداران عمده چرا مهم‌اند؟</strong> تمرکز مالکیت و تغییرات سهامداران عمده می‌تواند نشانه‌ای از ورود یا خروج بازیگران بزرگ باشد؛ این داده به‌تنهایی سیگنال خرید یا فروش نیست، اما برای تحلیل جریان مالکیت مفید است.</p>
            <p><strong className="text-text-primary">مدیر صندوق کیست؟</strong> مدیر این صندوق {fund.manager || 'در داده فعلی مشخص نیست'} است.</p>
            <p><strong className="text-text-primary">داده‌ها مربوط به چه تاریخی است؟</strong> آخرین تاریخ داده در رصد {toJalali(model.dataDate)} است.</p>
            <p><strong className="text-text-primary">آیا این صفحه توصیه خرید یا فروش است؟</strong> نه. صفحه برای تحلیل و مقایسه ساخته شده و تصمیم نهایی باید با افق زمانی، ریسک‌پذیری و شرایط شخصی سرمایه‌گذار سنجیده شود.</p>
          </div>
          </details>
        </section>
      </div>
    </main>
  )
}
