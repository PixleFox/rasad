import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BadgeDollarSign,
  BarChart3,
  ChevronDown,
  CircleHelp,
  Info,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  WalletCards,
} from 'lucide-react'
import {
  coveredCallMetrics,
  enrichOptionAnalytics,
  intrinsicValue,
  liquidityInfo,
  longCallMetrics,
  longPutMetrics,
  moneyness,
  normalizeOptionRows,
  optionCandidates,
  optionDecisionMetrics,
  probabilityBeyond,
} from '../lib/options'

const ENDPOINTS = [
  '/api/tsetmc/Instrument/GetInstrumentOptionMarketWatch/1',
  '/api/tsetmc/Instrument/GetInstrumentOptionMarketWatch/2',
]

const MODES = [
  { id: 'call', title: 'فکر می‌کنم بالا می‌رود', short: 'صعود', note: 'خرید اختیار خرید', icon: ArrowUp },
  { id: 'put', title: 'فکر می‌کنم پایین می‌آید', short: 'ریزش', note: 'خرید اختیار فروش', icon: ArrowDown },
  { id: 'covered', title: 'این سهم را دارم', short: 'درآمد', note: 'کاورد کال', icon: WalletCards },
]

const fa = new Intl.NumberFormat('fa-IR')
const money = (value) => `${fa.format(Math.round(value || 0))} ریال`
const toman = (rialValue) => `${fa.format(Math.round((rialValue || 0) / 10))} تومان`
const percent = (value, signed = false) => {
  if (!Number.isFinite(value)) return '—'
  const prefix = signed && value > 0 ? '+' : ''
  return `${prefix}${fa.format(Number((value * 100).toFixed(1)))}٪`
}
const compactMoney = (value) => {
  if (!Number.isFinite(value)) return '—'
  if (Math.abs(value) >= 1e12) return `${fa.format(Number((value / 1e12).toFixed(1)))} هزار میلیارد ریال`
  if (Math.abs(value) >= 1e9) return `${fa.format(Number((value / 1e9).toFixed(1)))} میلیارد ریال`
  if (Math.abs(value) >= 1e6) return `${fa.format(Number((value / 1e6).toFixed(1)))} میلیون ریال`
  return money(value)
}

