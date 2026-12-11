import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, ArrowUpDown, ChevronDown, ChevronUp, Download, FileImage, RefreshCw } from 'lucide-react'
import { fetchFundCompare, fundPagePath, todayISO } from '../lib/fipiran'
import { commoditySubtype } from '../lib/commodity'
import { useMarketBubbles } from '../hooks/useMarketBubbles'
import { useGoldPortfolioMetrics } from '../hooks/useGoldPortfolioMetrics'
import { useExchangeRate } from '../hooks/useExchangeRate'
import { goldBubbleFaq } from '../data/goldBubbleSeo'
import PhoneCaptureModal from '../components/PhoneCaptureModal'
import { getSavedExportPhone, recordExportLead, saveExportPhone } from '../lib/exportLeads'
import { exportRowsToCsv, exportRowsToPng } from '../lib/tableExport'

const NEW_GOLD_ETFS = [{
  fundKey: 'ins:7171962866271439',
  regNo: 'tsetmc-zariran',
  symbol: 'زریران',
  name: 'صندوق سرمایه‌گذاری کالای داریوش',
  insCode: '7171962866271439',
  type: 5,
  isETF: true,
  isCatalogOnly: true,
  isNew: true,
}]

const faNum = (value, digits = 0) => Number.isFinite(Number(value))
  ? Number(value).toLocaleString('fa-IR', { maximumFractionDigits: digits, minimumFractionDigits: digits })
  : '—'

const faDate = (iso) => {
  if (!iso) return '—'
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(iso)) return iso.replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[digit])
  const date = new Date(`${iso}T12:00:00`)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('fa-IR-u-ca-persian')
}

const bubbleColor = (value) => {
  if (!Number.isFinite(value)) return 'rgba(148,163,184,.65)'
  if (value === 0) return 'rgba(255,255,255,.78)'
  const strength = Math.min(1, Math.abs(value) / 1.5)
  const alpha = 0.45 + (strength * 0.55)
  return value > 0 ? `rgba(251,113,133,${alpha})` : `rgba(34,211,238,${alpha})`
}

const BubbleValue = ({ value }) => (
  <span className="tabular-nums" style={{ fontWeight: 900, color: bubbleColor(value) }}>
    {Number.isFinite(value) ? `${value > 0 ? '+' : ''}${faNum(value, 2)}٪` : '—'}
  </span>
)

const AllocationValue = ({ value, change }) => (
  <span className="inline-flex flex-col gap-0.5 tabular-nums">
    <b className="text-amber-100" style={{ fontWeight: 900 }}>{Number.isFinite(value) ? `${faNum(value, 2)}٪` : '—'}</b>
    {Number.isFinite(change) && <small className={change > 0 ? 'text-rose-300' : change < 0 ? 'text-cyan-300' : 'text-text-muted'}>{change > 0 ? '+' : ''}{faNum(change, 2)} واحد درصد</small>}
  </span>
)

const BUBBLE_METRICS = [
  { key: 'marketBubble', label: 'حباب NAV', description: 'اختلاف قیمت معامله با NAV ابطال' },
  { key: 'intrinsicBubble', label: 'حباب ذاتی', description: 'اثر وزنی حباب شمش و سکه در پورتفو' },
  { key: 'totalGoldBubble', label: 'حباب کل', description: 'جمع حباب NAV و حباب ذاتی' },
]

