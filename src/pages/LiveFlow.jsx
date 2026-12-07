import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Activity, ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { fetchFundCompare, todayISO, FUND_TYPES, fundPagePath } from '../lib/fipiran'
import { fetchTsetmcLiveBatch } from '../lib/tsetmcBatch'
import { detailedFundGroup } from '../lib/fundGroups'
import { isFundMarketOpen } from '../lib/marketHours'

function readFundLive(fund, payload) {
  const c = payload?.clientType || null
  const p = payload?.closingPriceInfo || null
  if (!c && !p) return null

  const pClose = Number(p?.pClosing) || Number(p?.pDrCotVal) || Number(fund.navRet) || Number(fund.cancelNav) || 0
  const pLast  = Number(p?.pDrCotVal) || 0
  const pYest  = Number(p?.priceYesterday) || 0
  const netVol = c ? (Number(c.buy_I_Volume) || 0) - (Number(c.sell_I_Volume) || 0) : null
  const volume = Number(p?.qTotTran5J) || 0
  const tradeValueRial = Number(p?.qTotCap) || (volume * pClose)
  const count = (value) => c && value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
    ? Number(value)
    : null

  return {
    netFlow:      Number.isFinite(netVol) ? (netVol === 0 ? 0 : pClose > 0 ? (netVol * pClose) / 1e10 : null) : null, // ورود پول (میلیارد تومان)
    tradeValue:   p ? tradeValueRial / 1e10 : null,           // ارزش معاملات (میلیارد تومان)
    changeLast:   pYest > 0 ? ((pLast  - pYest) / pYest) * 100 : null, // درصد آخرین
    changeClose:  pYest > 0 ? ((pClose - pYest) / pYest) * 100 : null, // درصد پایانی
    individualBuyers: count(c?.buy_CountI),
    individualSellers: count(c?.sell_CountI),
    legalBuyers: count(c?.buy_CountN),
    legalSellers: count(c?.sell_CountN),
  }
}

function fundInstrumentCodes(fund) {
  return [...new Set([
    fund?.insCode,
    ...(fund?.marketInstruments || []).map((item) => item?.insCode),
  ].filter(Boolean).map(String))]
}

const canonicalFundSymbol = (value) => String(value || '').trim().replace(/[۲۴24]$/, '')

function consolidateFundBoards(funds) {
  const grouped = new Map()
  for (const fund of funds) {
    const symbol = canonicalFundSymbol(fund.symbol)
    const key = `${Number(fund.type) || ''}:${symbol}`
    const instrument = fund.insCode ? { symbol: fund.symbol, insCode: fund.insCode } : null
    const instruments = [...(fund.marketInstruments || []), ...(instrument ? [instrument] : [])]
    if (!grouped.has(key)) {
      grouped.set(key, { ...fund, symbol, marketInstruments: instruments })
      continue
    }
    const current = grouped.get(key)
    const merged = [...(current.marketInstruments || []), ...instruments]
    const unique = [...new Map(merged.filter((item) => item?.insCode).map((item) => [String(item.insCode), item])).values()]
    grouped.set(key, {
      ...(fund.symbol === symbol ? fund : current),
      symbol,
      marketInstruments: unique,
    })
  }
  return [...grouped.values()]
}

function mergeFundLive(fund, batch) {
  const entries = fundInstrumentCodes(fund)
    .map((insCode) => ({ insCode, live: readFundLive(fund, batch[insCode]) }))
    .filter((item) => item.live)
  if (!entries.length) return null

  const primary = entries.find((item) => item.insCode === String(fund.insCode))?.live || entries[0].live
  const sum = (key) => {
    const values = entries.map((item) => item.live[key]).filter(Number.isFinite)
    return values.length ? values.reduce((total, value) => total + value, 0) : null
  }
  return {
    netFlow: sum('netFlow'),
    tradeValue: sum('tradeValue'),
    changeLast: primary.changeLast,
    changeClose: primary.changeClose,
    individualBuyers: sum('individualBuyers'),
    individualSellers: sum('individualSellers'),
    legalBuyers: sum('legalBuyers'),
    legalSellers: sum('legalSellers'),
  }
}

const REFRESH = 10

const TYPE_LABELS = {
  4: 'درآمد ثابت', 5: 'کالایی', 6: 'سهامی', 7: 'مختلط',
  11: 'بازارگردانی', 12: 'جسورانه', 21: 'بخشی', 22: 'اهرمی', 23: 'شاخصی',
}