function expiryLabel(raw) {
  const value = String(raw || '')
  if (!/^\d{8}$/.test(value)) return value || '—'
  const date = new Date(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T12:00:00`)
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'short', day: 'numeric' }).format(date)
}

function Stat({ label, value, accent = '', hint = '' }) {
  return (
    <div className="rounded-2xl border border-white/8 bg-black/20 p-3" title={hint || undefined}>
      <div className="flex items-center gap-1 text-[11px] text-gray-400">{label}{hint && <CircleHelp size={11} />}</div>
      <div className={`mt-1 text-sm font-black sm:text-base ${accent}`}>{value}</div>
    </div>
  )
}

function MoneynessBadge({ value }) {
  const styles = value.code === 'ITM'
    ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
    : value.code === 'OTM'
      ? 'border-violet-400/25 bg-violet-400/10 text-violet-200'
      : 'border-amber-400/25 bg-amber-400/10 text-amber-200'
  return <span className={`rounded-full border px-2 py-1 text-[10px] font-black ${styles}`}>{value.code} · {value.label}</span>
}

function Liquidity({ info }) {
  const styles = info.tone === 'high'
    ? 'bg-emerald-400/10 text-emerald-300 border-emerald-400/20'
    : info.tone === 'medium'
      ? 'bg-amber-400/10 text-amber-200 border-amber-400/20'
      : 'bg-rose-400/10 text-rose-200 border-rose-400/20'
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-bold ${styles}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{info.label}</span>
}

function PayoffChart({ row, mode, contracts, ownedUnits }) {
  const width = 640
  const height = 220
  const padding = { top: 18, right: 18, bottom: 32, left: 18 }
  const minSpot = Math.max(1, Math.min(row.spot, row.strike) * 0.55)
  const maxSpot = Math.max(row.spot, row.strike) * 1.5
  const count = Math.max(1, contracts || 1)
  const covered = Math.max(row.contractSize, Math.floor((ownedUnits || row.contractSize) / row.contractSize) * row.contractSize)
  const points = Array.from({ length: 61 }, (_, index) => {
    const futureSpot = minSpot + (maxSpot - minSpot) * index / 60
    let profit
    let hold = null
    if (mode === 'call') profit = (Math.max(futureSpot - row.strike, 0) - row.callAsk) * row.contractSize * count
    else if (mode === 'put') profit = (Math.max(row.strike - futureSpot, 0) - row.putAsk) * row.contractSize * count
    else {
      profit = (Math.min(futureSpot, row.strike) - row.spot + row.callBid) * covered
      hold = (futureSpot - row.spot) * covered
    }
    return { futureSpot, profit, hold }
  })
  const values = points.flatMap((point) => point.hold === null ? [point.profit] : [point.profit, point.hold])
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const range = Math.max(1, high - low)
  const x = (value) => padding.left + (value - minSpot) / (maxSpot - minSpot) * (width - padding.left - padding.right)
  const y = (value) => padding.top + (high - value) / range * (height - padding.top - padding.bottom)
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(point.futureSpot).toFixed(1)},${y(point.profit).toFixed(1)}`).join(' ')
  const holdLine = mode === 'covered' ? points.map((point, index) => `${index ? 'L' : 'M'}${x(point.futureSpot).toFixed(1)},${y(point.hold).toFixed(1)}`).join(' ') : ''
  const breakeven = mode === 'call' ? row.strike + row.callAsk : mode === 'put' ? row.strike - row.putAsk : row.spot - row.callBid
  return (
    <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/70 p-3">
      <div className="mb-2 flex items-center justify-between gap-3 text-[10px] text-gray-400"><span>سود و زیان در سررسید</span><span>اعداد با تعداد انتخابی شما</span></div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full overflow-visible" role="img" aria-label="نمودار سود و زیان استراتژی در سررسید">
        <defs><linearGradient id={`profit-${mode}-${row.callSymbol}`} x1="0" y1="0" x2="1" y2="0"><stop stopColor="#22d3ee" /><stop offset="1" stopColor="#34d399" /></linearGradient></defs>
        <line x1={padding.left} y1={y(0)} x2={width - padding.right} y2={y(0)} stroke="#64748b" strokeDasharray="5 5" />
        <line x1={x(row.spot)} y1={padding.top} x2={x(row.spot)} y2={height - padding.bottom} stroke="#38bdf8" strokeOpacity=".45" />
        <line x1={x(breakeven)} y1={padding.top} x2={x(breakeven)} y2={height - padding.bottom} stroke="#fbbf24" strokeDasharray="4 4" />
        <path d={line} fill="none" stroke={`url(#profit-${mode}-${row.callSymbol})`} strokeWidth="4" strokeLinecap="round" />
        {holdLine && <path d={holdLine} fill="none" stroke="#94a3b8" strokeWidth="2" strokeDasharray="6 5" />}
        <text x={x(row.spot)} y={height - 8} textAnchor="middle" fill="#7dd3fc" fontSize="11">قیمت فعلی</text>
        <text x={Math.min(width - 50, Math.max(50, x(breakeven)))} y={padding.top + 10} textAnchor="middle" fill="#fbbf24" fontSize="11">سربه‌سر</text>
        <text x={padding.left} y={height - 8} fill="#94a3b8" fontSize="10">{fa.format(Math.round(minSpot))}</text>
        <text x={width - padding.right} y={height - 8} textAnchor="end" fill="#94a3b8" fontSize="10">{fa.format(Math.round(maxSpot))}</text>
      </svg>
      {mode === 'covered' && <div className="mt-1 flex gap-4 text-[10px] text-gray-400"><span className="text-emerald-300">— کاورد کال</span><span>--- نگهداری ساده سهم</span></div>}
    </div>
  )
}