export function BubbleComparisonChart({ rows, metrics = BUBBLE_METRICS, assetLabel = 'طلا' }) {
  const [metricKey, setMetricKey] = useState(metrics[2].key)
  const metric = metrics.find((item) => item.key === metricKey) || metrics[2]
  const ordered = rows.filter((row) => Number.isFinite(row[metricKey])).sort((a, b) => {
    const av = a[metricKey]
    const bv = b[metricKey]
    return av - bv
  })
  const validValues = ordered.map((row) => row[metricKey])
  const bound = Math.max(1, Math.ceil(Math.max(...validValues.map(Math.abs))))
  return (
    <div>
      <div className="inline-flex w-full rounded-xl border border-white/[0.07] bg-black/20 p-1 sm:w-auto" role="tablist" aria-label="نوع حباب نمودار">
        {metrics.map((item) => (
          <button key={item.key} type="button" role="tab" aria-selected={metricKey === item.key} onClick={() => setMetricKey(item.key)} className={`flex-1 rounded-lg px-3 py-2 text-xs transition sm:min-w-24 ${metricKey === item.key ? 'bg-amber-300 text-[#171107] shadow-[0_8px_24px_rgba(251,191,36,.14)]' : 'text-text-muted hover:bg-white/[0.04] hover:text-white'}`} style={{ fontWeight: 900 }}>{item.label}</button>
        ))}
      </div>
      <div className="mt-2 flex flex-col gap-1 border-b border-white/[0.06] pb-2 text-[0.68rem] text-text-muted sm:flex-row sm:items-center sm:justify-between"><span>{metric.description}</span><span>{faNum(validValues.length)} صندوق دارای داده از {faNum(rows.length)}</span></div>
      <div className="mt-3" role="tabpanel" aria-label={`نمودار ${metric.label} همه صندوق‌های ${assetLabel}`}>
        <div className="space-y-2 md:hidden">
          {ordered.map((row) => {
            const value = row[metricKey]
            const width = Math.max(4, Math.abs(value) / bound * 100)
            return <div key={row.fundKey || row.insCode || row.regNo} className="rounded-xl border border-white/[0.06] bg-black/15 p-3"><div className="mb-2 flex items-center justify-between gap-3"><span className="truncate text-xs text-white" style={{ fontWeight: 850 }}>{row.symbol || row.name}</span><BubbleValue value={value} /></div><div className="flex h-2 overflow-hidden rounded-full bg-white/[0.05]" dir={value < 0 ? 'ltr' : 'rtl'}><span className="h-full rounded-full" style={{ width: `${width}%`, background: value < 0 ? '#67e8f9' : '#fda4af' }} /></div></div>
          })}
        </div>
        <div className="relative hidden h-80 overflow-hidden rounded-xl border border-white/[0.06] bg-black/15 md:block">
          <div className="absolute inset-0">
            <span className="absolute inset-x-0 top-1/2 z-[1] h-px bg-white/25" />
            <span className="absolute left-2 top-1/2 z-[3] -translate-y-1/2 text-[0.58rem] text-amber-200">صفر</span>
            <span className="absolute inset-x-0 top-1/4 h-px bg-white/[0.04]" />
            <span className="absolute inset-x-0 top-3/4 h-px bg-white/[0.04]" />
            <div dir="ltr" className="absolute inset-0 grid px-2" style={{ gridTemplateColumns: `repeat(${ordered.length}, minmax(0, 1fr))` }}>
              {ordered.map((row) => {
                const value = row[metricKey]
                const height = Math.max(8.5, (Math.abs(value) / bound) * 42)
                const opacity = 0.78 + (Math.min(1, Math.abs(value) / bound) * 0.22)
                const key = row.fundKey || row.insCode || row.regNo
                return (
                  <div key={key} data-bubble-chart-row className="group relative border-x border-transparent transition hover:border-white/[0.06] hover:bg-white/[0.025]" title={`${row.symbol || row.name}: ${faNum(value, 2)}٪`}>
                    <span className="absolute left-[22%] right-[22%] z-[2] flex min-h-[3px] items-center justify-center overflow-hidden rounded-sm transition-all group-hover:left-[12%] group-hover:right-[12%]" style={{ height: `${height}%`, backgroundColor: value < 0 ? `rgba(103,232,249,${opacity})` : `rgba(253,164,175,${opacity})`, ...(value < 0 ? { top: '50%' } : { bottom: '50%' }) }}><b dir="rtl" className="block -rotate-90 whitespace-nowrap text-[0.5rem] text-[#041014]" style={{ fontWeight: 950 }}>{row.symbol || row.name}</b></span>
                    <span className="pointer-events-none absolute left-1/2 z-[4] -translate-x-1/2 whitespace-nowrap rounded border border-white/20 bg-[#06101a]/95 px-1 py-0.5 text-[0.48rem] tabular-nums text-white shadow-[0_2px_8px_rgba(0,0,0,.65)]" style={value < 0 ? { top: `calc(50% + ${height}% + 4px)` } : { bottom: `calc(50% + ${height}% + 4px)` }}>{value > 0 ? '+' : ''}{faNum(value, 1)}٪</span>
                    <span dir="rtl" className="pointer-events-none absolute left-1/2 top-2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#171e28] px-2 py-1 text-[0.62rem] text-white shadow-xl group-hover:block">{row.symbol || row.name} · {faNum(value, 2)}٪</span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[0.68rem] text-text-muted"><span><i className="ml-1.5 inline-block h-2 w-2 rounded-full bg-cyan-300" />پایین خط صفر: حباب منفی</span><span><i className="ml-1.5 inline-block h-2 w-2 rounded-full bg-rose-300" />بالای خط صفر: حباب مثبت</span><span>رنگ پررنگ‌تر یعنی فاصله بیشتر</span></div>
    </div>
  )
}

function GoldImpliedDollarChart({ rows, referenceRate }) {
  const [selectedFund, setSelectedFund] = useState('weighted')
  const fundRows = rows.filter((row) => row.isETF && Number.isFinite(row.impliedDollarRate))
  const weightedRows = fundRows.filter((row) => Number(row.sizeRial) > 0)
  const weightedBase = weightedRows.reduce((sum, row) => sum + Number(row.sizeRial), 0)
  const weightedDollar = weightedBase
    ? weightedRows.reduce((sum, row) => sum + row.impliedDollarRate * Number(row.sizeRial), 0) / weightedBase
    : fundRows.reduce((sum, row) => sum + row.impliedDollarRate, 0) / Math.max(1, fundRows.length)
  const chosen = fundRows.find((row) => (row.fundKey || row.insCode || row.regNo) === selectedFund)
  const assets = rows.find((row) => row.goldAssetImpliedDollars)?.goldAssetImpliedDollars || {}
  const usd = Number(assets.usd || referenceRate?.priceToman)
  const bars = [
    { key: 'fund', label: chosen ? (chosen.symbol || chosen.name) : 'میانگین صندوق‌های طلا', value: chosen?.impliedDollarRate ?? weightedDollar, kind: 'fund' },
    { key: 'gold18K', label: 'طلای ۱۸ عیار', value: assets.gold18K },
    { key: 'coinBahar', label: 'سکه بهار آزادی', value: assets.coinBahar },
    { key: 'usd', label: 'دلار آزاد', value: usd, kind: 'usd' },
    { key: 'coinEmami', label: 'سکه امامی', value: assets.coinEmami },
    { key: 'coinHalf', label: 'نیم سکه', value: assets.coinHalf },
    { key: 'coinQuarter', label: 'ربع سکه', value: assets.coinQuarter },
    { key: 'coin1G', label: 'سکه گرمی', value: assets.coin1G },
  ].filter((item) => Number.isFinite(Number(item.value)))
  const max = Math.max(...bars.map((item) => Number(item.value)), 1)
  const barColor = (item) => {
    if (item.kind === 'fund') return 'linear-gradient(180deg,#22d3ee,#0891b2)'
    if (item.kind === 'usd') return 'linear-gradient(180deg,#fbbf24,#d97706)'
    return Number(item.value) <= usd
      ? 'linear-gradient(180deg,#34d399,#059669)'
      : 'linear-gradient(180deg,#fb7185,#e11d48)'
  }

  return (
    <section className="mt-10 overflow-hidden rounded-3xl border border-cyan-300/15 bg-[#0c131d]" aria-labelledby="gold-implied-dollar-title">
      <div className="flex flex-col gap-5 border-b border-white/[0.07] px-5 py-6 lg:flex-row lg:items-end lg:justify-between sm:px-7">
        <div>
          <p className="text-[0.68rem] text-cyan-300">مقایسه ارزش‌گذاری بازار طلا</p>
          <h2 id="gold-implied-dollar-title" className="mt-1 text-2xl text-white sm:text-3xl" style={{ fontWeight: 950 }}>دلار ضمنی دارایی‌های طلا</h2>
          <p className="mt-3 max-w-3xl text-xs leading-6 text-text-muted">هر ستون نشان می‌دهد قیمت فعلی آن دارایی با چه نرخ دلاری سازگار است. ستون صندوق‌ها به‌صورت پیش‌فرض میانگین وزنی بر اساس دارایی تحت مدیریت است.</p>
        </div>
        <label className="text-[0.68rem] text-text-muted">
          صندوق موردنظر
          <select value={selectedFund} onChange={(event) => setSelectedFund(event.target.value)} className="mt-2 block h-11 w-full rounded-xl border border-white/[0.1] bg-[#101a27] px-3 text-xs text-white outline-none focus:border-cyan-300/45 sm:min-w-56">
            <option value="weighted">میانگین وزنی صندوق‌های طلا</option>
            {fundRows.map((row) => <option key={row.fundKey || row.insCode || row.regNo} value={row.fundKey || row.insCode || row.regNo}>{row.symbol || row.name}</option>)}
          </select>
        </label>
      </div>
      <div className="space-y-2 px-4 py-5 sm:hidden">
        {bars.map((item) => <div key={item.key} className="rounded-xl border border-white/[0.07] bg-black/15 p-3"><div className="flex items-center justify-between gap-3"><span className="text-xs text-white">{item.label}</span><strong className="text-xs tabular-nums text-white">{faNum(Math.round(Number(item.value)))} تومان</strong></div><div dir="ltr" className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]"><span className="block h-full rounded-full" style={{ width: `${Math.max(5, (Number(item.value) / max) * 100)}%`, background: barColor(item) }} /></div></div>)}
      </div>
      <div className="hidden px-4 pb-6 pt-7 sm:block sm:px-7">
        <div dir="ltr" className="relative grid h-[24rem] w-full items-end gap-2 border-b border-white/[0.12] px-2 lg:gap-4 lg:px-3" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0,1fr))` }}>
          <span className="pointer-events-none absolute inset-x-0 border-t border-dashed border-amber-300/30" style={{ bottom: `${Math.max(8, (usd / max) * 78)}%` }}><small dir="rtl" className="absolute -top-6 right-0 text-[0.6rem] text-amber-200">دلار آزاد {faNum(usd)} تومان</small></span>
          {bars.map((item) => {
            const height = Math.max(8, (Number(item.value) / max) * 78)
            return (
              <div key={item.key} className="group relative flex h-full items-end justify-center">
                <div className="relative w-full max-w-32 rounded-t-xl shadow-[0_-10px_40px_rgba(0,0,0,.18)] transition-all duration-300 group-hover:brightness-110" style={{ height: `${height}%`, background: barColor(item) }}>
                  <strong className="absolute -top-7 inset-x-0 whitespace-nowrap text-center text-[0.68rem] tabular-nums text-white">{faNum(Math.round(Number(item.value)))}</strong>
                </div>
                <span dir="rtl" className="absolute -bottom-12 inset-x-0 line-clamp-2 text-center text-[0.58rem] leading-5 text-text-muted lg:text-[0.68rem]" style={{ fontWeight: 850 }}>{item.label}</span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-2 border-t border-white/[0.05] px-4 py-4 text-[0.62rem] leading-5 text-text-muted sm:px-7"><span>کمتر از دلار آزاد: سبز · بیشتر: قرمز · صندوق: آبی</span><span>داده: {faDate(referenceRate?.sourceDate)} {referenceRate?.sourceTime || ''}</span></div>
    </section>
  )
}

export default function GoldFundBubble() {
  const [snapshot, setSnapshot] = useState({ funds: [], date: null })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sort, setSort] = useState({ key: 'totalGoldBubble', direction: 'asc', absolute: false })
  const [portfolioCatalog, setPortfolioCatalog] = useState([])
  const [phoneModalOpen, setPhoneModalOpen] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)
  const [pngBusy, setPngBusy] = useState(false)
  const exchangeRate = useExchangeRate()

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    fetchFundCompare(todayISO())
      .then((data) => { if (!cancelled) setSnapshot(data) })
      .catch(() => { if (!cancelled) setError('دریافت داده صندوق‌های طلا موقتاً انجام نشد.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    fetch('/api/gold-portfolios/latest', { headers: { Accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('portfolio catalog unavailable')))
      .then((data) => { if (!cancelled) setPortfolioCatalog(data.rows || []) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  const listedGoldFunds = useMemo(() => {
    const current = snapshot.funds.filter((fund) =>
      fund.type === 5 && fund.isETF && !fund.isCharity && fund.symbol && fund.insCode && commoditySubtype(fund) === 'gold'
    )
    const knownCodes = new Set(current.map((fund) => String(fund.insCode)))
    return [...current, ...NEW_GOLD_ETFS.filter((fund) => !knownCodes.has(String(fund.insCode)))]
  }, [snapshot.funds])
  const portfolioOnlyFunds = useMemo(() => {
    const listedIds = new Set(listedGoldFunds.map((fund) => String(fund.regNo)))
    return portfolioCatalog
      .filter((item) => /طلا/.test(item.fundName || '') && !item.symbol && !listedIds.has(String(item.fundId)))
      .map((item) => ({
        fundKey: `portfolio:${item.fundId}`,
        regNo: String(item.fundId),
        name: item.fundName,
        symbol: null,
        type: 5,
        isETF: false,
        isPortfolioOnly: true,
      }))
  }, [listedGoldFunds, portfolioCatalog])
  const coveredGoldFunds = useMemo(() => [...listedGoldFunds, ...portfolioOnlyFunds], [listedGoldFunds, portfolioOnlyFunds])
  const marketRows = useMarketBubbles(coveredGoldFunds)
  const enrichedRows = useGoldPortfolioMetrics(marketRows, true)
  const rows = useMemo(() => [...enrichedRows].sort((a, b) => {
    if (sort.key === 'name') {
      const result = String(a.symbol || a.name || '').localeCompare(String(b.symbol || b.name || ''), 'fa')
      return sort.direction === 'asc' ? result : -result
    }
    if (sort.key === 'goldPortfolioReportDate') {
      const av = String(a.goldPortfolioReportDate || '')
      const bv = String(b.goldPortfolioReportDate || '')
      if (!av && !bv) return 0
      if (!av) return 1
      if (!bv) return -1
      return sort.direction === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av)
    }
    const rawA = a[sort.key]
    const rawB = b[sort.key]
    const validA = Number.isFinite(Number(rawA))
    const validB = Number.isFinite(Number(rawB))
    if (!validA && !validB) return 0
    if (!validA) return 1
    if (!validB) return -1
    const av = sort.absolute ? Math.abs(Number(rawA)) : Number(rawA)
    const bv = sort.absolute ? Math.abs(Number(rawB)) : Number(rawB)
    return sort.direction === 'asc' ? av - bv : bv - av
  }), [enrichedRows, sort])

  const sortableColumns = [
    { key: 'name', label: 'صندوق' },
    { key: 'marketPrice', label: 'آخرین قیمت' },
    { key: 'marketRedemptionNav', label: 'NAV ابطال' },
    { key: 'marketBubble', label: 'حباب NAV' },
    { key: 'goldBarAssetPct', label: 'درصد شمش' },
    { key: 'goldCoinAssetPct', label: 'درصد سکه' },
    { key: 'intrinsicBubble', label: 'حباب ذاتی' },
    { key: 'totalGoldBubble', label: 'حباب کل' },
    { key: 'impliedDollarRate', label: 'دلار ضمنی' },
    { key: 'goldPortfolioReportDate', label: 'تاریخ پورتفو' },
  ]

  const changeSort = (key) => setSort((current) => {
    if (current.key === key) return { key, direction: current.direction === 'asc' ? 'desc' : 'asc', absolute: false }
    return { key, direction: 'asc', absolute: false }
  })

  const marketCoverage = rows.filter((row) => Number.isFinite(row.marketBubble)).length
  const totalCoverage = rows.filter((row) => Number.isFinite(row.totalGoldBubble)).length
  const portfolioDate = rows.find((row) => row.goldPortfolioRequestedDate)?.goldPortfolioRequestedDate
  const barDate = rows.find((row) => row.goldBarPriceDate)?.goldBarPriceDate
  const macroDates = [...new Set(rows.flatMap((row) => [row.goldUsdPriceDate, row.goldOuncePriceDate]).filter(Boolean))]
  const hasMixedDates = Boolean(barDate && macroDates.length && macroDates.some((date) => date !== barDate))
  const closestToZero = enrichedRows.filter((row) => Number.isFinite(row.totalGoldBubble)).sort((a, b) => Math.abs(a.totalGoldBubble) - Math.abs(b.totalGoldBubble))[0]
  const lowestTotal = enrichedRows.filter((row) => Number.isFinite(row.totalGoldBubble)).sort((a, b) => a.totalGoldBubble - b.totalGoldBubble)[0]
  const lowestNav = enrichedRows.filter((row) => Number.isFinite(row.marketBubble)).sort((a, b) => a.marketBubble - b.marketBubble)[0]
  const goldChangeRows = useMemo(() => enrichedRows
    .filter((row) => Number.isFinite(row.goldBarAssetPctChange) || Number.isFinite(row.goldCoinAssetPctChange))
    .sort((a, b) => Math.max(Math.abs(b.goldBarAssetPctChange || 0), Math.abs(b.goldCoinAssetPctChange || 0)) - Math.max(Math.abs(a.goldBarAssetPctChange || 0), Math.abs(a.goldCoinAssetPctChange || 0))), [enrichedRows])
  const previousPortfolioDate = enrichedRows.find((row) => row.previousGoldPortfolioRequestedDate)?.previousGoldPortfolioRequestedDate

  const exportColumns = [
    { label: 'نام صندوق', exportValue: (row) => row.name },
    { label: 'نماد', exportValue: (row) => row.symbol || '' },
    { label: 'نوع معامله', exportValue: (row) => row.isETF ? 'ETF' : 'صدور و ابطالی' },
    { label: 'آخرین قیمت', exportValue: (row) => row.marketPrice },
    { label: 'NAV ابطال', exportValue: (row) => row.marketRedemptionNav },
    { label: 'حباب NAV (درصد)', exportValue: (row) => row.marketBubble },
    { label: 'سهم شمش (درصد)', exportValue: (row) => row.goldBarAssetPct },
    { label: 'تغییر سهم شمش نسبت به ماه قبل (واحد درصد)', exportValue: (row) => row.goldBarAssetPctChange },
    { label: 'سهم سکه (درصد)', exportValue: (row) => row.goldCoinAssetPct },
    { label: 'تغییر سهم سکه نسبت به ماه قبل (واحد درصد)', exportValue: (row) => row.goldCoinAssetPctChange },
    { label: 'حباب ذاتی (درصد)', exportValue: (row) => row.intrinsicBubble },
    { label: 'حباب کل (درصد)', exportValue: (row) => row.totalGoldBubble },
    { label: 'دلار ضمنی (تومان)', exportValue: (row) => row.impliedDollarRate },
    { label: 'تاریخ پورتفو', exportValue: (row) => row.goldPortfolioReportDate },
  ]
  const finishExport = async (phone) => {
    setExportBusy(true)
    try {
      await recordExportLead({ phone, page: window.location.pathname, fileName: 'gold-fund-bubble-today' })
    } catch {
      // As on the other tables, a temporary lead-service failure does not block the user's file.
    } finally {
      setExportBusy(false)
      setPhoneModalOpen(false)
    }
    exportRowsToCsv({ columns: exportColumns, rows, fileName: 'gold-fund-bubble-today' })
  }
  const handleExport = () => {
    const savedPhone = getSavedExportPhone()
    if (savedPhone) finishExport(savedPhone)
    else setPhoneModalOpen(true)
  }
  const handlePngExport = async () => {
    if (loading || !rows.length || pngBusy) return
    setPngBusy(true)
    try {
      const rankedRows = [...rows]
        .filter((row) => Number.isFinite(row.totalGoldBubble))
        .sort((a, b) => Math.abs(a.totalGoldBubble) - Math.abs(b.totalGoldBubble))
      await exportRowsToPng({
        columns: [
          { key: '__rank', label: 'رتبه', exportValue: (_row, index) => index + 1 },
          { key: 'name', label: 'نام صندوق', exportValue: (row) => row.name },
          { key: 'aum', label: 'دارایی تحت مدیریت (میلیارد تومان)', exportValue: (row) => Number.isFinite(Number(row.sizeRial)) ? Math.round(Number(row.sizeRial) / 1e10) : null },
          { key: 'return', label: 'حباب کل (درصد)', exportValue: (row) => `${faNum(row.totalGoldBubble, 1)}٪` },
        ],
        rows: rankedRows,
        fileName: 'gold-fund-bubble-today',
        title: '۱۰ صندوق طلای نزدیک‌تر به ارزش واقعی',
        subtitle: `حباب کل صندوق‌های طلا · داده ${faDate(snapshot.date)}`,
      })
    } finally {
      setPngBusy(false)
    }
  }

  return (
    <main className="relative min-h-screen bg-[linear-gradient(180deg,#090e15_0%,#0b111a_42%,#080d14_100%)] px-3 pb-20 pt-16 sm:px-6 sm:pt-20 lg:pt-20" dir="rtl">
      <PhoneCaptureModal open={phoneModalOpen} busy={exportBusy} onClose={() => setPhoneModalOpen(false)} onSubmit={(phone) => finishExport(saveExportPhone(phone))} />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[30rem] bg-[radial-gradient(circle_at_78%_8%,rgba(251,191,36,.09),transparent_42%)]" />
      <div className="relative mx-auto max-w-7xl">
        <nav aria-label="مسیر صفحه" className="mb-3 flex flex-wrap items-center gap-2 text-[0.68rem] text-text-muted">
          <Link to="/" className="hover:text-neon-cyan">رصد</Link><span>/</span>
          <Link to="/funds/commodity/" className="hover:text-neon-cyan">صندوق‌های طلا</Link><span>/</span>
          <span className="text-white/80">حباب صندوق طلا</span>
        </nav>

        <header className="mb-3 flex flex-col gap-3 border-b border-white/[0.08] pb-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-3 text-[0.68rem]">
              <span className="inline-flex items-center gap-2 text-amber-200"><i className="h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_14px_rgba(251,191,36,.8)]" />داده به‌روز بازار</span>
              <span className="text-text-muted">آخرین تاریخ صندوق‌ها: {faDate(snapshot.date)}</span>
            </div>
            <h1 className="text-3xl leading-tight tracking-tight text-white sm:text-4xl" style={{ fontWeight: 950 }}>حباب صندوق‌های طلا امروز</h1>
          </div>
          <button type="button" onClick={() => window.location.reload()} disabled={loading} className="inline-flex h-11 w-fit items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.045] px-4 text-xs text-white transition hover:border-amber-300/30 hover:bg-amber-300/[0.08] hover:text-amber-200 disabled:opacity-50" style={{ fontWeight: 850 }}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> تازه‌سازی داده</button>
        </header>

        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c131d] shadow-[0_28px_90px_rgba(0,0,0,.22)]" aria-labelledby="bubble-chart-title">
          <div className="flex flex-col gap-1 border-b border-white/[0.07] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex items-center gap-3">
              <p className="text-[0.65rem] text-amber-200">مقایسه تصویری</p>
              <h2 id="bubble-chart-title" className="text-lg text-white sm:text-xl" style={{ fontWeight: 950 }}>نمودار حباب همه صندوق‌های طلا</h2>
            </div>
            <p className="text-[0.65rem] leading-5 text-text-muted">مرتب از کمترین تا بیشترین؛ خط وسط ارزش مبناست.</p>
          </div>
          <div className="p-3 sm:p-4">{!loading && rows.length > 0 ? <BubbleComparisonChart rows={rows} /> : <div className="grid h-[22rem] place-items-center rounded-xl border border-white/[0.06] bg-black/15"><span className="text-xs text-text-muted">{loading ? 'در حال آماده‌سازی نمودار همه صندوق‌ها…' : 'داده‌ای برای نمودار در دسترس نیست.'}</span></div>}</div>
        </section>

        <section className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-b border-white/[0.08] pb-6 sm:grid-cols-4" aria-label="خلاصه داده">
            {[
              ['صندوق تحت پوشش', loading ? '…' : faNum(rows.length)],
              ['ETF دارای نماد', loading ? '…' : faNum(listedGoldFunds.length)],
              ['دارای حباب NAV', loading ? '…' : `${faNum(marketCoverage)} از ${faNum(rows.length)}`],
              ['دارای حباب کل', loading ? '…' : `${faNum(totalCoverage)} از ${faNum(rows.length)}`],
            ].map(([label, value]) => (
              <div key={label}>
                <div className="text-[0.68rem] text-text-muted">{label}</div>
                <div className="mt-1 text-base text-white" style={{ fontWeight: 900 }}>{value}</div>
              </div>
            ))}
        </section>

        <section id="lowest-gold-bubble" className="mt-9" aria-labelledby="today-gold-bubble-summary">
            <div className="mb-4 flex items-end justify-between gap-4">
              <div><p className="text-[0.68rem] text-amber-200">خلاصه بازار</p><h2 id="today-gold-bubble-summary" className="mt-1 text-2xl text-white" style={{ fontWeight: 950 }}>سه پاسخ سریع برای امروز</h2></div>
              <p className="hidden text-[0.68rem] text-text-muted sm:block">کمترین یعنی منفی‌ترین مقدار، نه نزدیک‌ترین مقدار به صفر</p>
            </div>
            <div className="grid min-h-[9.5rem] gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-3">
              {[
                ['کمترین حباب کل', lowestTotal, lowestTotal?.totalGoldBubble, 'جمع حباب NAV و حباب ذاتی'],
                ['کمترین حباب NAV', lowestNav, lowestNav?.marketBubble, 'فاصله قیمت بازار با NAV ابطال'],
                ['نزدیک‌ترین حباب کل به صفر', closestToZero, closestToZero?.totalGoldBubble, 'کمترین فاصله از ارزش مبنا'],
              ].map(([label, fund, value, hint], index) => {
                const cardClass = `block min-h-[9.5rem] bg-[#0d141e] p-5 transition-colors sm:p-6 ${index === 0 ? 'relative overflow-hidden' : ''}`
                const content = <>{index === 0 && <span className="absolute inset-x-0 top-0 h-px bg-amber-300" />}<div className="text-[0.68rem] text-text-muted">{label}</div>{fund ? <div className="mt-4 flex items-end justify-between gap-4"><strong className="text-xl text-white">{fund.symbol || fund.name}</strong><span className="text-lg"><BubbleValue value={value} /></span></div> : <div className="mt-4 flex items-center justify-between gap-4" aria-hidden="true"><span className="h-6 w-16 animate-pulse rounded bg-white/[0.07]" /><span className="h-6 w-14 animate-pulse rounded bg-white/[0.07]" /></div>}<p className="mt-3 text-[0.66rem] leading-5 text-text-muted">{hint}</p></>
                return fund
                  ? <Link key={label} to={fundPagePath(fund)} state={{ fund }} className={`${cardClass} hover:bg-[#111b27]`}>{content}</Link>
                  : <div key={label} className={cardClass}>{content}</div>
              })}
            </div>
          </section>

        <div className="mt-5 flex min-h-14 items-start gap-3 border-r-2 border-amber-300/60 bg-amber-300/[0.035] px-4 py-3 text-[0.7rem] leading-6 text-text-muted">
            <AlertTriangle size={15} className="mt-1 shrink-0 text-amber-300" />
            {loading ? <span className="mt-1 h-3 w-3/4 animate-pulse rounded bg-white/[0.07]" aria-label="در حال بررسی تاریخ منابع داده" /> : hasMixedDates ? <p>مبنای حباب ذاتی کاملاً هم‌زمان نیست: شمش و سکه {faDate(barDate)} و دلار یا اونس {macroDates.map(faDate).join(' و ')}. بنابراین حباب ذاتی و حباب کل، برآورد مبتنی بر آخرین داده موجود هستند.</p> : <p>تاریخ واقعی قیمت، NAV و گزارش ترکیب دارایی هر صندوق در جدول نمایش داده می‌شود تا تازگی مبنای محاسبه قابل بررسی باشد.</p>}
        </div>

        <nav aria-label="راهنمای صفحه حباب صندوق طلا" className="mt-6 flex flex-wrap gap-2 text-[0.68rem]">
          {[
            ['کمترین حباب امروز', '#lowest-gold-bubble'],
            ['نمودار همه صندوق‌ها', '#bubble-chart-title'],
            ['جدول حباب امروز', '#gold-bubble-table-title'],
            ['حباب صندوق طلا چیست؟', '#gold-bubble-guide'],
            ['روش محاسبه', '#gold-bubble-types'],
            ['سؤالات پرتکرار', '#gold-bubble-faq'],
          ].map(([label, href]) => <a key={href} href={href} className="rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-text-muted transition hover:border-amber-300/25 hover:text-amber-200">{label}</a>)}
        </nav>

        {!loading && rows.length > 0 && <GoldImpliedDollarChart rows={rows} referenceRate={exchangeRate} />}

        <section className="mt-10 overflow-hidden rounded-3xl border border-amber-300/15 bg-[#0c131d]" aria-labelledby="gold-portfolio-change-title">
          <div className="border-b border-white/[0.07] px-5 py-6 sm:px-7">
            <p className="text-[0.68rem] text-amber-200">مقایسه ماهانه پورتفو</p>
            <h2 id="gold-portfolio-change-title" className="mt-1 text-2xl text-white sm:text-3xl" style={{ fontWeight: 950 }}>تغییر سهم شمش و سکه نسبت به ماه قبل</h2>
            <p className="mt-3 text-xs leading-6 text-text-muted">مقایسه گزارش‌های جدید {faDate(portfolioDate)} با snapshot {faDate(previousPortfolioDate)}؛ صندوقی که هنوز گزارش جدید نداده، تغییر ساختگی صفر نمی‌گیرد.</p>
          </div>
          {goldChangeRows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-xs"><thead className="bg-black/20 text-text-muted"><tr><th className="px-5 py-3 text-right">صندوق</th><th className="px-4 py-3 text-left">شمش ماه قبل</th><th className="px-4 py-3 text-left">شمش فعلی / تغییر</th><th className="px-4 py-3 text-left">سکه ماه قبل</th><th className="px-4 py-3 text-left">سکه فعلی / تغییر</th><th className="px-4 py-3 text-left">تاریخ واقعی گزارش</th></tr></thead><tbody className="divide-y divide-white/[0.045]">{goldChangeRows.map((row) => <tr key={row.fundKey || row.regNo} className="hover:bg-white/[0.025]"><td className="px-5 py-3.5 text-white" style={{ fontWeight: 850 }}>{row.symbol || row.name}</td><td className="px-4 py-3.5 text-left text-text-muted">{Number.isFinite(row.previousGoldBarAssetPct) ? `${faNum(row.previousGoldBarAssetPct, 2)}٪` : '—'}</td><td className="px-4 py-3.5 text-left"><AllocationValue value={row.goldBarAssetPct} change={row.goldBarAssetPctChange} /></td><td className="px-4 py-3.5 text-left text-text-muted">{Number.isFinite(row.previousGoldCoinAssetPct) ? `${faNum(row.previousGoldCoinAssetPct, 2)}٪` : '—'}</td><td className="px-4 py-3.5 text-left"><AllocationValue value={row.goldCoinAssetPct} change={row.goldCoinAssetPctChange} /></td><td className="px-4 py-3.5 text-left text-text-muted">{faDate(row.previousGoldPortfolioReportDate)} ← {faDate(row.goldPortfolioReportDate)}</td></tr>)}</tbody></table></div> : <p className="px-5 py-8 text-sm text-text-muted">هنوز دو گزارش با تاریخ واقعی متفاوت برای مقایسه موجود نیست.</p>}
        </section>

        <section className="mt-10 overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0c131d]" aria-labelledby="gold-bubble-table-title">
          <div className="flex flex-col gap-5 border-b border-white/[0.07] px-5 py-6 lg:flex-row lg:items-center lg:justify-between sm:px-7">
            <div>
              <div className="flex flex-wrap items-center gap-3"><h2 id="gold-bubble-table-title" className="text-2xl text-white sm:text-3xl" style={{ fontWeight: 950 }}>جدول حباب صندوق‌های طلا</h2><span className="rounded-full bg-white/[0.055] px-2.5 py-1 text-[0.65rem] text-text-muted">{faNum(rows.length)} صندوق</span></div>
              <p className="mt-3 text-xs leading-6 text-text-muted">ترتیب اولیه: کمترین حباب کل. برای تغییر ترتیب روی عنوان ستون بزنید.</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="text-[0.66rem] leading-5 text-text-muted sm:text-left"><div>پورتفو: {faDate(portfolioDate)}</div><div>شمش و سکه: {faDate(barDate)}</div><div>دلار مرجع: {faNum(exchangeRate?.priceToman)} تومان · {faDate(exchangeRate?.sourceDate)} {exchangeRate?.sourceTime || ''}</div></div>
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <button type="button" onClick={handleExport} disabled={loading || !rows.length || exportBusy} className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-amber-300 px-2 text-[0.68rem] text-[#171107] transition hover:bg-amber-200 disabled:opacity-50 sm:px-4 sm:text-xs" style={{ fontWeight: 950 }}><Download size={16} /> اکسل</button>
                <button type="button" onClick={handlePngExport} disabled={loading || !rows.length || pngBusy} className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-cyan-300/30 bg-cyan-300/[.08] px-2 text-[0.68rem] text-cyan-200 transition hover:border-cyan-300/55 hover:bg-cyan-300/[.13] disabled:opacity-50 sm:px-4 sm:text-xs" style={{ fontWeight: 950 }}><FileImage size={16} className={pngBusy ? 'animate-pulse' : ''} /> PNG ده رتبه</button>
              </div>
            </div>
          </div>

          <div className="space-y-2 p-3 md:hidden">
            {rows.map((row) => <article key={row.fundKey || row.id} className="rounded-xl border border-white/[0.07] bg-black/15 p-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><strong className="text-sm text-amber-200">{row.symbol || 'غیر ETF'}</strong><p className="mt-1 line-clamp-2 text-[0.65rem] leading-5 text-text-muted">{row.name}</p></div><div className="text-left"><span className="text-[0.55rem] text-text-muted">حباب کل</span><div className="mt-1 text-base"><BubbleValue value={row.totalGoldBubble} /></div></div></div><dl className="mt-3 grid grid-cols-2 gap-2"><div className="rounded-lg bg-white/[0.025] p-2"><dt className="text-[0.56rem] text-text-muted">حباب NAV</dt><dd className="mt-1"><BubbleValue value={row.marketBubble} /></dd></div><div className="rounded-lg bg-white/[0.025] p-2"><dt className="text-[0.56rem] text-text-muted">حباب ذاتی</dt><dd className="mt-1"><BubbleValue value={row.intrinsicBubble} /></dd></div><div className="rounded-lg bg-white/[0.025] p-2"><dt className="text-[0.56rem] text-text-muted">سهم شمش</dt><dd className="mt-1"><AllocationValue value={row.goldBarAssetPct} change={row.goldBarAssetPctChange} /></dd></div><div className="rounded-lg bg-white/[0.025] p-2"><dt className="text-[0.56rem] text-text-muted">دلار ضمنی</dt><dd className="mt-1 text-xs text-amber-100">{Number.isFinite(row.impliedDollarRate) ? faNum(Math.round(row.impliedDollarRate)) : '—'}</dd></div></dl>{row.insCode && !row.isCatalogOnly && <Link to={`${fundPagePath(row)}/`} className="mt-3 inline-flex text-xs text-neon-cyan">صفحه صندوق ←</Link>}</article>)}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[1120px] border-collapse text-right text-xs">
              <thead className="bg-black/20 text-text-muted">
                <tr>
                  {sortableColumns.map((column) => (
                    <th key={column.key} scope="col" aria-sort={sort.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'} className="whitespace-nowrap border-b border-white/[0.06] px-2 py-2.5" style={{ fontWeight: 800 }}>
                      <button type="button" onClick={() => changeSort(column.key)} className={`inline-flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-right transition hover:bg-white/[0.05] hover:text-white ${sort.key === column.key ? 'text-amber-200' : ''}`}>
                        {column.label}
                        {sort.key === column.key ? (sort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />) : <ArrowUpDown size={13} className="opacity-35" />}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.fundKey || row.id} className="border-b border-white/[0.045] transition-colors last:border-0 hover:bg-white/[0.025]">
                    <th scope="row" className="px-4 py-3.5">
                      {row.insCode && !row.isCatalogOnly ? (
                        <Link to={`${fundPagePath(row)}/`} className="group inline-flex items-center gap-3 text-white hover:text-amber-200">
                          <span className="grid h-8 min-w-9 place-items-center rounded-lg border border-amber-300/15 bg-amber-300/[0.07] px-2 text-amber-200" style={{ fontWeight: 900 }}>{row.symbol}</span>
                          <span className="max-w-52 truncate text-[0.68rem] text-text-muted group-hover:text-white">{row.name}</span>
                        </Link>
                      ) : (
                        <div className="inline-flex items-center gap-3 text-white">
                          <span className="grid h-8 min-w-9 place-items-center rounded-lg border border-amber-300/15 bg-amber-300/[0.07] px-2 text-amber-200" style={{ fontWeight: 900 }}>{row.symbol || 'غیر ETF'}</span>
                          <span><span className="block max-w-52 truncate text-[0.68rem] text-text-muted">{row.name}</span><small className="mt-0.5 block text-[0.56rem] text-amber-200/70">{row.isCatalogOnly ? 'تازه‌وارد بازار' : 'صدور و ابطالی'}</small></span>
                        </div>
                      )}
                    </th>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-text-primary">{faNum(row.marketPrice)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-text-primary">{faNum(row.marketRedemptionNav)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5"><BubbleValue value={row.marketBubble} /></td>
                    <td className="whitespace-nowrap px-4 py-3.5"><AllocationValue value={row.goldBarAssetPct} change={row.goldBarAssetPctChange} /></td>
                    <td className="whitespace-nowrap px-4 py-3.5"><AllocationValue value={row.goldCoinAssetPct} change={row.goldCoinAssetPctChange} /></td>
                    <td className="whitespace-nowrap px-4 py-3.5"><BubbleValue value={row.intrinsicBubble} /></td>
                    <td className="whitespace-nowrap px-4 py-3.5"><BubbleValue value={row.totalGoldBubble} /></td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-amber-100">{Number.isFinite(row.impliedDollarRate) ? `${faNum(Math.round(row.impliedDollarRate))} تومان` : row.isETF ? '—' : 'قابل معامله نیست'}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-text-muted">{faDate(row.goldPortfolioReportDate)}</td>
                  </tr>
                ))}
                {!loading && !rows.length && <tr><td colSpan="10" className="px-5 py-12 text-center text-text-muted">{error || 'داده قابل‌نمایش برای صندوق‌های طلا پیدا نشد.'}</td></tr>}
                {loading && !rows.length && <tr><td colSpan="10" className="px-5 py-12 text-center text-text-muted">در حال دریافت تازه‌ترین داده صندوق‌های طلا…</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="border-t border-white/[0.06] px-5 py-4 text-[0.66rem] leading-6 text-text-muted sm:px-7">
            پوشش شامل {faNum(listedGoldFunds.length)} صندوق ETF و {faNum(portfolioOnlyFunds.length)} صندوق صدور و ابطالی است. دلار ضمنی از نرخ مرجع و حباب کل محاسبه می‌شود؛ صندوق صدور و ابطالی قیمت معامله بازار ندارد.
          </div>
        </section>

        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <Link to="/blog/gold-fund-disadvantages/" className="text-neon-cyan hover:text-white">ریسک‌های خرید صندوق طلا</Link>
          <Link to="/blog/how-to-buy-gold-investment-fund/" className="text-neon-cyan hover:text-white">راهنمای ثبت سفارش صندوق طلا</Link>
        </p>

        <section id="gold-bubble-guide" className="mt-10 overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0c131d]" aria-labelledby="gold-bubble-guide-title">
          <div className="border-b border-white/[0.07] px-5 py-7 sm:px-7">
            <p className="text-[0.68rem] text-amber-200">راهنمای جامع و کاربردی</p>
            <h2 id="gold-bubble-guide-title" className="mt-1 text-2xl text-white sm:text-3xl" style={{ fontWeight: 950 }}>حباب صندوق طلا چیست و چگونه محاسبه می‌شود؟</h2>
            <p className="mt-4 max-w-4xl text-sm leading-8 text-text-muted">
              حباب صندوق طلا نشان می‌دهد قیمت خریدوفروش هر واحد صندوق چقدر با ارزش مبنای آن فاصله دارد. اگر قیمت بازار بالاتر از NAV باشد حباب مثبت و اگر پایین‌تر باشد حباب منفی است. این عدد برای مقایسه قیمت‌گذاری صندوق‌ها مفید است، اما به‌تنهایی بهترین زمان خرید یا فروش را تعیین نمی‌کند.
            </p>
            <Link to="/blog/best-gold-funds-in-stock-market/" className="mt-4 inline-flex text-xs text-amber-200 hover:text-white" style={{ fontWeight: 850 }}>
              بهترین صندوق های طلا در بورس؛ راهنمای انتخاب ←
            </Link>
            <Link to="/blog/how-to-calculate-gold-fund-bubble/" className="mt-4 inline-flex text-xs text-neon-cyan hover:text-white" style={{ fontWeight: 850 }}>
              آموزش مرحله‌به‌مرحله محاسبه حباب صندوق طلا با مثال ←
            </Link>
            <Link to="/blog/positive-negative-gold-fund-bubble/" className="mt-2 inline-flex text-xs text-neon-cyan hover:text-white" style={{ fontWeight: 850 }}>
              حباب مثبت و منفی صندوق طلا چه معنایی دارد؟ ←
            </Link>
            <Link to="/blog/nav-intrinsic-total-gold-fund-bubble/" className="mt-2 inline-flex text-xs text-neon-cyan hover:text-white" style={{ fontWeight: 850 }}>
              تفاوت حباب NAV، حباب ذاتی و حباب کل ←
            </Link>
            <Link to="/blog/good-gold-fund-bubble-percentage/" className="mt-2 inline-flex text-xs text-neon-cyan hover:text-white" style={{ fontWeight: 850 }}>
              حباب صندوق طلا چند درصد مناسب است؟ ←
            </Link>
            <Link to="/blog/is-negative-gold-fund-bubble-buy-opportunity/" className="mt-2 inline-flex text-xs text-neon-cyan hover:text-white" style={{ fontWeight: 850 }}>
              آیا حباب منفی صندوق طلا فرصت خرید است؟ ←
            </Link>
            <Link to="/blog/why-gold-fund-bubble-changes/" className="mt-2 inline-flex text-xs text-neon-cyan hover:text-white" style={{ fontWeight: 850 }}>
              چرا حباب صندوق طلا تغییر می‌کند؟ ←
            </Link>
            <Link to="/blog/gold-fund-bubble-impact-on-return/" className="mt-2 inline-flex text-xs text-neon-cyan hover:text-white" style={{ fontWeight: 850 }}>
              تأثیر حباب صندوق طلا بر بازده چیست؟ ←
            </Link>
          </div>

          <div className="grid gap-px bg-white/[0.07] lg:grid-cols-2">
            <article className="bg-[#0c131d] p-5 sm:p-7">
              <h3 className="text-lg text-white" style={{ fontWeight: 900 }}>فرمول حباب NAV صندوق طلا</h3>
              <div dir="ltr" className="mt-5 rounded-2xl border border-cyan-300/15 bg-cyan-300/[0.055] px-4 py-5 text-center text-sm text-cyan-100 sm:text-base" style={{ fontWeight: 850 }}>
                (قیمت بازار − NAV ابطال) ÷ NAV ابطال × ۱۰۰
              </div>
              <p className="mt-5 text-xs leading-7 text-text-muted">مثال: اگر آخرین قیمت یک واحد صندوق ۱۰٬۲۰۰ ریال و NAV ابطال آن ۱۰٬۰۰۰ ریال باشد، حباب NAV برابر با مثبت ۲ درصد است؛ یعنی واحد صندوق ۲ درصد بالاتر از NAV معامله می‌شود.</p>
            </article>
            <article className="bg-[#0c131d] p-5 sm:p-7">
              <h3 className="text-lg text-white" style={{ fontWeight: 900 }}>حباب چند درصد برای خرید مناسب است؟</h3>
              <p className="mt-5 text-xs leading-7 text-text-muted">عدد ثابت و همیشگی وجود ندارد. نزدیک‌بودن حباب به صفر فقط نشان می‌دهد فاصله قیمت بازار و ارزش مبنا کمتر است. پیش از تصمیم، تازگی NAV، نقدشوندگی، فاصله بهترین سفارش خرید و فروش، ترکیب شمش و سکه و افق سرمایه‌گذاری را نیز بررسی کنید.</p>
              <div className="mt-5 grid grid-cols-3 gap-2 text-center text-[0.68rem]">
                <div className="rounded-xl bg-cyan-300/[0.07] p-3"><strong className="block text-cyan-300">منفی</strong><span className="mt-1 block text-text-muted">زیر ارزش مبنا</span></div>
                <div className="rounded-xl bg-white/[0.045] p-3"><strong className="block text-white">نزدیک صفر</strong><span className="mt-1 block text-text-muted">فاصله کمتر</span></div>
                <div className="rounded-xl bg-rose-300/[0.07] p-3"><strong className="block text-rose-300">مثبت</strong><span className="mt-1 block text-text-muted">بالای ارزش مبنا</span></div>
              </div>
            </article>
          </div>

          <div className="grid gap-4 border-t border-white/[0.07] p-5 sm:grid-cols-2 sm:p-7 lg:grid-cols-4">
            {[
              ['حباب NAV یا اسمی', 'فاصله قیمت معامله با NAV ابطال اعلام‌شده صندوق.'],
              ['حباب ذاتی', 'اثر وزنی حباب شمش و سکه موجود در آخرین پرتفوی صندوق.'],
              ['حباب کل', 'اثر مرکب حباب NAV و حباب ذاتی برای مقایسه یکپارچه.'],
              ['حباب واقعی', 'برآورد فاصله قیمت صندوق با ارزش روز دارایی‌های طلای پشتوانه.'],
            ].map(([title, description]) => (
              <article key={title} className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                <h3 className="text-sm text-white" style={{ fontWeight: 900 }}>{title}</h3>
                <p className="mt-2 text-[0.72rem] leading-6 text-text-muted">{description}</p>
              </article>
            ))}
          </div>

          <article className="border-t border-white/[0.07] px-5 py-6 sm:px-7">
            <h3 className="text-lg text-white" style={{ fontWeight: 900 }}>آیا حباب منفی صندوق طلا فرصت خرید است؟</h3>
            <p className="mt-3 max-w-5xl text-xs leading-7 text-text-muted">نه لزوماً. حباب منفی می‌تواند از فشار فروش، فاصله زمانی انتشار NAV، نقدشوندگی پایین یا تغییر سریع قیمت شمش و سکه ایجاد شود. حباب منفی زمانی اطلاعات مفیدتری می‌دهد که NAV تازه باشد، حجم و ارزش معاملات مناسب باشد و فاصله سفارش خرید و فروش غیرعادی نباشد.</p>
          </article>
        </section>

        <section id="gold-bubble-types" className="mt-10 grid gap-px overflow-hidden rounded-3xl border border-white/[0.08] bg-white/[0.08] lg:grid-cols-2">
          <article className="bg-[#0c131d] p-5 sm:p-7">
            <p className="text-[0.68rem] text-amber-200">روش محاسبه</p>
            <h2 className="mt-1 text-2xl text-white" style={{ fontWeight: 950 }}>حباب کل از چه ساخته می‌شود؟</h2>
            <div className="mt-6 flex flex-col gap-3 text-xs sm:flex-row sm:items-stretch">
              <div className="flex-1 rounded-xl bg-cyan-300/[0.06] p-4"><strong className="text-cyan-300">حباب NAV</strong><p className="mt-2 leading-6 text-text-muted">اختلاف قیمت معامله با NAV ابطال</p></div>
              <span className="grid place-items-center text-text-muted">+</span>
              <div className="flex-1 rounded-xl bg-amber-300/[0.06] p-4"><strong className="text-amber-200">حباب ذاتی</strong><p className="mt-2 leading-6 text-text-muted">اثر وزنی حباب شمش و سکه</p></div>
              <span className="grid place-items-center text-text-muted">=</span>
              <div className="flex-1 rounded-xl bg-white/[0.04] p-4"><strong className="text-white">حباب کل</strong><p className="mt-2 leading-6 text-text-muted">اثر مرکب دو حباب برای مقایسه</p></div>
            </div>
            <p className="mt-5 text-xs leading-7 text-text-muted">ترکیب شمش و سکه از آخرین گزارش قابل‌استفاده کدال گرفته می‌شود و تاریخ واقعی هر صندوق در جدول باقی می‌ماند.</p>
          </article>
          <article className="bg-[#0c131d] p-5 sm:p-7">
            <p className="text-[0.68rem] text-amber-200">نحوه تفسیر</p>
            <h2 className="mt-1 text-2xl text-white" style={{ fontWeight: 950 }}>عدد مثبت و منفی چه می‌گوید؟</h2>
            <div className="mt-6 divide-y divide-white/[0.06]">
              <div className="pb-5"><strong className="text-rose-300">حباب مثبت</strong><p className="mt-2 text-xs leading-7 text-text-muted">قیمت بازار بالاتر از مبنای محاسبه است؛ این فاصله می‌تواند با تغییر قیمت یا NAV تعدیل شود.</p></div>
              <div className="pt-5"><strong className="text-cyan-300">حباب منفی</strong><p className="mt-2 text-xs leading-7 text-text-muted">قیمت بازار پایین‌تر از مبناست، اما به‌تنهایی سیگنال خرید نیست؛ نقدشوندگی و تأخیر NAV را هم بررسی کنید.</p></div>
            </div>
          </article>
        </section>

        <section id="gold-bubble-faq" className="mt-10 border-t border-white/[0.08] pt-8">
          <div className="grid gap-7 lg:grid-cols-[.6fr_1.4fr]">
            <div><p className="text-[0.68rem] text-amber-200">راهنمای کوتاه</p><h2 className="mt-1 text-2xl text-white" style={{ fontWeight: 950 }}>سؤالات پرتکرار</h2></div>
            <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
              {goldBubbleFaq.map((item) => (
                <details key={item.question} className="group py-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm text-white" style={{ fontWeight: 850 }}>{item.question}<span className="text-amber-200 transition-transform group-open:rotate-90">‹</span></summary>
                  <p className="mt-3 max-w-4xl text-sm leading-8 text-text-muted">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <div className="mt-8 flex flex-col gap-4 border-t border-white/[0.08] pt-6 text-xs leading-7 text-text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>این صفحه ابزار مقایسه است و توصیه خرید یا فروش نیست.</p>
          <Link to="/funds/commodity/" className="inline-flex items-center gap-2 text-amber-200 hover:text-white" style={{ fontWeight: 900 }}>مشاهده همه صندوق‌های طلا <ArrowLeft size={15} /></Link>
        </div>

        <section className="mt-4 text-[0.68rem] leading-7 text-text-muted" aria-label="منابع داده">
          منابع: <a href="https://www.fipiran.com/" target="_blank" rel="noopener noreferrer" className="text-white/75 hover:text-white">فیپیران</a>،{' '}
          <a href="https://www.tsetmc.com/" target="_blank" rel="noopener noreferrer" className="text-white/75 hover:text-white">مدیریت فناوری بورس تهران</a>،{' '}
          <a href="https://codal.ir/" target="_blank" rel="noopener noreferrer" className="text-white/75 hover:text-white">کدال</a> و{' '}
          <a href="https://www.ime.co.ir/" target="_blank" rel="noopener noreferrer" className="text-white/75 hover:text-white">بورس کالای ایران</a>.
        </section>
      </div>
    </main>
  )
}