function CategoryFlowChart({ categories, summary, formatNumber }) {
  if (!categories.length) return null
  const maxValue = Math.max(...categories.flatMap((item) => [item.inflow, item.outflow]), 1)
  const barHeight = (value) => value > 0 ? `${Math.max(18, (value / maxValue) * 100)}%` : '0%'
  const netTone = summary.net > 0 ? '#00FF9D' : summary.net < 0 ? '#FF5B7F' : '#94A3B8'

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className="mb-6 overflow-hidden rounded-3xl border border-white/[0.08] bg-[linear-gradient(145deg,rgba(10,18,31,.98),rgba(7,12,22,.92))] shadow-[0_24px_80px_rgba(0,0,0,.28)]"
      aria-label="نمودار ورود و خروج پول به تفکیک دسته صندوق"
    >
      <div className="flex flex-col gap-5 border-b border-white/[0.07] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-neon-cyan/20 bg-neon-cyan/10 text-neon-cyan"><Activity size={18} /></span>
            <div>
              <h2 className="text-lg text-white sm:text-xl" style={{ fontWeight: 900 }}>نقشه جریان پول دسته‌ها</h2>
              <p className="mt-1 text-[0.68rem] text-text-muted sm:text-xs">تجمیع خالص خرید حقیقی ETFهای هر دسته · میلیارد تومان</p>
            </div>
          </div>
        </div>

        <div className="grid w-full grid-cols-3 gap-1.5 sm:w-auto sm:gap-2">
          <div className="min-w-0 rounded-xl border border-neon-green/15 bg-neon-green/[0.06] px-2 py-2 sm:min-w-[105px] sm:px-3">
            <span className="flex items-center gap-1 text-[0.62rem] text-text-muted"><ArrowUpRight size={13} className="text-neon-green" />کل ورود</span>
            <strong className="mt-1 block text-sm tabular-nums text-neon-green">+{formatNumber(summary.inflow)}</strong>
          </div>
          <div className="min-w-0 rounded-xl border border-[#FF5B7F]/15 bg-[#FF5B7F]/[0.06] px-2 py-2 sm:min-w-[105px] sm:px-3">
            <span className="flex items-center gap-1 text-[0.62rem] text-text-muted"><ArrowDownRight size={13} className="text-[#FF5B7F]" />کل خروج</span>
            <strong className="mt-1 block text-sm tabular-nums text-[#FF5B7F]">−{formatNumber(summary.outflow)}</strong>
          </div>
          <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.035] px-2 py-2 sm:min-w-[112px] sm:px-3">
            <span className="text-[0.62rem] text-text-muted">برآیند کل</span>
            <strong className="mt-1 block text-sm tabular-nums" style={{ color: netTone }}>
              {summary.net > 0 ? '+' : summary.net < 0 ? '−' : ''}{formatNumber(Math.abs(summary.net))}
            </strong>
          </div>
        </div>
      </div>

      <div className="hidden px-4 pb-4 pt-5 sm:block sm:px-5">
        <div className="grid h-[345px] w-full gap-1.5 lg:gap-2.5" style={{ gridTemplateColumns: `repeat(${categories.length}, minmax(0, 1fr))` }}>
          {categories.map((item, index) => {
            const tone = item.net > 0 ? '#00FF9D' : item.net < 0 ? '#FF5B7F' : '#94A3B8'
            return (
              <div key={item.type} className="grid min-w-0 grid-rows-[125px_1px_125px_74px] text-center">
                <div className="relative flex items-end justify-center">
                  {item.inflow > 0 && (
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: barHeight(item.inflow) }}
                      transition={{ duration: 0.7, delay: index * 0.05, ease: 'easeOut' }}
                      className="relative w-7 rounded-t-lg border-x border-t border-neon-green/30 bg-gradient-to-t from-neon-green/45 to-neon-green shadow-[0_-8px_25px_rgba(0,255,157,.13)] md:w-9 lg:w-10 lg:rounded-t-xl"
                      title={`${item.label}: ورود ${formatNumber(item.inflow)} میلیارد تومان`}
                    >
                      <span className="absolute left-1/2 bottom-2 -translate-x-1/2 whitespace-nowrap text-[0.55rem] text-[#04120d] lg:text-[0.62rem]" style={{ fontWeight: 900 }}>+{formatNumber(item.inflow)}</span>
                    </motion.div>
                  )}
                </div>
                <div className="relative bg-white/20"><span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70 ring-4 ring-white/[0.05]" /></div>
                <div className="relative flex items-start justify-center">
                  {item.outflow > 0 && (
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: barHeight(item.outflow) }}
                      transition={{ duration: 0.7, delay: index * 0.05 + 0.08, ease: 'easeOut' }}
                      className="relative w-7 rounded-b-lg border-x border-b border-[#FF5B7F]/30 bg-gradient-to-b from-[#FF5B7F] to-[#FF5B7F]/45 shadow-[0_8px_25px_rgba(255,91,127,.13)] md:w-9 lg:w-10 lg:rounded-b-xl"
                      title={`${item.label}: خروج ${formatNumber(item.outflow)} میلیارد تومان`}
                    >
                      <span className="absolute left-1/2 top-2 -translate-x-1/2 whitespace-nowrap text-[0.55rem] text-[#21040b] lg:text-[0.62rem]" style={{ fontWeight: 900 }}>−{formatNumber(item.outflow)}</span>
                    </motion.div>
                  )}
                </div>
                <div className="pt-2">
                  <div
                    className="relative flex h-[64px] min-w-0 flex-col items-center justify-center border-l border-white/[0.055] bg-white/[0.018] px-1.5"
                    title={`${item.label}؛ برآیند تجمیعی ${formatNumber(Math.abs(item.net))} میلیارد تومان`}
                  >
                    <span className="absolute inset-x-2 top-0 h-[2px] rounded-full" style={{ background: tone, boxShadow: `0 0 10px ${tone}55` }} />
                    <div className="line-clamp-2 text-[0.56rem] leading-4 text-text-primary md:text-[0.6rem] lg:text-[0.66rem]" style={{ fontWeight: 850 }}>{item.label}</div>
                    <div className="mt-1 flex items-baseline justify-center gap-1 tabular-nums" style={{ color: tone }}>
                      <span className="text-[0.46rem] opacity-60">خالص</span>
                      <strong className="text-[0.64rem] lg:text-[0.76rem]" style={{ fontWeight: 950 }}>{item.net > 0 ? '+' : item.net < 0 ? '−' : ''}{formatNumber(Math.abs(item.net))}</strong>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="grid gap-2 p-4 sm:hidden">
        {categories.map((item, index) => {
          const tone = item.net > 0 ? '#00FF9D' : item.net < 0 ? '#FF5B7F' : '#94A3B8'
          return (
            <div key={item.type} className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-xs text-white" style={{ fontWeight: 850 }}>{item.label}</span>
                <span className="text-[0.65rem] tabular-nums" style={{ color: tone, fontWeight: 900 }}>خالص {item.net > 0 ? '+' : item.net < 0 ? '−' : ''}{formatNumber(Math.abs(item.net))}</span>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2"><span className="w-9 text-[0.58rem] text-neon-green">ورود</span><div className="h-5 flex-1 overflow-hidden rounded-md bg-white/[0.04]"><motion.div initial={{ width: 0 }} animate={{ width: `${item.inflow > 0 ? Math.max(6, item.inflow / maxValue * 100) : 0}%` }} transition={{ duration: .65, delay: index * .04 }} className="flex h-full min-w-0 items-center justify-end rounded-md bg-gradient-to-r from-neon-green/35 to-neon-green px-1.5 text-[0.55rem] text-[#04120d]" style={{ fontWeight: 900 }}>{item.inflow > 0 ? `+${formatNumber(item.inflow)}` : ''}</motion.div></div></div>
                <div className="flex items-center gap-2"><span className="w-9 text-[0.58rem] text-[#FF5B7F]">خروج</span><div className="h-5 flex-1 overflow-hidden rounded-md bg-white/[0.04]"><motion.div initial={{ width: 0 }} animate={{ width: `${item.outflow > 0 ? Math.max(6, item.outflow / maxValue * 100) : 0}%` }} transition={{ duration: .65, delay: index * .04 + .05 }} className="flex h-full min-w-0 items-center justify-end rounded-md bg-gradient-to-r from-[#FF5B7F]/35 to-[#FF5B7F] px-1.5 text-[0.55rem] text-[#21040b]" style={{ fontWeight: 900 }}>{item.outflow > 0 ? `−${formatNumber(item.outflow)}` : ''}</motion.div></div></div>
              </div>
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[0.06] px-5 py-3 text-[0.65rem] text-text-muted sm:px-6">
        <span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-neon-green" />بالای خط: ورود پول</span>
        <span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#FF5B7F]" />پایین خط: خروج پول</span>
        <span className="mr-auto">اعداد بر مبنای داده‌های زنده TSETMC</span>
      </div>
    </motion.section>
  )
}

export default function LiveFlow({ chartOnly = false }) {
  const [phase, setPhase] = useState('init')
  const [rows, setRows] = useState([])
  const [loadedCount, setLoadedCount] = useState(0)
  const [totalCount, setTotalCount] = useState(0)
  const [ts, setTs] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [now, setNow] = useState(new Date())
  const [sortKey, setSortKey] = useState('netFlow')
  const [sortDir, setSortDir] = useState('desc')
  const [typeFilter, setTypeFilter] = useState(0)
  const [subtypeFilter, setSubtypeFilter] = useState('all')
  const fundsRef = useRef([])
  const liveRef = useRef({})
  const liveInFlight = useRef(false)

  useEffect(() => {
    if (chartOnly) return
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [chartOnly])

  const buildRows = () =>
    fundsRef.current.map((f) => ({
      ...f,
      ...(liveRef.current[f.insCode] ?? {}),
    }))

  const fetchLive = useCallback(async () => {
    const funds = fundsRef.current
    if (!funds.length || liveInFlight.current) return
    liveInFlight.current = true
    setRefreshing(true)
    setLoadedCount(0)
    const results = {}
    try {
      const instrumentCodes = [...new Set(funds.flatMap(fundInstrumentCodes))]
      const batch = await fetchTsetmcLiveBatch(instrumentCodes)
      for (const fund of funds) results[fund.insCode] = mergeFundLive(fund, batch)
      setLoadedCount(instrumentCodes.length)
      const nextLive = { ...liveRef.current }
      for (const fund of funds) {
        const previous = liveRef.current[fund.insCode] ?? {}
        const next = results[fund.insCode]
        if (!next) continue
        nextLive[fund.insCode] = {
          netFlow: Number.isFinite(next.netFlow) ? next.netFlow : previous.netFlow,
          tradeValue: Number.isFinite(next.tradeValue) ? next.tradeValue : previous.tradeValue,
          changeLast: Number.isFinite(next.changeLast) ? next.changeLast : previous.changeLast,
          changeClose: Number.isFinite(next.changeClose) ? next.changeClose : previous.changeClose,
          individualBuyers: Number.isFinite(next.individualBuyers) ? next.individualBuyers : previous.individualBuyers,
          individualSellers: Number.isFinite(next.individualSellers) ? next.individualSellers : previous.individualSellers,
          legalBuyers: Number.isFinite(next.legalBuyers) ? next.legalBuyers : previous.legalBuyers,
          legalSellers: Number.isFinite(next.legalSellers) ? next.legalSellers : previous.legalSellers,
        }
      }
      liveRef.current = nextLive
      setRows(buildRows())
      setTs(new Date())
    } finally {
      liveInFlight.current = false
      setRefreshing(false)
    }
  }, [])

  const init = useCallback(async () => {
    try {
      setPhase('init')
      const snap = await fetchFundCompare(todayISO(), { reuseLive: true })
      const etfs = consolidateFundBoards(snap.funds.filter((f) => f.isETF && !f.isCharity && f.insCode && f.symbol))
      fundsRef.current = etfs
      setTotalCount(new Set(etfs.flatMap(fundInstrumentCodes)).size)
      await fetchLive()
      setPhase('done')
    } catch {
      setPhase('error')
    }
  }, [fetchLive])

  useEffect(() => { init() }, [init])

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && isFundMarketOpen()) fetchLive()
    }, REFRESH * 1000)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && isFundMarketOpen()) fetchLive()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchLive])

  function toggleSort(key) {
    if (sortKey === key) setSortDir((d) => d === 'desc' ? 'asc' : 'desc')
    else { setSortKey(key); setSortDir('desc') }
  }

  const typeOptions = useMemo(() => {
    const seen = new Set(rows.map((fund) => Number(fund.type)).filter(Boolean))
    return [{ id: 0, label: 'همه' }, ...[...seen].sort((a, b) => a - b).map((type) => ({
      id: type,
      label: TYPE_LABELS[type] || FUND_TYPES[type] || 'سایر',
    }))]
  }, [rows])

  const subtypeOptions = useMemo(() => {
    if (typeFilter !== 5 && typeFilter !== 21) return []
    const groups = new Map()
    rows.filter((fund) => Number(fund.type) === typeFilter).forEach((fund) => {
      const group = detailedFundGroup(fund)
      groups.set(group.key, { id: group.key, label: group.label.split('·').pop().trim() })
    })
    return [{ id: 'all', label: 'همه زیرگروه‌ها' }, ...[...groups.values()].sort((a, b) => a.label.localeCompare(b.label, 'fa'))]
  }, [rows, typeFilter])

  const matchesTypeFilter = useCallback(
    (fund) => (typeFilter === 0 || Number(fund.type) === typeFilter)
      && (subtypeFilter === 'all' || detailedFundGroup(fund).key === subtypeFilter),
    [typeFilter, subtypeFilter],
  )

  const displayRows = useMemo(() => {
    const r = rows.filter(matchesTypeFilter)
    return [...r].sort((a, b) => {
      const av = Number(a[sortKey])
      const bv = Number(b[sortKey])
      const aValid = Number.isFinite(av)
      const bValid = Number.isFinite(bv)
      if (aValid && !bValid) return -1
      if (!aValid && bValid) return 1
      if (!aValid && !bValid) return 0
      return sortDir === 'desc' ? bv - av : av - bv
    })
  }, [rows, matchesTypeFilter, sortKey, sortDir])

  const flowSummary = useMemo(() => {
    const base = rows.filter(matchesTypeFilter)
    return base.reduce((acc, fund) => {
      const value = Number(fund.netFlow)
      if (!Number.isFinite(value)) return acc
      if (value > 0) acc.inflow += value
      if (value < 0) acc.outflow += Math.abs(value)
      acc.net += value
      return acc
    }, { inflow: 0, outflow: 0, net: 0 })
  }, [rows, matchesTypeFilter])

  const categoryFlows = useMemo(() => {
    const grouped = new Map()
    rows.forEach((fund) => {
      const value = Number(fund.netFlow)
      if (!Number.isFinite(value)) return
      const type = Number(fund.type) || fund.type || 'other'
      if (!grouped.has(type)) grouped.set(type, {
        type,
        label: TYPE_LABELS[type] || FUND_TYPES[type] || 'سایر',
        inflow: 0,
        outflow: 0,
        net: 0,
      })
      const item = grouped.get(type)
      if (value > 0) item.inflow += value
      if (value < 0) item.outflow += Math.abs(value)
      item.net += value
    })
    return [...grouped.values()].sort((a, b) => (b.inflow + b.outflow) - (a.inflow + a.outflow))
  }, [rows])

  const totalCategoryFlow = useMemo(() => categoryFlows.reduce((acc, item) => ({
    inflow: acc.inflow + item.inflow,
    outflow: acc.outflow + item.outflow,
    net: acc.net + item.net,
  }), { inflow: 0, outflow: 0, net: 0 }), [categoryFlows])

  const fa = (n, dec = 1) =>
    Number.isFinite(Number(n))
      ? Number(n).toLocaleString('fa-IR', { maximumFractionDigits: dec, minimumFractionDigits: dec })
      : '—'

  const tinyLoader = () => (
    <span className="inline-block h-3 w-3 rounded-full border-2 border-neon-cyan/20 border-t-neon-cyan align-middle animate-spin" aria-label="در حال دریافت" />
  )

  const emptyCell = () => refreshing ? tinyLoader() : <span className="text-text-muted/40">—</span>

  const pctCell = (v) => {
    if (!Number.isFinite(v)) return emptyCell()
    const color = v > 0 ? '#00FF9D' : v < 0 ? '#FF3B6B' : '#8A94A6'
    return <span className="tabular-nums font-dana text-sm" style={{ fontWeight: 800, color }}>{(v > 0 ? '+' : '') + fa(v, 2)}٪</span>
  }

  const flowCell = (v) => {
    if (!Number.isFinite(v)) return emptyCell()
    const color = v > 0 ? '#00FF9D' : v < 0 ? '#FF3B6B' : '#8A94A6'
    return <span className="tabular-nums font-dana text-sm" style={{ fontWeight: 800, color }}>{(v > 0 ? '+' : '') + fa(v)} میلیارد تومان</span>
  }

  const participantCell = (fund) => {
    const values = [fund.individualBuyers, fund.individualSellers, fund.legalBuyers, fund.legalSellers]
    if (!values.some(Number.isFinite)) return emptyCell()
    const showCount = (value) => Number.isFinite(value) ? fa(value, 0) : '—'
    return (
      <div className="flex min-w-[128px] flex-col gap-1 text-[0.68rem] leading-5 font-dana">
        <span className="whitespace-nowrap text-text-primary" style={{ fontWeight: 700 }}>
          حقیقی: <span className="text-neon-green">خ {showCount(fund.individualBuyers)}</span>
          <span className="mx-1 text-text-muted/30">/</span>
          <span className="text-neon-pink">ف {showCount(fund.individualSellers)}</span>
        </span>
        <span className="whitespace-nowrap text-text-muted" style={{ fontWeight: 700 }}>
          حقوقی: <span className="text-neon-cyan">خ {showCount(fund.legalBuyers)}</span>
          <span className="mx-1 text-text-muted/30">/</span>
          <span style={{ color: '#FBBF24' }}>ف {showCount(fund.legalSellers)}</span>
        </span>
      </div>
    )
  }

  const COLS = [
    { key: 'symbol',      label: 'نماد',             sort: false },
    { key: 'netFlow',     label: 'ورود پول (میلیارد تومان)',    sort: true  },
    { key: 'tradeValue',  label: 'ارزش معاملات (میلیارد تومان)', sort: true },
    { key: 'participantCounts', label: 'تعداد کدهای معامله‌گر', sort: false },
    { key: 'changeLast',  label: 'درصد آخرین',        sort: true  },
    { key: 'changeClose', label: 'درصد پایانی',       sort: true  },
  ]

  if (chartOnly) {
    return (
      <section dir="rtl" aria-labelledby="home-live-flow-title" className="mx-auto max-w-5xl px-3 py-8 font-dana sm:px-4 sm:py-12">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="home-live-flow-title" className="text-2xl font-black text-white sm:text-3xl">جریان پول <span className="text-neon-cyan">زنده</span> صندوق‌ها</h2>
            <p className="mt-2 text-sm text-text-muted">خالص خرید حقیقی ETFها به تفکیک دسته</p>
          </div>
          <Link to="/live-flow" className="text-xs font-bold text-neon-cyan hover:text-white">دیدن جدول جریان پول ←</Link>
        </div>
        {categoryFlows.length > 0
          ? <CategoryFlowChart categories={categoryFlows} summary={totalCategoryFlow} formatNumber={(value) => fa(value, Math.abs(value) >= 100 ? 0 : 1)} />
          : <p role="status" className="rounded-2xl border border-white/10 p-6 text-sm text-text-muted">{phase === 'init' ? 'در حال دریافت دادهٔ بازار…' : 'دادهٔ جریان پول فعلاً در دسترس نیست.'}</p>}
      </section>
    )
  }

  return (
    <div className="min-h-screen font-dana" dir="rtl" style={{ background: '#07090F', color: '#CBD5E1' }}>
      <div className="mx-auto max-w-5xl px-3 pb-16 pt-20 sm:px-4 sm:pt-24">

        {/* Header */}
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
          <div className="inline-flex items-center gap-2 mb-3 px-4 py-1.5 rounded-full border"
            style={{ borderColor: 'rgba(0,212,255,0.3)', background: 'rgba(0,212,255,0.08)' }}>
            <span className="w-1.5 h-1.5 rounded-full bg-neon-cyan animate-pulse" />
            <span className="text-xs font-dana" style={{ fontWeight: 600, color: '#00D4FF' }}>داده‌های زنده TSE</span>
          </div>
          <div className="flex items-end justify-between flex-wrap gap-4">
            <div>
              <h1 className="text-3xl sm:text-4xl font-dana text-white" style={{ fontWeight: 900 }}>
                جریان پول <span style={{ color: '#00D4FF', textShadow: '0 0 30px rgba(0,212,255,0.5)' }}>زنده</span> صندوق‌ها
              </h1>
              <p className="text-text-muted text-sm mt-2 font-dana" style={{ fontWeight: 600 }}>
                خالص خرید حقیقی، تعداد کدهای خریدار و فروشنده، ارزش معاملات و تغییر قیمت ETFها به‌صورت لحظه‌ای
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs" style={{ color: '#475569' }}>
              <span className="tabular-nums">{now.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            </div>
          </div>
        </motion.div>

        {phase === 'done' && (
          <CategoryFlowChart
            categories={categoryFlows}
            summary={totalCategoryFlow}
            formatNumber={(value) => fa(value, Math.abs(value) >= 100 ? 0 : 1)}
          />
        )}

        {/* Loading */}
        {phase === 'init' && (
          <div className="flex flex-col items-center gap-6 py-24">
            <div className="relative w-20 h-20">
              <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                <circle cx="40" cy="40" r="34" fill="none" stroke="rgba(0,212,255,0.08)" strokeWidth="4" />
                <circle cx="40" cy="40" r="34" fill="none" stroke="#00D4FF" strokeWidth="4"
                  strokeLinecap="round" strokeDasharray="213.6"
                  strokeDashoffset={totalCount > 0 ? 213.6 * (1 - loadedCount / totalCount) : 213.6}
                  style={{ transition: 'stroke-dashoffset 0.4s ease' }} />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-xs font-dana tabular-nums"
                style={{ color: '#00D4FF', fontWeight: 800 }}>
                {fa(loadedCount, 0)}/{fa(totalCount, 0)}
              </span>
            </div>
            <div className="text-center">
              <p className="text-sm font-dana" style={{ color: '#00D4FF', fontWeight: 700 }}>در حال دریافت اطلاعات از مراجع...</p>
              <p className="text-xs font-dana text-text-muted/40 mt-1" style={{ fontWeight: 600 }}>اتصال به TSETMC</p>
            </div>
          </div>
        )}

        {phase === 'error' && (
          <div className="flex flex-col items-center gap-4 py-24">
            <p className="text-sm font-dana" style={{ color: '#EF4444', fontWeight: 600 }}>خطا در دریافت داده</p>
            <button onClick={init} className="text-xs px-4 py-2 rounded-lg font-dana cursor-pointer"
              style={{ background: '#0F1623', border: '1px solid #1E293B', color: '#94A3B8', fontWeight: 600 }}>
              تلاش دوباره
            </button>
          </div>
        )}

        {/* Aggregate flow summary */}
        {phase === 'done' && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
            className="relative mb-5 overflow-hidden rounded-2xl border border-neon-cyan/20 bg-[linear-gradient(115deg,rgba(0,212,255,.08),rgba(10,17,31,.9)_35%,rgba(10,17,31,.95)_65%,rgba(124,58,237,.08))] shadow-[0_18px_55px_rgba(0,0,0,.22)]">
            <div className="pointer-events-none absolute -right-16 -top-16 h-36 w-36 rounded-full bg-neon-green/10 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-20 -left-12 h-40 w-40 rounded-full bg-[#FF5B7F]/10 blur-3xl" />
            <div className="relative border-b border-white/[0.08] px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm text-white" style={{ fontWeight: 900 }}>جزئیات و تجمیع دسته‌ها</h2>
                  <p className="mt-1 text-[0.65rem] text-text-muted">دسته موردنظر را برای خلاصه و جدول پایین انتخاب کنید</p>
                </div>
                <span className="rounded-full border border-neon-cyan/25 bg-neon-cyan/10 px-3 py-1 text-[0.65rem] text-neon-cyan">
                  نمایش: <strong>
                    {typeOptions.find((item) => item.id === typeFilter)?.label || 'همه'}
                    {subtypeFilter !== 'all' ? ` / ${subtypeOptions.find((item) => item.id === subtypeFilter)?.label || ''}` : ''}
                  </strong>
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                {typeOptions.map((t) => (
                  <button key={t.id} onClick={() => { setTypeFilter(t.id); setSubtypeFilter('all') }}
                    className={`relative min-h-10 rounded-xl px-3 py-2 text-xs font-dana cursor-pointer transition-all duration-200 ${
                      typeFilter === t.id
                        ? 'border border-neon-cyan/60 bg-neon-cyan text-space shadow-[0_0_22px_rgba(0,212,255,.18)]'
                        : 'border border-white/[0.09] bg-white/[0.035] text-text-muted hover:border-neon-cyan/30 hover:bg-neon-cyan/[0.06] hover:text-white'
                    }`}
                    style={{ fontWeight: typeFilter === t.id ? 900 : 700 }}>
                    {typeFilter === t.id && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-space align-middle" />}
                    {t.label}
                  </button>
                ))}
              </div>
              {subtypeOptions.length > 0 && (
                <div className="mt-3 rounded-xl border border-white/[0.07] bg-black/10 p-3">
                  <p className="mb-2 text-[0.62rem] text-text-muted">
                    زیرشاخه‌های {TYPE_LABELS[typeFilter]}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {subtypeOptions.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSubtypeFilter(item.id)}
                        className={`rounded-lg border px-3 py-1.5 text-[0.68rem] transition-colors ${
                          subtypeFilter === item.id
                            ? 'border-neon-violet/60 bg-neon-violet/20 text-white'
                            : 'border-white/[0.08] bg-white/[0.025] text-text-muted hover:border-neon-violet/30 hover:text-white'
                        }`}
                        style={{ fontWeight: subtypeFilter === item.id ? 850 : 650 }}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="relative grid gap-2 p-3 sm:grid-cols-[1fr_1.25fr_1fr] sm:gap-0 sm:p-0">
              <div className="flex items-center justify-between rounded-xl border border-neon-green/10 bg-neon-green/[0.035] px-5 py-4 sm:rounded-none sm:border-0 sm:bg-transparent">
                <span className="flex items-center gap-2 text-xs text-text-muted"><ArrowUpRight size={16} className="text-neon-green" />مجموع ورود</span>
                <strong className="tabular-nums text-lg text-neon-green">+{fa(flowSummary.inflow)} <small className="text-[0.58rem] text-text-muted">میلیارد</small></strong>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-neon-cyan/20 bg-neon-cyan/[0.07] px-5 py-4 sm:flex-col sm:justify-center sm:rounded-none sm:border-y-0 sm:border-x sm:py-5">
                <span className="text-xs text-text-muted">برآیند خالص</span>
                <strong className="tabular-nums text-2xl sm:mt-1 sm:text-3xl" style={{ color: flowSummary.net > 0 ? '#00FF9D' : flowSummary.net < 0 ? '#FF5B7F' : '#94A3B8', fontWeight: 950 }}>
                  {flowSummary.net > 0 ? '+' : flowSummary.net < 0 ? '−' : ''}{fa(Math.abs(flowSummary.net))}
                  <small className="mr-1 text-[0.62rem] text-text-muted">میلیارد تومان</small>
                </strong>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-[#FF5B7F]/10 bg-[#FF5B7F]/[0.035] px-5 py-4 sm:rounded-none sm:border-0 sm:bg-transparent">
                <span className="flex items-center gap-2 text-xs text-text-muted"><ArrowDownRight size={16} className="text-[#FF5B7F]" />مجموع خروج</span>
                <strong className="tabular-nums text-lg text-[#FF5B7F]">−{fa(flowSummary.outflow)} <small className="text-[0.58rem] text-text-muted">میلیارد</small></strong>
              </div>
            </div>
          </motion.div>
        )}

        {/* Table */}
        {phase === 'done' && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            className="rounded-2xl border border-neon-cyan/10 overflow-hidden bg-surface/40 backdrop-blur-sm">
            <div className="space-y-2 p-2 md:hidden">
              {displayRows.map((f, i) => (
                <article key={f.insCode} className="rounded-xl border border-white/[0.07] bg-[#09111e]/85 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link to={fundPagePath(f)} state={{ fund: f }} className="inline-flex rounded-lg border border-neon-cyan/20 bg-neon-cyan/10 px-2.5 py-1 text-sm text-neon-cyan" style={{ fontWeight: 900 }}>{f.symbol || f.name?.slice(0, 10)}</Link>
                      <p className="mt-1 truncate text-[0.62rem] text-text-muted">{detailedFundGroup(f).label}</p>
                    </div>
                    <div className="text-left">{flowCell(f.netFlow)}</div>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-white/[0.025] p-2"><dt className="text-[0.58rem] text-text-muted">ارزش معاملات</dt><dd className="mt-1 text-xs text-white">{Number.isFinite(f.tradeValue) ? `${fa(f.tradeValue)} میلیارد` : '—'}</dd></div>
                    <div className="rounded-lg bg-white/[0.025] p-2"><dt className="text-[0.58rem] text-text-muted">آخرین / پایانی</dt><dd className="mt-1 flex gap-2">{pctCell(f.changeLast)} {pctCell(f.changeClose)}</dd></div>
                    <div className="col-span-2 rounded-lg bg-white/[0.025] p-2"><dt className="mb-1 text-[0.58rem] text-text-muted">کدهای معامله‌گر</dt><dd>{participantCell(f)}</dd></div>
                  </dl>
                </article>
              ))}
              {!displayRows.length && <p className="py-10 text-center text-sm text-text-muted">صندوقی یافت نشد.</p>}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm font-dana" style={{ minWidth: 820, direction: 'rtl' }}>
                <thead>
                  <tr style={{ background: 'rgba(0,212,255,0.04)', borderBottom: '1px solid rgba(0,212,255,0.1)' }}>
                    {COLS.map((c) => (
                      <th key={c.key}
                        onClick={() => c.sort && toggleSort(c.key)}
                        className={`px-4 py-3 text-right text-xs whitespace-nowrap ${c.sort ? 'cursor-pointer hover:text-neon-cyan' : ''}`}
                        style={{ fontWeight: 700, color: sortKey === c.key ? '#00D4FF' : '#8A94A6' }}>
                        {c.label}
                        {sortKey === c.key && <span className="mr-1 opacity-60">{sortDir === 'desc' ? '▼' : '▲'}</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <AnimatePresence>
                    {displayRows.map((f, i) => (
                      <motion.tr key={f.insCode}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: i * 0.01 }}
                        className="hover:bg-white/3 transition-colors"
                        style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.015)' }}>
                        {/* نماد */}
                        <td className="px-4 py-3">
                          <div className="flex flex-col gap-0.5">
                            <Link to={fundPagePath(f)} state={{ fund: f }} className="px-2 py-0.5 rounded text-xs font-dana text-neon-cyan inline-block w-fit hover:text-white"
                              style={{ fontWeight: 700, background: 'rgba(0,212,255,0.1)', border: '1px solid rgba(0,212,255,0.2)' }}>
                              {f.symbol || f.name?.slice(0, 10)}
                            </Link>
                            <span className="text-[0.6rem] text-text-muted/40 font-dana" style={{ fontWeight: 600 }}>
                              {detailedFundGroup(f).label}
                            </span>
                          </div>
                        </td>
                        {/* ورود پول */}
                        <td className="px-4 py-3">{flowCell(f.netFlow)}</td>
                        {/* ارزش معاملات */}
                        <td className="px-4 py-3">
                          {Number.isFinite(f.tradeValue)
                            ? <span className="tabular-nums font-dana text-sm text-text-primary" style={{ fontWeight: 600 }}>{fa(f.tradeValue)} میلیارد تومان</span>
                            : emptyCell()}
                        </td>
                        {/* تعداد کدهای خریدار و فروشنده حقیقی/حقوقی */}
                        <td className="px-4 py-3">{participantCell(f)}</td>
                        {/* درصد آخرین */}
                        <td className="px-4 py-3">{pctCell(f.changeLast)}</td>
                        {/* درصد پایانی */}
                        <td className="px-4 py-3">{pctCell(f.changeClose)}</td>
                      </motion.tr>
                    ))}
                  </AnimatePresence>
                  {displayRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-text-muted text-sm font-dana" style={{ fontWeight: 600 }}>
                        صندوقی یافت نشد.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </motion.div>
        )}

        {ts && phase === 'done' && (
          <p className="text-center text-xs mt-4 font-dana" style={{ color: '#1E293B', fontWeight: 600 }}>
            آخرین آپدیت {ts.toLocaleTimeString('fa-IR')} · منبع: TSETMC
          </p>
        )}
      </div>
    </div>
  )
}