function AdvancedMetrics({ row, mode, decision }) {
  const isPut = mode === 'put'
  const tradedValue = isPut ? row.putTradedValue : row.callTradedValue
  const openInterest = isPut ? row.putOpenInterest : row.callOpenInterest
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Stat label="ارزش ذاتی" value={money(decision.intrinsic)} hint="ارزشی که همین حالا از اختلاف قیمت سهم و قیمت اعمال وجود دارد." />
      <Stat label="ارزش زمانی" value={money(decision.timeValue)} hint="بخشی از پریمیوم که بابت زمان و نوسان باقی‌مانده پرداخت می‌شود." />
      <Stat label="ارزش نظری BS" value={money(decision.theoretical)} hint="قیمت نظری بلک–شولز با IV میانه قراردادهای همین سررسید و نرخ بهره انتخابی." />
      <Stat label="نوسان ضمنی IV" value={percent(decision.iv)} hint="نوسانی که قیمت فعلی بازار در مدل بلک–شولز منعکس می‌کند؛ پیش‌بینی قطعی نیست." />
      <Stat label="پریمیوم ÷ قیمت سهم" value={percent(decision.premiumToSpot)} />
      <Stat label="ارزش معاملات" value={compactMoney(tradedValue)} />
      <Stat label="ارزش سرخط خرید" value={compactMoney(decision.bestLineValue)} hint="ارزش کل سفارش‌های موجود در بهترین قیمت فروشنده." />
      <Stat label="موقعیت باز" value={fa.format(openInterest || 0)} />
    </div>
  )
}

function DirectionCard({ row, mode, budgetToman, move, rate, rank }) {
  const [expanded, setExpanded] = useState(false)
  const decision = optionDecisionMetrics(row, mode, move, rate)
  const contracts = Math.max(1, Math.floor((budgetToman * 10) / (decision.ask * row.contractSize)))
  const target = row.spot * (1 + (mode === 'call' ? move : -move) / 100)
  const metrics = mode === 'call' ? longCallMetrics(row, contracts, target) : longPutMetrics(row, contracts, target)
  const symbol = mode === 'call' ? row.callSymbol : row.putSymbol
  const info = liquidityInfo(decision.bid, decision.ask, decision.depth)
  const profitTone = metrics.profit >= 0 ? 'text-emerald-300' : 'text-rose-300'
  return (
    <article className="rounded-3xl border border-white/10 bg-white/[0.045] p-4 shadow-xl shadow-black/10 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div><div className="flex flex-wrap items-center gap-2"><div className="text-lg font-black text-white">{symbol}</div><MoneynessBadge value={decision.moneyness} />{rank === 1 && <span className="rounded-full bg-cyan-300 px-2 py-1 text-[10px] font-black text-slate-950">رتبه ۱ فیلتر فعلی</span>}</div><div className="mt-1 text-xs text-gray-400">اعمال {money(row.strike)} · سررسید {expiryLabel(row.endDate)} · {fa.format(row.days)} روز</div></div>
        <Liquidity info={info} />
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-gradient-to-l from-cyan-400/12 to-transparent p-4"><div className="text-xs text-gray-300">اگر سناریوی {fa.format(move)}٪ رخ دهد</div><div className={`mt-1 text-xl font-black ${profitTone}`}>{metrics.profit >= 0 ? 'سود ' : 'زیان '}{toman(Math.abs(metrics.profit))}</div><div className={`mt-1 text-xs ${profitTone}`}>{percent(metrics.returnOnPremium, true)} بازده روی پول آپشن</div></div>
        <div className="rounded-2xl border border-white/8 bg-black/20 p-4"><div className="text-xs text-gray-400">احتمال ضمنی سود در سررسید</div><div className="mt-1 text-xl font-black text-white">{percent(decision.profitProbability)}</div><div className="mt-1 text-[10px] leading-5 text-gray-500">بر پایه قیمت بازار و بلک–شولز؛ تضمین یا پیش‌بینی نیست</div></div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="با بودجه تو" value={`${fa.format(contracts)} قرارداد`} />
        <Stat label="هزینه خرید" value={toman(metrics.cost)} />
        <Stat label="سربه‌سر" value={money(metrics.breakeven)} />
        <Stat label="حرکت لازم" value={percent(metrics.breakevenMove, true)} accent={Math.abs(metrics.breakevenMove) <= 0.1 ? 'text-emerald-300' : 'text-amber-200'} />
      </div>

      <AdvancedMetrics row={row} mode={mode} decision={decision} />
      <button onClick={() => setExpanded((value) => !value)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 py-2.5 text-xs font-bold text-gray-200 hover:bg-white/10"><BarChart3 size={16} />{expanded ? 'بستن نمودار' : 'نمودار سود و زیان'}</button>
      {expanded && <PayoffChart row={row} mode={mode} contracts={contracts} />}
    </article>
  )
}

function CoveredCard({ row, ownedUnits, move, rate, rank }) {
  const [expanded, setExpanded] = useState(false)
  const target = row.spot * (1 + move / 100)
  const metrics = coveredCallMetrics(row, ownedUnits, target)
  const info = liquidityInfo(row.callBid, row.callAsk, row.callBidDepth)
  const iv = row.callIv || row.callReferenceVol || 0.5
  const assignmentProbability = probabilityBeyond(row.strike, row.spot, row.days, rate, iv, 'above')
  const intrinsic = intrinsicValue('call', row.spot, row.strike)
  const decision = {
    intrinsic,
    timeValue: Math.max(row.callBid - intrinsic, 0),
    theoretical: row.callTheoretical,
    iv,
    premiumToSpot: metrics.premiumToSpot,
    bestLineValue: metrics.bestLineValue,
  }
  const moneyState = moneyness('call', row.spot, row.strike)
  const difference = metrics.coveredProfit - metrics.holdProfit
  return (
    <article className="rounded-3xl border border-white/10 bg-white/[0.045] p-4 shadow-xl shadow-black/10 sm:p-5">
      <div className="flex items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><div className="text-lg font-black text-white">فروش {row.callSymbol}</div><MoneynessBadge value={moneyState} />{rank === 1 && <span className="rounded-full bg-amber-300 px-2 py-1 text-[10px] font-black text-slate-950">رتبه ۱ فیلتر فعلی</span>}</div><div className="mt-1 text-xs text-gray-400">اعمال {money(row.strike)} · سررسید {expiryLabel(row.endDate)} · {fa.format(row.days)} روز</div></div><Liquidity info={info} /></div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-gradient-to-l from-amber-400/12 to-transparent p-4"><div className="text-xs text-gray-300">پریمیومی که امروز می‌گیری</div><div className="mt-1 text-xl font-black text-amber-200">{toman(metrics.credit)}</div><div className="mt-1 text-xs text-gray-400">پوشش اولیه افت: {percent(metrics.downsideBuffer)}</div></div>
        <div className="rounded-2xl border border-white/8 bg-black/20 p-4"><div className="text-xs text-gray-400">YTM کاورد در صورت اعمال</div><div className="mt-1 text-xl font-black text-emerald-300">{percent(metrics.ytm, true)}</div><div className="mt-1 text-[10px] leading-5 text-gray-500">بازده سالانه‌شده فروش مؤثر؛ برای مقایسه، نه تضمین بازده</div></div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="حداکثر بازده دوره" value={percent(metrics.maxReturn, true)} />
        <Stat label="فروش مؤثر" value={money(metrics.effectiveSale)} />
        <Stat label="احتمال ضمنی اعمال" value={percent(assignmentProbability)} />
        <Stat label="پریمیوم ÷ سهم" value={percent(metrics.premiumToSpot)} />
      </div>

      <AdvancedMetrics row={row} mode="call" decision={decision} />
      <div className="mt-3 rounded-2xl border border-white/8 bg-black/15 p-3 text-xs leading-6 text-gray-300">در سناریوی {move >= 0 ? `${fa.format(move)}٪ رشد` : `${fa.format(Math.abs(move))}٪ افت`}، کاورد کال نسبت به نگهداری ساده <strong className={difference >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{toman(Math.abs(difference))} {difference >= 0 ? 'بهتر' : 'کمتر'}</strong> نتیجه می‌دهد.</div>
      <button onClick={() => setExpanded((value) => !value)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 py-2.5 text-xs font-bold text-gray-200 hover:bg-white/10"><BarChart3 size={16} />{expanded ? 'بستن نمودار مقایسه' : 'نمودار کاورد در برابر نگهداری'}</button>
      {expanded && <PayoffChart row={row} mode="covered" ownedUnits={ownedUnits} />}
    </article>
  )
}

export default function Options() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [updatedAt, setUpdatedAt] = useState(null)
  const [mode, setMode] = useState('call')
  const [underlyingCode, setUnderlyingCode] = useState('')
  const [budgetToman, setBudgetToman] = useState(100_000_000)
  const [ownedUnits, setOwnedUnits] = useState(1000)
  const [move, setMove] = useState(10)
  const [sortBy, setSortBy] = useState('balance')
  const [moneyFilter, setMoneyFilter] = useState('all')
  const [riskFilter, setRiskFilter] = useState('all')
  const [coverageMin, setCoverageMin] = useState(0)
  const [ratePercent, setRatePercent] = useState(30)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const responses = await Promise.all(ENDPOINTS.map((url) => fetch(url, { cache: 'no-store' })))
      if (responses.some((response) => !response.ok)) throw new Error('داده بازار در دسترس نیست')
      const payloads = await Promise.all(responses.map((response) => response.json()))
      const normalized = normalizeOptionRows(payloads)
      if (!normalized.length) throw new Error('قرارداد فعال پیدا نشد')
      setRows(normalized)
      setUpdatedAt(new Date())
      setUnderlyingCode((current) => current && normalized.some((row) => row.underlyingCode === current) ? current : normalized.find((row) => row.underlying === 'اهرم')?.underlyingCode || normalized[0].underlyingCode)
    } catch (loadError) {
      setError(loadError.message || 'خطا در دریافت داده بازار')
    } finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  const rate = ratePercent / 100
  const analyticsRows = useMemo(() => enrichOptionAnalytics(rows, rate), [rows, rate])
  const underlyings = useMemo(() => {
    const map = new Map()
    analyticsRows.forEach((row) => { if (!map.has(row.underlyingCode)) map.set(row.underlyingCode, row) })
    return [...map.values()].sort((a, b) => a.underlying.localeCompare(b.underlying, 'fa'))
  }, [analyticsRows])
  const current = analyticsRows.find((row) => row.underlyingCode === underlyingCode)

  const candidates = useMemo(() => {
    const base = optionCandidates(analyticsRows, mode, underlyingCode, 200)
    const withMetrics = base.map((row) => {
      if (mode !== 'covered') return { row, decision: optionDecisionMetrics(row, mode, move, rate) }
      const covered = coveredCallMetrics(row, ownedUnits, row.spot * (1 + move / 100))
      const iv = row.callIv || row.callReferenceVol || 0.5
      return { row, covered, moneyState: moneyness('call', row.spot, row.strike), probability: probabilityBeyond(row.strike, row.spot, row.days, rate, iv, 'above'), info: liquidityInfo(row.callBid, row.callAsk, row.callBidDepth) }
    }).filter((item) => {
      const state = mode === 'covered' ? item.moneyState.code : item.decision.moneyness.code
      if (moneyFilter !== 'all' && state !== moneyFilter) return false
      if (mode === 'covered' && item.covered.downsideBuffer < coverageMin / 100) return false
      const info = mode === 'covered' ? item.info : liquidityInfo(item.decision.bid, item.decision.ask, item.decision.depth)
      if (riskFilter === 'liquid' && info.tone !== 'high') return false
      if (riskFilter === 'conservative') {
        if (mode === 'covered') return item.moneyState.code === 'OTM' && item.covered.downsideBuffer >= 0.03
        return item.decision.moneyness.code !== 'OTM' && Math.abs(item.decision.breakeven / item.row.spot - 1) <= 0.1
      }
      return true
    })
    withMetrics.sort((a, b) => {
      if (mode === 'covered') {
        if (sortBy === 'probability') return (a.probability || 0) - (b.probability || 0)
        if (sortBy === 'premium') return b.covered.premiumToSpot - a.covered.premiumToSpot
        if (sortBy === 'value') return b.row.callTradedValue - a.row.callTradedValue
        if (sortBy === 'line') return b.covered.bestLineValue - a.covered.bestLineValue
        return b.covered.ytm - a.covered.ytm
      }
      if (sortBy === 'profit') return b.decision.scenarioReturn - a.decision.scenarioReturn
      if (sortBy === 'probability') return (b.decision.profitProbability || 0) - (a.decision.profitProbability || 0)
      if (sortBy === 'value') return (mode === 'put' ? b.row.putTradedValue - a.row.putTradedValue : b.row.callTradedValue - a.row.callTradedValue)
      if (sortBy === 'line') return b.decision.bestLineValue - a.decision.bestLineValue
      if (sortBy === 'premium') return a.decision.premiumToSpot - b.decision.premiumToSpot
      return b.decision.balanceScore - a.decision.balanceScore
    })
    return withMetrics.slice(0, 16).map((item) => item.row)
  }, [analyticsRows, mode, underlyingCode, move, rate, ownedUnits, moneyFilter, riskFilter, coverageMin, sortBy])

  const chooseMode = (nextMode) => {
    setMode(nextMode)
    setMove(nextMode === 'put' ? 10 : nextMode === 'covered' ? 0 : 10)
    setSortBy(nextMode === 'covered' ? 'ytm' : 'balance')
    setMoneyFilter('all')
    setCoverageMin(0)
  }

  return (
    <main className="min-h-screen px-3 pb-20 pt-20 text-white sm:px-6 sm:pt-24 lg:px-8" dir="rtl">
      <div className="mx-auto max-w-7xl">
        <section className="relative overflow-hidden rounded-[2rem] border border-cyan-400/15 bg-gradient-to-br from-cyan-400/10 via-white/[0.035] to-violet-500/10 px-5 py-8 sm:px-8 lg:px-12 lg:py-12"><div className="pointer-events-none absolute -left-20 -top-20 h-72 w-72 rounded-full bg-cyan-400/10 blur-3xl" /><div className="relative max-w-3xl"><div className="mb-4 flex flex-wrap items-center gap-2"><span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 text-xs font-black text-emerald-300">کاملاً رایگان</span><span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-gray-300">رتبه‌بندی سود و احتمال</span><span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-gray-300">بلک–شولز و IV</span></div><h1 className="text-3xl font-black leading-tight sm:text-5xl">آپشن را با یک نگاه تصمیم بگیر</h1><p className="mt-4 max-w-2xl text-sm leading-7 text-gray-300 sm:text-base">بودجه و سناریویت را بگو؛ رصد قراردادها را با احتمال ضمنی سود، بازده سناریو، نقدشوندگی و ریسک مرتب می‌کند.</p></div></section>

        <section className="mt-6 grid gap-3 md:grid-cols-3">{MODES.map((item) => { const Icon = item.icon; const selected = mode === item.id; return <button key={item.id} onClick={() => chooseMode(item.id)} className={`rounded-3xl border p-5 text-right transition ${selected ? 'border-cyan-300/50 bg-cyan-400/10 shadow-lg shadow-cyan-950/20' : 'border-white/10 bg-white/[0.035] hover:border-white/20'}`}><div className="flex items-center gap-3"><span className={`grid h-11 w-11 place-items-center rounded-2xl ${selected ? 'bg-cyan-300 text-slate-950' : 'bg-white/8 text-gray-300'}`}><Icon size={21} /></span><span><strong className="block text-base">{item.title}</strong><span className="mt-1 block text-xs text-gray-400">{item.note}</span></span></div></button> })}</section>

        <section className="mt-6 rounded-3xl border border-white/10 bg-white/[0.035] p-4 sm:p-6">
          <div className="grid items-end gap-4 lg:grid-cols-4">
            <label><span className="mb-2 block text-xs font-bold text-gray-400">سهم یا صندوق</span><span className="relative block"><select value={underlyingCode} onChange={(event) => setUnderlyingCode(event.target.value)} className="h-12 w-full appearance-none rounded-2xl border border-white/10 bg-slate-950/80 px-4 text-sm font-bold outline-none focus:border-cyan-300/60">{underlyings.map((row) => <option key={row.underlyingCode} value={row.underlyingCode}>{row.underlying}</option>)}</select><ChevronDown className="pointer-events-none absolute left-4 top-3.5 text-gray-500" size={18} /></span></label>
            {mode === 'covered' ? <label><span className="mb-2 block text-xs font-bold text-gray-400">چند واحد داری؟</span><input type="number" min="0" step={current?.contractSize || 1000} value={ownedUnits} onChange={(event) => setOwnedUnits(Number(event.target.value))} className="h-12 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 text-sm font-bold outline-none" /></label> : <label><span className="mb-2 block text-xs font-bold text-gray-400">بودجه خرید آپشن (تومان)</span><input type="number" min="100000" step="1000000" value={budgetToman} onChange={(event) => setBudgetToman(Math.max(0, Number(event.target.value)))} className="h-12 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 text-sm font-bold outline-none" /></label>}
            <label><span className="mb-2 block text-xs font-bold text-gray-400">سناریوی قیمت در سررسید</span><div className="flex h-12 items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/80 px-4"><input type="range" min={mode === 'covered' ? -30 : 1} max="50" value={move} onChange={(event) => setMove(Number(event.target.value))} className="min-w-0 flex-1 accent-cyan-300" /><strong className="w-14 text-left text-sm">{mode === 'put' ? '−' : move > 0 ? '+' : ''}{fa.format(Math.abs(move))}٪</strong></div></label>
            <label><span className="mb-2 block text-xs font-bold text-gray-400">نرخ بدون ریسک مدل</span><div className="flex h-12 items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/80 px-4"><input type="range" min="15" max="45" value={ratePercent} onChange={(event) => setRatePercent(Number(event.target.value))} className="min-w-0 flex-1 accent-violet-300" /><strong className="w-12 text-left text-sm">{fa.format(ratePercent)}٪</strong></div></label>
          </div>
          {current && <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/8 pt-4 text-xs text-gray-400"><span>قیمت فعلی {current.underlying}: <strong className="text-white">{money(current.spot)}</strong></span><span>هر قرارداد: <strong className="text-white">{fa.format(current.contractSize)} واحد</strong></span>{updatedAt && <span>به‌روزرسانی: {updatedAt.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}</span>}<button onClick={load} disabled={loading} className="mr-auto flex items-center gap-1 text-cyan-300"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />تازه‌سازی</button></div>}
        </section>

        <section className="mt-4 rounded-3xl border border-white/10 bg-white/[0.025] p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-black"><SlidersHorizontal size={17} className="text-cyan-300" />فیلتر و مرتب‌سازی</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label><span className="mb-1 block text-[11px] text-gray-500">مرتب‌سازی بر اساس</span><select value={sortBy} onChange={(event) => setSortBy(event.target.value)} className="h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs">{mode === 'covered' ? <><option value="ytm">بیشترین YTM کاورد</option><option value="premium">بیشترین پریمیوم نسبت به سهم</option><option value="probability">کمترین احتمال اعمال</option></> : <><option value="balance">تعادل سود و احتمال</option><option value="profit">بیشترین سود سناریوی من</option><option value="probability">بیشترین احتمال ضمنی سود</option><option value="premium">کمترین پریمیوم نسبت به سهم</option></>}<option value="value">بیشترین ارزش معاملات</option><option value="line">قوی‌ترین سرخط</option></select></label>
            <label><span className="mb-1 block text-[11px] text-gray-500">وضعیت اعمال</span><select value={moneyFilter} onChange={(event) => setMoneyFilter(event.target.value)} className="h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs"><option value="all">همه قراردادها</option><option value="ITM">ITM · داخل پول</option><option value="ATM">ATM · روی پول</option><option value="OTM">OTM · خارج پول</option></select></label>
            <label><span className="mb-1 block text-[11px] text-gray-500">فیلتر ریسک</span><select value={riskFilter} onChange={(event) => setRiskFilter(event.target.value)} className="h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs"><option value="all">بدون محدودیت</option><option value="conservative">پوشش ریسک مناسب‌تر</option><option value="liquid">فقط نقدشوندگی بهتر</option></select></label>
            {mode === 'covered' ? <label><span className="mb-1 block text-[11px] text-gray-500">حداقل پوشش افت با پریمیوم</span><select value={coverageMin} onChange={(event) => setCoverageMin(Number(event.target.value))} className="h-10 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-xs"><option value="0">بدون حداقل</option><option value="2">حداقل ۲٪</option><option value="5">حداقل ۵٪</option><option value="10">حداقل ۱۰٪</option></select></label> : <div className="rounded-xl border border-cyan-400/10 bg-cyan-400/5 px-3 py-2 text-[10px] leading-5 text-gray-400"><strong className="text-cyan-200">تعادل سود و احتمال</strong><br />۵۵٪ احتمال ضمنی + ۳۰٪ بازده سناریو + ۱۵٪ نقدشوندگی</div>}
          </div>
        </section>

        {mode === 'covered' && current && ownedUnits < current.contractSize && <div className="mt-4 rounded-2xl border border-amber-400/20 bg-amber-400/8 p-4 text-sm text-amber-100">برای کاورد کال روی {current.underlying} حداقل {fa.format(current.contractSize)} واحد لازم است.</div>}

        <section className="mt-8"><div className="mb-4 flex items-end justify-between gap-4"><div><div className="text-xs font-black text-cyan-300">{MODES.find((item) => item.id === mode)?.short}</div><h2 className="mt-1 text-xl font-black">نتیجه‌های مرتب‌شده برای تصمیم</h2></div><div className="hidden text-xs text-gray-500 sm:block">{fa.format(candidates.length)} قرارداد قابل نمایش</div></div>
          {loading ? <div className="grid min-h-52 place-items-center rounded-3xl border border-white/10 bg-white/[0.03] text-gray-400"><RefreshCw className="mb-3 animate-spin text-cyan-300" />در حال محاسبه قراردادها...</div> : error ? <div className="rounded-3xl border border-rose-400/20 bg-rose-400/8 p-8 text-center text-rose-100">{error}</div> : candidates.length === 0 ? <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-8 text-center text-gray-400">با این فیلترها قراردادی پیدا نشد.</div> : <div className="grid gap-4 xl:grid-cols-2">{candidates.map((row, index) => mode === 'covered' ? <CoveredCard key={`${row.callSymbol}-${row.endDate}`} row={row} ownedUnits={ownedUnits} move={move} rate={rate} rank={index + 1} /> : <DirectionCard key={`${mode}-${row.callSymbol}-${row.putSymbol}-${row.endDate}`} row={row} mode={mode} budgetToman={budgetToman} move={move} rate={rate} rank={index + 1} />)}</div>}
        </section>

        <section className="mt-8 grid gap-4 md:grid-cols-3"><div className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"><Activity className="text-cyan-300" /><h3 className="mt-3 font-black">احتمال ضمنی، نه پیش‌گویی</h3><p className="mt-2 text-xs leading-6 text-gray-400">احتمال‌ها از قیمت بازار، IV و بلک–شولز به دست می‌آیند. برای مقایسه قراردادها مفیدند اما احتمال واقعی آینده را تضمین نمی‌کنند.</p></div><div className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"><BadgeDollarSign className="text-emerald-300" /><h3 className="mt-3 font-black">ارزش ذاتی با مدل فرق دارد</h3><p className="mt-2 text-xs leading-6 text-gray-400">ارزش ذاتی فقط اختلاف قیمت سهم و اعمال است؛ ارزش نظری BS زمان، نرخ بهره و نوسان را هم وارد محاسبه می‌کند.</p></div><div className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"><ShieldCheck className="text-amber-200" /><h3 className="mt-3 font-black">کاورد، بیمه کامل نیست</h3><p className="mt-2 text-xs leading-6 text-gray-400">پریمیوم فقط به اندازه نسبت نمایش‌داده‌شده افت سهم را پوشش می‌دهد و در برابر ریزش بزرگ همچنان زیان خواهید داشت.</p></div></section>
        <p className="mt-6 text-center text-[11px] leading-6 text-gray-500"><Info size={12} className="ml-1 inline" />منبع بازار: مدیریت فناوری بورس تهران. کارمزد و مالیات احتمالی لحاظ نشده‌اند. این ابزار توصیه خرید یا فروش نیست.</p>
      </div>
    </main>
  )
}
