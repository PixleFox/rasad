import { motion } from 'framer-motion'
import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, LoaderCircle, Network } from 'lucide-react'
import RangePicker from '../components/RangePicker'
import FipiranLoader from '../components/FipiranLoader'
import {
  CATEGORIES,
  fetchRangeReturns,
  fetchFundCompare,
  aggregateByCategory,
  computeManagers,
  computeMarketing,
  estimateFundFlowRial,
  faNum,
  fmtPercent,
  fundIdentityKey,
  toJalali,
  todayISO,
  monthsBeforeISO,
  shiftISO,
  daysBetween,
} from '../lib/fipiran'
import { exportMarketReport } from '../lib/marketPdf'
import { buildFlowCorrelationMatrix, buildRotationTargets } from '../lib/flowCorrelation'
import { useLiveFundRefresh } from '../hooks/useLiveFundRefresh'
import { fetchTsetmcLiveBatch } from '../lib/tsetmcBatch'
import { isFundMarketOpen } from '../lib/marketHours'

const fmtFlow = (v) => {
  if (!Number.isFinite(v)) return '—'
  const sign = v >= 0 ? '+' : '−'
  return sign + faNum(Math.abs(Math.round(v)))
}

const signedNumber = (value, suffix = '') => {
  if (!Number.isFinite(value)) return '-'
  const sign = value > 0 ? '+' : value < 0 ? '-' : ''
  return `${sign}${faNum(Math.abs(value))}${suffix}`
}

const validReturn = (value) => Number.isFinite(value) && Math.abs(value) < 10000
const flowBT = (fund) => {
  const flow = estimateFundFlowRial(fund)
  return Number.isFinite(flow) ? flow / 1e10 : null
}

const isWithin = (iso, startISO, endISO) => Boolean(iso && iso >= startISO && iso <= endISO)

const FLOW_COLORS = {
  fixedIncome: '#00D4FF', leveraged: '#FFD400', equity: '#8B5CF6', sector: '#FF4FA3',
  mixed: '#FF7A00', commodity: '#00E5A8', index: '#FF4D4D', other: '#E2E8F0',
}
const FLOW_DASHES = { leveraged: '9 5', sector: '3 4', commodity: '12 4 2 4', other: '2 6' }

const chunkRows = (rows, size = 10) => {
  const chunks = []
  for (let index = 0; index < rows.length; index += size) chunks.push(rows.slice(index, index + size))
  return chunks.length ? chunks : [[]]
}

function buildMarketReportData({ funds, priorFunds, agg, startISO, endISO, startDate, endDate }) {
  if (!funds?.length || !agg) return null

  const priorManagers = computeManagers(priorFunds || [], startISO)
  const priorRank = new Map(priorManagers.map((manager, index) => [manager.id, index + 1]))
  const currentManagersByAum = computeManagers(funds, endISO)
  const currentRank = new Map(currentManagersByAum.map((manager, index) => [manager.id, index + 1]))
  const managersByFlow = [...currentManagersByAum]
    .filter((manager) => Number.isFinite(manager.flowBT))
    .sort((a, b) => b.flowBT - a.flowBT)
    .slice(0, 10)
    .map((manager) => ({
      ...manager,
      currentRank: currentRank.get(manager.id) ?? null,
      priorRank: priorRank.get(manager.id) ?? null,
      rankChange: currentRank.has(manager.id) && priorRank.has(manager.id)
        ? priorRank.get(manager.id) - currentRank.get(manager.id)
        : null,
    }))

  const topReturns = CATEGORIES.map((cat) => ({
    ...cat,
    rows: funds
      .filter((fund) => fund.type === cat.id && !fund.isCharity && validReturn(fund.rangeReturn))
      .sort((a, b) => b.rangeReturn - a.rangeReturn)
      .slice(0, 10),
  })).filter((cat) => cat.rows.length)

  const topFlowByCategory = CATEGORIES.map((cat) => ({
    ...cat,
    rows: computeMarketing(funds, cat.id)
      .filter((fund) => Number.isFinite(fund.flowBT) && fund.flowBT > 0)
      .sort((a, b) => b.flowBT - a.flowBT)
      .slice(0, 10),
  })).filter((cat) => cat.rows.length)

  const newFunds = funds
    .filter((fund) =>
      isWithin(fund.firstSeen, startISO, endISO) ||
      (!fund.firstSeen && isWithin(fund.initiationDate, startISO, endISO))
    )
    .sort((a, b) => String(b.firstSeen || b.initiationDate || '').localeCompare(String(a.firstSeen || a.initiationDate || '')))

  const totalAumBT = funds.reduce((sum, fund) => sum + (fund.sizeRial || 0), 0) / 1e10
  const positiveFlowBT = funds.reduce((sum, fund) => {
    const value = flowBT(fund)
    return value > 0 ? sum + value : sum
  }, 0)
  const negativeFlowBT = funds.reduce((sum, fund) => {
    const value = flowBT(fund)
    return value < 0 ? sum + value : sum
  }, 0)

  return {
    title: 'گزارش ماهانه بازار صندوق های سرمایه گذاری',
    startLabel: toJalali(startDate || startISO),
    endLabel: toJalali(endDate || endISO),
    generatedLabel: toJalali(todayISO()),
    agg,
    totalAumBT,
    positiveFlowBT,
    negativeFlowBT,
    topReturns,
    newFunds,
    topFlowByCategory,
    managersByFlow,
  }
}

export default function Aggregate() {
  const [startISO, setStartISO] = useState(() => monthsBeforeISO(todayISO(), 1))
  const [endISO, setEndISO] = useState(() => todayISO())

  const [rangeAgg, setRangeAgg] = useState(null)
  const [funds, setFunds] = useState([])
  const [priorFunds, setPriorFunds] = useState([])
  const [startDate, setStartDate] = useState(null)
  const [endDate, setEndDate] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [flowHistory, setFlowHistory] = useState(null)
  const [flowHistoryLoading, setFlowHistoryLoading] = useState(true)
  const liveVersion = useLiveFundRefresh(endISO === todayISO())
  const hasLoadedRef = useRef(false)
  const pdfReportRef = useRef(null)
  const oneYearAgo = new Date()
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1)
  const slowLoad = new Date(`${startISO}T00:00:00`) < oneYearAgo

  useEffect(() => {
    let cancelled = false
    if (!hasLoadedRef.current) setLoading(true)
    setError(null)
    const priorDays = Math.max(1, daysBetween(startISO, endISO))
    const priorStart = shiftISO(startISO, -priorDays)
    Promise.all([
      fetchRangeReturns(startISO, endISO),
      fetchRangeReturns(priorStart, startISO),
    ])
      .then(([res, priorRes]) => {
        if (cancelled) return
        setRangeAgg(aggregateByCategory(res.funds))
        setFunds(res.funds)
        setPriorFunds(priorRes.funds)
        setStartDate(res.startDate)
        setEndDate(res.endDate)
        hasLoadedRef.current = true
      })
      .catch((e) => {
        if (cancelled) return
        if (!hasLoadedRef.current) {
          setError(e.message || 'خطا در دریافت داده')
          setRangeAgg(null)
          setFunds([])
          setPriorFunds([])
        }
      })
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [startISO, endISO, liveVersion])

  useEffect(() => {
    let cancelled = false
    setFlowHistoryLoading(true)
    fetch(`/api/funds/category-flow-history?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}`, { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('flow history unavailable')
        return response.json()
      })
      .then((payload) => !cancelled && setFlowHistory(payload))
      .catch(() => !cancelled && setFlowHistory(null))
      .finally(() => !cancelled && setFlowHistoryLoading(false))
    return () => { cancelled = true }
  }, [startISO, endISO])

  // Category cash flow must be the sum of daily subscription/redemption facts.
  // A single endpoint delta valued at the end NAV is only an approximation and
  // diverges from the daily total whenever NAV changes during the range.
  const agg = useMemo(() => {
    if (!rangeAgg) return null
    const totals = new Map((flowHistory?.categories || []).map((item) => [item.label, item.total]))
    if (!totals.size) return rangeAgg
    const rows = rangeAgg.rows.map((row) => ({
      ...row,
      netFlow: Number.isFinite(totals.get(row.label)) ? totals.get(row.label) : null,
    }))
    return {
      ...rangeAgg,
      rows,
      total: {
        ...rangeAgg.total,
        netFlow: rows.reduce((sum, row) => sum + (Number.isFinite(row.netFlow) ? row.netFlow : 0), 0),
      },
    }
  }, [rangeAgg, flowHistory])

  // Summary derived values
  const summary = useMemo(() => {
    if (!agg) return null
    const cats = agg.rows.filter((r) => r.avgReturn != null)
    const best = cats.reduce((a, b) => (b.avgReturn > (a?.avgReturn ?? -Infinity) ? b : a), null)
    const maxAbsFlow = Math.max(1, ...agg.rows.map((r) => Math.abs(r.netFlow)))
    return { best, maxAbsFlow }
  }, [agg])

  const reportData = useMemo(() => buildMarketReportData({
    funds,
    priorFunds,
    agg,
    startISO,
    endISO,
    startDate,
    endDate,
  }), [funds, priorFunds, agg, startISO, endISO, startDate, endDate])

  const exportPdf = async () => {
    if (!pdfReportRef.current || pdfBusy || !reportData) return
    setPdfBusy(true)
    try {
      await exportMarketReport(pdfReportRef.current, endDate || endISO)
    } finally {
      setPdfBusy(false)
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden">
      <FipiranLoader loading={loading} slow={slowLoad} />
      {/* Background */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-0 left-1/3 w-[600px] h-[400px] bg-neon-violet/10 blur-[140px] rounded-full" />
        <div className="absolute bottom-1/4 right-0 w-[400px] h-[300px] bg-neon-cyan/8 blur-[120px] rounded-full" />
      </div>
      {/* Grid lines */}
      <div
        className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage:
            'linear-gradient(rgba(0,212,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(0,212,255,1) 1px, transparent 1px)',
          backgroundSize: '60px 60px',
        }}
      />

      {/* Floating telescope */}
      <motion.img
        src="/assets/telescope.png"
        alt=""
        aria-hidden="true"
        className="absolute top-28 left-6 lg:left-20 w-24 lg:w-36 object-contain opacity-30 pointer-events-none select-none hidden sm:block"
        style={{ filter: 'drop-shadow(0 0 25px rgba(0,212,255,0.35))' }}
        animate={{ y: [0, -16, 0], rotate: [0, 4, 0] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
      />

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-28 pb-24">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10"
        >
          <div>
            <div className="inline-flex items-center gap-2 mb-3 px-4 py-1.5 rounded-full border border-neon-violet/30 bg-neon-violet/5">
              <span className="w-1.5 h-1.5 rounded-full bg-neon-violet animate-pulse" />
              <span className="text-neon-violet text-sm font-dana" style={{ fontWeight: 600 }}>
                نمای کلان بازار
              </span>
            </div>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-dana text-white" style={{ fontWeight: 900 }}>
              اطلاعات{' '}
              <span className="text-neon-cyan" style={{ textShadow: '0 0 30px rgba(0,212,255,0.5)' }}>
                تجمیعی
              </span>{' '}
              صندوق‌ها
            </h1>
            <p className="text-text-muted text-sm sm:text-base font-dana mt-3 max-w-xl leading-relaxed" style={{ fontWeight: 600 }}>
              {loading ? (
                <span className="inline-flex items-center gap-2 text-neon-cyan">
                  <span className="w-3 h-3 rounded-full border-2 border-neon-cyan/30 border-t-neon-cyan animate-spin" />
                  در حال محاسبه‌ی داده‌ی تجمیعی از فیپیران…
                </span>
              ) : (
                <>
                  میانگین بازدهی و خالص جریان نقدی هر دسته از صندوق‌ها
                  {startDate && endDate && (
                    <span className="text-text-muted/70">
                      {' '}— از {toJalali(startDate)} تا {toJalali(endDate)}
                    </span>
                  )}
                </>
              )}
            </p>
          </div>

          <div className="flex flex-col items-start gap-3">
            <RangePicker startISO={startISO} endISO={endISO} onStart={setStartISO} onEnd={setEndISO} />
            <button
              type="button"
              onClick={exportPdf}
              disabled={loading || Boolean(error) || !reportData || pdfBusy}
              className="inline-flex items-center gap-2 rounded-xl border border-neon-green/35 bg-neon-green/10 px-5 py-3 text-sm font-dana text-neon-green transition-colors hover:border-neon-green/60 hover:bg-neon-green/15 disabled:cursor-not-allowed disabled:opacity-50"
              style={{ fontWeight: 800 }}
            >
              {pdfBusy ? <LoaderCircle size={18} className="animate-spin" /> : <Download size={18} />}
              {pdfBusy ? 'در حال ساخت PDF' : 'دریافت فایل گزارش بازار'}
            </button>
          </div>
        </motion.div>

        {/* Summary cards */}
        {!loading && !error && agg && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-10"
          >
            <SummaryCard
              label="خالص ورود/خروج پول"
              value={`${fmtFlow(agg.total.netFlow)}`}
              unit="میلیارد تومان"
              color={agg.total.netFlow >= 0 ? '#00FF9D' : '#FF3B6B'}
            />
            <SummaryCard
              label="پربازده‌ترین دسته"
              value={summary?.best?.label || '—'}
              unit={summary?.best ? fmtPercent(summary.best.avgReturn) : ''}
              color="#00D4FF"
            />
            <SummaryCard
              label="تعداد کل صندوق‌ها"
              value={faNum(agg.total.count)}
              unit="صندوق"
              color="#7C3AED"
            />
          </motion.div>
        )}

        <CategoryFlowCharts data={flowHistory} loading={flowHistoryLoading} />

        {/* Aggregate table */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.15 }}
          className="rounded-2xl border border-neon-cyan/10 overflow-hidden bg-surface/40 backdrop-blur-sm"
        >
          {/* Header row */}
          <div
            className="grid grid-cols-12 px-4 sm:px-6 py-3.5 text-xs font-dana text-text-muted border-b border-neon-cyan/10"
            style={{
              fontWeight: 600,
              background: 'linear-gradient(135deg, rgba(0,212,255,0.05), rgba(124,58,237,0.05))',
            }}
          >
            <span className="col-span-4 sm:col-span-3">نوع صندوق</span>
            <span className="col-span-4 sm:col-span-4 text-center">میانگین بازدهی در بازه</span>
            <span className="col-span-4 sm:col-span-5 text-center flex items-center justify-center gap-3 flex-wrap">
              <span>ورود و خروج پول (میلیارد تومان)</span>
              <span className="hidden md:inline-flex items-center gap-3 text-[0.7rem]" dir="ltr">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#FF3B6B' }} />
                  <span className="text-neon-pink">خروج</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#00FF9D' }} />
                  <span className="text-neon-green">ورود</span>
                </span>
              </span>
            </span>
          </div>

          {loading ? (
            <AggSkeleton />
          ) : error ? (
            <div className="px-6 py-16 text-center">
              <p className="text-neon-pink text-sm font-dana mb-2" style={{ fontWeight: 600 }}>
                {error}
              </p>
              <button
                onClick={() => setStartISO((d) => d)}
                className="text-neon-cyan text-sm font-dana cursor-pointer hover:text-white transition-colors"
                style={{ fontWeight: 600 }}
              >
                تلاش دوباره
              </button>
            </div>
          ) : (
            <>
              {agg.rows.map((row, i) => (
                <motion.div
                  key={row.label}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.05 }}
                  className="grid grid-cols-12 items-center px-4 sm:px-6 py-4 border-b border-neon-cyan/5 hover:bg-neon-cyan/5 transition-colors duration-200"
                >
                  {/* Category */}
                  <div className="col-span-4 sm:col-span-3 flex flex-col gap-0.5">
                    <span className="text-text-primary text-sm font-dana" style={{ fontWeight: 900 }}>
                      {row.label}
                    </span>
                    <span className="text-text-muted/70 text-xs font-dana" style={{ fontWeight: 600 }}>
                      {faNum(row.count)} صندوق
                    </span>
                  </div>

                  {/* Avg return */}
                  <div className="col-span-4 sm:col-span-4 flex items-center justify-center gap-1">
                    {row.avgReturn == null ? (
                      <span className="text-text-muted/40 text-sm">—</span>
                    ) : (
                      <span
                        className="text-sm sm:text-base font-dana tabular-nums"
                        style={{
                          fontWeight: 900,
                          color: row.avgReturn >= 0 ? '#00FF9D' : '#FF3B6B',
                          textShadow:
                            row.avgReturn >= 0
                              ? '0 0 10px rgba(0,255,157,0.35)'
                              : '0 0 10px rgba(255,59,107,0.35)',
                        }}
                      >
                        {fmtPercent(row.avgReturn)}
                      </span>
                    )}
                  </div>

                  {/* Net flow: diverging bar from a center axis */}
                  <div className="col-span-4 sm:col-span-5 flex items-center justify-center gap-3">
                    <span
                      className="text-sm font-dana tabular-nums whitespace-nowrap min-w-[5rem] text-center"
                      style={{
                        fontWeight: 900,
                        color: row.netFlow >= 0 ? '#00FF9D' : '#FF3B6B',
                      }}
                    >
                      {fmtFlow(row.netFlow)}
                    </span>
                    <DivergingBar value={row.netFlow} max={summary?.maxAbsFlow || 1} />
                  </div>
                </motion.div>
              ))}

              {/* Total row */}
              <div
                className="grid grid-cols-12 items-center px-4 sm:px-6 py-4 border-t border-neon-cyan/20"
                style={{ background: 'linear-gradient(135deg, rgba(0,212,255,0.08), rgba(124,58,237,0.08))' }}
              >
                <div className="col-span-4 sm:col-span-3">
                  <span className="text-white text-sm font-dana" style={{ fontWeight: 900 }}>
                    مجموع
                  </span>
                </div>
                <div className="col-span-4 sm:col-span-4 flex items-center justify-center">
                  <span className="text-text-muted/40 text-sm">—</span>
                </div>
                <div className="col-span-4 sm:col-span-5 flex items-center justify-center">
                  <span
                    className="text-base font-dana tabular-nums"
                    style={{ fontWeight: 900, color: agg.total.netFlow >= 0 ? '#00FF9D' : '#FF3B6B' }}
                  >
                    {fmtFlow(agg.total.netFlow)}
                  </span>
                </div>
              </div>
            </>
          )}
        </motion.div>

        {/* Note */}
        <p className="text-center text-text-muted text-xs font-dana mt-5 leading-relaxed" style={{ fontWeight: 600 }}>
          منابع: فیپیران و محاسبه رصد · میانگین بازدهی به‌صورت وزنی (بر اساس دارایی تحت مدیریت) و جریان نقدی از تغییر تعداد واحدها × NAV محاسبه شده است.
          <br />
          مقدار مثبت = ورود پول، مقدار منفی = خروج پول.
        </p>

        {/* Live market data section */}
        <LiveFlowTable />
        {reportData && (
          <div ref={pdfReportRef}>
            <MarketPdfReport data={reportData} />
          </div>
        )}
      </div>
    </main>
  )
}

function CategoryFlowCharts({ data, loading }) {
  const [selectedKeys, setSelectedKeys] = useState(['fixedIncome'])
  const [hoveredIndex, setHoveredIndex] = useState(null)
  const categories = data?.categories || []
  const selectedCategories = categories.filter((category) => selectedKeys.includes(category.key))
  const points = data?.points || []
  const toggleCategory = (key) => {
    setSelectedKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])
    setHoveredIndex(null)
  }

  const width = 760
  const height = 300
  const padding = { top: 24, right: 24, bottom: 48, left: 58 }
  const plotWidth = width - padding.left - padding.right
  const plotHeight = height - padding.top - padding.bottom
  const selectedValues = points.flatMap((point) => selectedKeys
    .map((key) => point.values?.[key])
    .filter((value) => value != null && Number.isFinite(Number(value)))
    .map(Number))
  const maxAbs = Math.max(1, ...selectedValues.map((value) => Math.abs(value)))
  const x = (index) => padding.left + (points.length <= 1 ? plotWidth / 2 : (index / (points.length - 1)) * plotWidth)
  const y = (value) => padding.top + ((maxAbs - value) / (maxAbs * 2)) * plotHeight
  const activePoint = points[hoveredIndex ?? Math.max(0, points.length - 1)]
  const tickIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])].filter((index) => index >= 0)
  const gridValues = [maxAbs, maxAbs / 2, 0, -maxAbs / 2, -maxAbs]

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.12 }}
      className="mb-10 grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,.85fr)]"
      aria-labelledby="category-flow-chart-title"
    >
      <div className="rounded-2xl border border-neon-cyan/10 bg-surface/40 p-4 backdrop-blur-sm sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 id="category-flow-chart-title" className="text-lg text-white font-dana" style={{ fontWeight: 900 }}>
              روند روزانه ورود و خروج پول
            </h2>
            <p className="mt-1 text-xs text-text-muted font-dana">
              میلیارد تومان · تغییر تعداد واحدها × NAV همان روز
              {data?.endDate && <span className="mr-2 text-text-muted/70">· آخرین داده ذخیره‌شده: {toJalali(data.endDate)}</span>}
            </p>
            <Link to="/aggregate/correlations" className="mt-3 inline-flex items-center gap-2 rounded-lg border border-neon-violet/30 bg-neon-violet/10 px-3 py-2 text-xs text-neon-violet transition hover:border-neon-violet/60 hover:bg-neon-violet/15" style={{ fontWeight: 850 }}>
              <Network size={15} />
              تحلیل همبستگی‌ها
            </Link>
          </div>
          {activePoint && (
            <div className="min-w-[170px] rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-left" dir="rtl">
              <div className="text-[0.65rem] text-text-muted">{toJalali(activePoint.date)}</div>
              {selectedCategories.map((category) => {
                const value = activePoint.values?.[category.key]
                return value == null ? null : (
                  <div key={category.key} className="mt-1 flex items-center justify-between gap-4 text-xs tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-text-muted"><i className="h-2 w-2 rounded-full" style={{ background: FLOW_COLORS[category.key] }} />{category.label}</span>
                    <b style={{ color: Number(value) >= 0 ? '#00FF9D' : '#FF3B6B' }}>{fmtFlow(Number(value))}</b>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2 pb-2">
          {categories.map((category) => (
            <button
              key={category.key}
              type="button"
              aria-pressed={selectedKeys.includes(category.key)}
              onClick={() => toggleCategory(category.key)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-dana transition ${selectedKeys.includes(category.key) ? 'border-neon-cyan/50 bg-neon-cyan/10 text-white' : 'border-white/8 text-text-muted opacity-60 hover:border-white/20 hover:opacity-100'}`}
              style={{ fontWeight: 800 }}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: FLOW_COLORS[category.key] }} />
              {category.label}
            </button>
          ))}
        </div>

        <div className="mt-2 min-h-[300px]">
          {loading ? (
            <div className="grid h-[300px] place-items-center text-sm text-neon-cyan">در حال آماده‌سازی نمودار…</div>
          ) : selectedCategories.length === 0 ? (
            <div className="grid h-[300px] place-items-center text-sm text-text-muted">برای مقایسه حداقل یک دسته را فعال کنید.</div>
          ) : points.length < 2 || selectedValues.length < 2 ? (
            <div className="grid h-[300px] place-items-center text-sm text-text-muted">داده کافی برای این بازه یافت نشد.</div>
          ) : (
            <svg viewBox={`0 0 ${width} ${height}`} className="h-[300px] w-full overflow-visible" role="img" aria-label={`مقایسه روند جریان پول ${selectedCategories.map((category) => category.label).join(' و ')}`}>
              {gridValues.map((value) => (
                <g key={value}>
                  <line x1={padding.left} x2={width - padding.right} y1={y(value)} y2={y(value)} stroke={value === 0 ? 'rgba(255,255,255,.3)' : 'rgba(255,255,255,.07)'} strokeWidth={value === 0 ? 1.5 : 1} />
                  <text x={padding.left - 8} y={y(value) + 4} textAnchor="end" fill="rgba(148,163,184,.8)" fontSize="11">{faNum(Math.round(value))}</text>
                </g>
              ))}
              {selectedCategories.map((category) => {
                const seriesPoints = points
                  .map((point, index) => ({ index, date: point.date, value: point.values?.[category.key] }))
                  .filter((point) => point.value != null && Number.isFinite(Number(point.value)))
                const seriesPath = seriesPoints.map((point, index) => `${index ? 'L' : 'M'} ${x(point.index).toFixed(1)} ${y(Number(point.value)).toFixed(1)}`).join(' ')
                return (
                  <g key={category.key}>
                    <path d={seriesPath} fill="none" stroke={FLOW_COLORS[category.key]} strokeWidth="3" strokeDasharray={FLOW_DASHES[category.key]} strokeLinejoin="round" strokeLinecap="round" />
                    {seriesPoints.map((point) => (
                      <circle
                        key={point.date}
                        cx={x(point.index)} cy={y(Number(point.value))} r={hoveredIndex === point.index ? 5 : 3}
                        fill={FLOW_COLORS[category.key]} stroke="#07101d" strokeWidth="1.5" className="cursor-pointer"
                        onMouseEnter={() => setHoveredIndex(point.index)} onMouseLeave={() => setHoveredIndex(null)}
                        onFocus={() => setHoveredIndex(point.index)} onBlur={() => setHoveredIndex(null)} tabIndex="0"
                      >
                        <title>{`${category.label} · ${toJalali(point.date)}: ${fmtFlow(Number(point.value))} میلیارد تومان`}</title>
                      </circle>
                    ))}
                  </g>
                )
              })}
              {tickIndexes.map((index) => (
                <text key={points[index].date} x={x(index)} y={height - 14} textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'} fill="rgba(148,163,184,.85)" fontSize="11">
                  {toJalali(points[index].date).replace(/\s+۱۴\d{2}$/, '')}
                </text>
              ))}
            </svg>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-neon-violet/15 bg-surface/40 p-4 backdrop-blur-sm sm:p-6">
        <h2 className="text-lg text-white font-dana" style={{ fontWeight: 900 }}>خالص جریان دسته‌ها</h2>
        <p className="mt-1 text-xs text-text-muted font-dana">مجموع همین بازه · میلیارد تومان</p>
        <CategoryFlowTotals categories={categories} loading={loading} />
      </div>
    </motion.section>
  )
}

function CategoryFlowTotals({ categories, loading }) {
  if (loading) return <div className="grid h-72 place-items-center text-sm text-neon-violet">در حال محاسبه…</div>
  if (!categories.length) return <div className="grid h-72 place-items-center text-sm text-text-muted">داده‌ای یافت نشد.</div>
  const maxAbs = Math.max(1, ...categories.map((category) => Math.abs(category.total || 0)))
  return (
    <div className="mt-5 space-y-4">
      {categories.map((category) => {
        const value = category.total == null ? null : Number(category.total)
        const valid = value != null && Number.isFinite(value)
        const size = valid ? Math.max(1, Math.abs(value) / maxAbs * 50) : 0
        return (
          <div key={category.key}>
            <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
              <span className="text-text-primary" style={{ fontWeight: 800 }}>{category.label}</span>
              <span className="tabular-nums" style={{ color: !valid ? '#64748B' : value >= 0 ? '#00FF9D' : '#FF3B6B', fontWeight: 900 }}>
                {valid ? fmtFlow(value) : '—'}
              </span>
            </div>
            <div className="relative h-2 rounded-full bg-white/5">
              <span className="absolute inset-y-[-2px] left-1/2 w-px bg-white/25" />
              {valid && <span className="absolute top-0 h-2 rounded-full" style={{ width: `${size}%`, left: value >= 0 ? '50%' : `${50 - size}%`, background: value >= 0 ? '#00FF9D' : '#FF3B6B' }} />}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function correlationTone(value) {
  if (!Number.isFinite(value)) return { background: 'rgba(255,255,255,.025)', color: '#64748B' }
  const alpha = 0.08 + Math.abs(value) * 0.34
  return value < 0
    ? { background: `rgba(255,122,0,${alpha})`, color: '#FFD29B' }
    : { background: `rgba(0,212,255,${alpha})`, color: '#BCEFFF' }
}

export function FlowCorrelationPanel({ data, loading }) {
  const [sourceKey, setSourceKey] = useState('fixedIncome')
  const points = data?.points || []
  const categories = (data?.categories || []).filter((category) => category.observations >= 5)
  const matrix = useMemo(() => buildFlowCorrelationMatrix(points, categories), [points, categories])
  const rotations = useMemo(() => buildRotationTargets(points, sourceKey, categories), [points, sourceKey, categories])
  const source = categories.find((category) => category.key === sourceKey) || categories[0]
  const exitDays = rotations[0]?.exitDays || 0
  const gridTemplateColumns = `minmax(58px,1.3fr) repeat(${categories.length}, minmax(34px,1fr))`

  if (loading) return <div className="mb-10 grid h-56 place-items-center rounded-2xl border border-white/10 bg-surface/40 text-sm text-neon-cyan">در حال محاسبه همبستگی‌ها…</div>
  if (points.length < 5 || categories.length < 2) return null

  return (
    <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="mb-10 rounded-2xl border border-neon-violet/15 bg-surface/40 p-4 backdrop-blur-sm sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-lg text-white" style={{ fontWeight: 900 }}>همبستگی جریان پول بین دسته‌ها</h2>
          <p className="mt-1 text-xs leading-5 text-text-muted">ضریب پیرسون جریان روزانه · منفی یعنی حرکت خلاف‌جهت، مثبت یعنی حرکت هم‌جهت · {faNum(points.length)} روز معاملاتی</p>
        </div>
        <div className="flex gap-3 text-[0.68rem] text-text-muted">
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[#00D4FF]" />هم‌جهت</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[#FF7A00]" />خلاف‌جهت</span>
        </div>
      </div>

      <div className="mt-5 overflow-hidden pb-2">
        <div className="grid gap-0.5 sm:min-w-[690px] sm:gap-1" style={{ gridTemplateColumns }}>
          <span />
          {categories.map((category) => <span key={category.key} className="overflow-hidden px-0.5 py-2 text-center text-[0.48rem] text-text-muted sm:px-1 sm:text-[0.65rem]" style={{ fontWeight: 750 }}>{category.label}</span>)}
          {matrix.flatMap((row) => [
            <span key={`${row.key}-label`} className="flex items-center px-1 text-[0.52rem] text-text-primary sm:px-2 sm:text-[0.7rem]" style={{ fontWeight: 800 }}>{row.label}</span>,
            ...row.cells.map((cell) => (
              <span key={`${row.key}-${cell.key}`} title={`${row.label} با ${categories.find((category) => category.key === cell.key)?.label}: ${cell.value == null ? 'داده ناکافی' : cell.value.toFixed(2)} (${cell.observations} روز)`}
                className="grid h-9 place-items-center rounded text-[0.52rem] tabular-nums sm:h-11 sm:rounded-md sm:text-xs" style={{ ...correlationTone(cell.value), fontWeight: 900 }}>
                {cell.value == null ? '—' : faNum(cell.value.toFixed(2))}
              </span>
            )),
          ])}
        </div>
      </div>

      <div className="mt-6 border-t border-white/8 pt-5">
        <h3 className="text-sm text-white" style={{ fontWeight: 900 }}>وقتی از یک دسته پول خارج می‌شود، هم‌زمان کجا ورود می‌شود؟</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {categories.map((category) => (
            <button key={category.key} type="button" onClick={() => setSourceKey(category.key)}
              className={`rounded-lg border px-3 py-2 text-xs transition ${source?.key === category.key ? 'border-neon-cyan/50 bg-neon-cyan/10 text-white' : 'border-white/10 text-text-muted hover:border-white/25'}`}
              style={{ fontWeight: 800 }}>{category.label}</button>
          ))}
        </div>
        <p className="mt-3 text-xs text-text-muted">در بازه انتخابی، {source?.label} در {faNum(exitDays)} روز خروج پول داشته است.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {rotations.slice(0, 6).map((target) => (
            <div key={target.key} className="rounded-xl border border-white/8 bg-black/15 p-3">
              <div className="flex items-center justify-between gap-3">
                <b className="text-xs text-white">{target.label}</b>
                <span className="text-xs text-neon-cyan tabular-nums" style={{ fontWeight: 900 }}>{target.hitRate == null ? '—' : `${faNum(Math.round(target.hitRate))}٪ روزها`}</span>
              </div>
              <p className="mt-2 text-[0.68rem] leading-5 text-text-muted">جمع ورود هم‌زمان: <b className="text-text-primary">{fmtFlow(target.totalInflow)} میلیارد</b></p>
              <p className="text-[0.68rem] leading-5 text-text-muted">میانگین ورود در روزهای مثبت: <b className="text-text-primary">{target.averageInflow == null ? '—' : `${fmtFlow(target.averageInflow)} میلیارد`}</b></p>
              <p className="text-[0.65rem] text-text-muted/70">همبستگی کل بازه: {target.correlation == null ? '—' : faNum(target.correlation.toFixed(2))}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-[0.68rem] leading-5 text-text-muted/70">این تحلیل هم‌زمانی جریان‌ها را نشان می‌دهد؛ به‌تنهایی اثبات نمی‌کند همان پول مستقیماً از یک دسته به دسته دیگر منتقل شده است.</p>
      </div>
    </motion.section>
  )
}

function MarketPdfMetric({ label, value, accent = '#00D4FF' }) {
  return (
    <div className="rounded-lg border border-cyan-300/20 bg-white/[0.045] p-4 shadow-[0_0_32px_rgba(0,212,255,0.14)]">
      <div className="text-xs font-bold text-cyan-100/80">{label}</div>
      <div className="mt-2 text-2xl font-black tabular-nums" style={{ color: accent }}>{value}</div>
    </div>
  )
}

function MarketPdfValue({ children, tone = 'neutral' }) {
  const palette = {
    positive: { color: '#00FF9D', glow: 'rgba(0,255,157,0.55)' },
    negative: { color: '#FF3B6B', glow: 'rgba(255,59,107,0.48)' },
    strong: { color: '#00D4FF', glow: 'rgba(0,212,255,0.55)' },
    warning: { color: '#FFD84D', glow: 'rgba(255,216,77,0.5)' },
    neutral: { color: '#EAF2FF', glow: 'rgba(234,242,255,0.25)' },
  }
  const selected = palette[tone] || palette.neutral
  return (
    <span
      className="inline-block whitespace-nowrap text-[12px] font-black leading-none tabular-nums"
      style={{ color: selected.color, textShadow: `0 0 12px ${selected.glow}` }}
    >
      {children}
    </span>
  )
}

function MarketPdfPage({ children, title, subject, pageNumber, totalPages, cover = false }) {
  return (
    <section
      data-market-pdf-page
      className="relative flex h-[792px] flex-col overflow-hidden px-10 py-8 text-white"
      style={{
        letterSpacing: 0,
        backgroundColor: '#050914',
        backgroundImage: 'radial-gradient(circle at 8% 12%, rgba(124,58,237,0.28), transparent 30%), radial-gradient(circle at 88% 18%, rgba(0,212,255,0.22), transparent 28%), radial-gradient(circle at 55% 95%, rgba(0,255,157,0.16), transparent 30%)',
      }}
    >
      <div className="absolute inset-x-0 top-0 h-2 bg-gradient-to-l from-[#00D4FF] via-[#00FF9D] to-[#7C3AED]" />
      {!cover && (
        <header className="mb-5 flex h-14 shrink-0 items-center justify-between border-b border-cyan-300/20 pb-4">
          <div>
            <div className="text-[11px] font-black text-cyan-100">سایت رصد</div>
            <div className="mt-1 text-[12px] font-bold text-cyan-100/70">{subject}</div>
          </div>
          <div className="text-left">
            <div className="text-lg font-black text-slate-100">{title}</div>
            <div className="mt-1 text-[11px] font-bold text-neon-green">ra100.ir</div>
          </div>
        </header>
      )}
      <div className={cover ? 'min-h-0 flex-1 pb-14' : 'min-h-0 flex-1'}>{children}</div>
      <footer className={`${cover ? 'absolute inset-x-10 bottom-8' : 'mt-5'} flex shrink-0 items-center justify-between border-t border-cyan-300/20 pt-3 text-[11px] font-bold text-cyan-100/75`}>
        <span>ra100.ir</span>
        <span>صفحه {faNum(pageNumber)} از {faNum(totalPages)}</span>
      </footer>
    </section>
  )
}

function MarketPdfTable({ columns, rows, compact = false, tall = false }) {
  return (
    <div className="overflow-hidden rounded-lg border border-cyan-300/20 bg-[#07101d]/80 shadow-[0_0_34px_rgba(0,212,255,0.1)]">
      <table className={`w-full table-fixed border-collapse text-right ${compact ? 'text-[9px]' : 'text-[12px]'}`}>
        <thead>
          <tr className="text-cyan-50" style={{ background: 'linear-gradient(90deg, rgba(124,58,237,0.32), rgba(0,212,255,0.28), rgba(0,255,157,0.18))' }}>
            {columns.map((column) => (
              <th key={column.key} className={`${compact ? `px-1.5 ${tall ? 'py-2' : 'py-1.5'}` : 'px-3 py-2.5'} font-black ${column.align === 'center' ? 'text-center' : 'text-right'}`} style={column.width ? { width: column.width } : undefined}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? rows.map((row, index) => (
            <tr key={fundIdentityKey(row) || row.id || row.label || index} className="border-t border-cyan-200/10 odd:bg-cyan-300/[0.045] even:bg-violet-300/[0.025]">
              {columns.map((column) => (
                <td key={column.key} className={`${compact ? `px-1.5 ${tall ? 'py-2.5' : 'py-1'}` : 'px-3 py-2.5'} text-slate-100 ${column.align === 'center' ? 'text-center' : 'text-right'}`}>
                  {column.render(row, index)}
                </td>
              ))}
            </tr>
          )) : (
            <tr>
              <td colSpan={columns.length} className="px-3 py-8 text-center text-slate-400">موردی برای این بازه ثبت نشده است.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

function FundNameCell({ fund, compact = false, showMeta = true }) {
  return (
    <div className="min-w-0 text-right" dir="rtl">
      <span className={`block whitespace-normal break-words font-black text-slate-50 ${compact ? 'text-[7.2px] leading-[10px]' : 'text-[9px] leading-[13px]'}`}>
        {fund.name}
      </span>
      {showMeta && (
        <span className={`mt-0.5 block whitespace-normal break-words font-bold text-slate-400 ${compact ? 'text-[6.6px] leading-[8.5px]' : 'text-[7.8px] leading-3'}`}>
          {fund.symbol || fund.manager || '-'}
        </span>
      )}
    </div>
  )
}

function CategoryPanel({ title, rows, columns }) {
  return (
    <div className="min-h-0">
      <div className="mb-1.5 flex items-center justify-between">
        <h3 className="text-sm font-black text-cyan-100">{title}</h3>
        <span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-2 py-0.5 text-[8px] font-bold text-cyan-100">
          ۱۰ صندوق برتر
        </span>
      </div>
      <MarketPdfTable columns={columns} rows={rows} compact tall />
    </div>
  )
}

function MarketPdfReport({ data }) {
  const subject = 'گزارش ماهانه بازار صندوق ها'
  const returnPages = chunkRows(data.topReturns, 2)
  const flowPages = chunkRows(data.topFlowByCategory, 2)
  const newFundPages = chunkRows(data.newFunds, 12)
  const totalPages = 3 + returnPages.length + newFundPages.length + flowPages.length

  const aggregateColumns = [
    { key: 'label', label: 'دسته', render: (row) => <span className="font-black">{row.label}</span> },
    { key: 'count', label: 'تعداد صندوق', align: 'center', render: (row) => faNum(row.count) },
    { key: 'avgReturn', label: 'میانگین بازدهی وزنی', align: 'center', render: (row) => <MarketPdfValue tone={row.avgReturn >= 0 ? 'positive' : 'negative'}>{fmtPercent(row.avgReturn)}</MarketPdfValue> },
    { key: 'flow', label: 'خالص ورود و خروج پول', align: 'center', render: (row) => <MarketPdfValue tone={row.netFlow >= 0 ? 'positive' : 'negative'}>{signedNumber(Math.round(row.netFlow), ' میلیارد تومان')}</MarketPdfValue> },
  ]
  const returnColumns = [
    { key: 'rank', label: '#', align: 'center', width: '7%', render: (_, index) => faNum(index + 1) },
    { key: 'name', label: 'صندوق', width: '49%', render: (fund) => <FundNameCell fund={fund} compact showMeta={false} /> },
    { key: 'symbol', label: 'نماد', align: 'center', width: '11%', render: (fund) => <span className="text-[8px] font-black text-cyan-100">{fund.symbol || '-'}</span> },
    { key: 'return', label: 'بازدهی', align: 'center', width: '18%', render: (fund) => <MarketPdfValue tone={fund.rangeReturn >= 0 ? 'positive' : 'negative'}>{fmtPercent(fund.rangeReturn)}</MarketPdfValue> },
    { key: 'aum', label: 'AUM', align: 'center', width: '15%', render: (fund) => fund.sizeRial > 0 ? `${faNum(Math.round(fund.sizeRial / 1e10))}` : '-' },
  ]
  const flowColumns = [
    { key: 'rank', label: '#', align: 'center', width: '7%', render: (_, index) => faNum(index + 1) },
    { key: 'name', label: 'صندوق', width: '52%', render: (fund) => <FundNameCell fund={fund} compact showMeta={false} /> },
    { key: 'symbol', label: 'نماد', align: 'center', width: '13%', render: (fund) => <span className="text-[8px] font-black text-cyan-100">{fund.symbol || '-'}</span> },
    { key: 'flow', label: 'جذب پول', align: 'center', width: '28%', render: (fund) => <MarketPdfValue tone="positive">{signedNumber(Math.round(fund.flowBT), ' میلیارد تومان')}</MarketPdfValue> },
  ]
  const newFundColumns = [
    { key: 'name', label: 'صندوق', render: (fund) => <FundNameCell fund={fund} showMeta={false} /> },
    { key: 'type', label: 'دسته', align: 'center', render: (fund) => fund.typeLabel || '-' },
    { key: 'manager', label: 'مدیر', render: (fund) => fund.manager || '-' },
    { key: 'seen', label: 'تاریخ اضافه شدن', align: 'center', render: (fund) => fund.firstSeen ? toJalali(fund.firstSeen) : fund.initiationDate ? toJalali(fund.initiationDate) : '-' },
  ]
  const managerColumns = [
    { key: 'rank', label: '#', align: 'center', render: (_, index) => faNum(index + 1) },
    { key: 'name', label: 'نهاد مالی', render: (manager) => <span className="font-black">{manager.name}</span> },
    { key: 'flow', label: 'جذب سرمایه', align: 'center', render: (manager) => <MarketPdfValue tone={manager.flowBT >= 0 ? 'positive' : 'negative'}>{signedNumber(Math.round(manager.flowBT), ' میلیارد تومان')}</MarketPdfValue> },
    { key: 'aumRank', label: 'رتبه فعلی AUM', align: 'center', render: (manager) => manager.currentRank ? faNum(manager.currentRank) : '-' },
    { key: 'change', label: 'تغییر رتبه', align: 'center', render: (manager) => Number.isFinite(manager.rankChange) ? <MarketPdfValue tone={manager.rankChange >= 0 ? 'positive' : 'negative'}>{signedNumber(manager.rankChange)}</MarketPdfValue> : '-' },
  ]

  let pageNumber = 1
  return (
    <div className="fixed -left-[12000px] top-0 z-[-1] w-[1120px] font-dana" dir="rtl" aria-hidden="true">
      <MarketPdfPage cover title={data.title} subject={subject} pageNumber={pageNumber++} totalPages={totalPages}>
        <div className="flex h-full flex-col justify-between">
          <div className="flex items-center justify-between">
            <img src="/assets/Logo.svg" alt="" className="h-14 w-auto" />
            <div className="flex flex-col items-end gap-1">
              <div className="text-sm font-black text-neon-cyan" style={{ textShadow: '0 0 18px rgba(0,212,255,0.65)' }}>سایت رصد</div>
              <div className="text-xs font-bold text-neon-green">ra100.ir</div>
            </div>
          </div>
          <div>
            <div className="mb-6 text-sm font-black text-neon-green" style={{ textShadow: '0 0 18px rgba(0,255,157,0.55)' }}>گزارش بازار رصد</div>
            <h1 className="max-w-5xl text-6xl font-black leading-[1.25]">گزارش ماهانه بازار صندوق های سرمایه گذاری</h1>
            <p className="mt-6 text-2xl font-bold text-cyan-100">از {data.startLabel} تا {data.endLabel}</p>
          </div>
          <div className="grid grid-cols-4 gap-4">
            <MarketPdfMetric label="تعداد صندوق" value={faNum(data.agg.total.count)} />
            <MarketPdfMetric label="دارایی بازار" value={`${faNum((data.totalAumBT / 1000).toFixed(1))} هزار میلیارد تومان`} accent="#00D4FF" />
            <MarketPdfMetric label="خالص ورود و خروج پول" value={signedNumber(Math.round(data.agg.total.netFlow), ' میلیارد تومان')} accent={data.agg.total.netFlow >= 0 ? '#00FF9D' : '#FF3B6B'} />
            <MarketPdfMetric label="تاریخ گزارش" value={data.generatedLabel} accent="#FBBF24" />
          </div>
        </div>
      </MarketPdfPage>

      <MarketPdfPage title="اطلاعات تجمیعی صندوق ها" subject={subject} pageNumber={pageNumber++} totalPages={totalPages}>
        <div className="mb-5">
          <h2 className="mb-2 text-3xl font-black">تصویر کلی بازار در بازه گزارش</h2>
          <p className="text-sm text-slate-400">میانگین بازدهی به صورت وزنی و جریان پول به میلیارد تومان نمایش داده شده است.</p>
        </div>
        <MarketPdfTable columns={aggregateColumns} rows={data.agg.rows} />
        <div className="mt-5 grid grid-cols-3 gap-4">
          <MarketPdfMetric label="ورود پول ناخالص" value={signedNumber(Math.round(data.positiveFlowBT), ' میلیارد تومان')} accent="#00FF9D" />
          <MarketPdfMetric label="خروج پول ناخالص" value={signedNumber(Math.round(data.negativeFlowBT), ' میلیارد تومان')} accent="#FF3B6B" />
          <MarketPdfMetric label="خالص کل" value={signedNumber(Math.round(data.agg.total.netFlow), ' میلیارد تومان')} accent={data.agg.total.netFlow >= 0 ? '#00FF9D' : '#FF3B6B'} />
        </div>
      </MarketPdfPage>

      {returnPages.map((groups) => (
        <MarketPdfPage key={`returns-${pageNumber}`} title="برترین بازدهی ماهانه" subject={subject} pageNumber={pageNumber++} totalPages={totalPages}>
          <div className="mb-3">
            <h2 className="mb-1.5 text-3xl font-black">۱۰ صندوق برتر هر دسته از نظر بازدهی</h2>
            <p className="text-xs text-slate-400">رتبه ها درون هر دسته و برای بازه گزارش محاسبه شده اند.</p>
          </div>
          <div className="grid grid-cols-2 gap-5">
            {groups.map((group) => <CategoryPanel key={group.id} title={group.label} rows={group.rows} columns={returnColumns} />)}
          </div>
        </MarketPdfPage>
      ))}

      {newFundPages.map((rows) => (
        <MarketPdfPage key={`new-${pageNumber}`} title="صندوق های جدید" subject={subject} pageNumber={pageNumber++} totalPages={totalPages}>
          <div className="mb-5">
            <h2 className="mb-2 text-3xl font-black">صندوق های جدید اضافه شده در ماه</h2>
            <p className="text-sm text-slate-400">اولویت با تاریخ اولین مشاهده در دیتابیس رصد است؛ در نبود آن، تاریخ شروع فعالیت صندوق استفاده می شود.</p>
          </div>
          <MarketPdfTable columns={newFundColumns} rows={rows} />
        </MarketPdfPage>
      ))}

      {flowPages.map((groups) => (
        <MarketPdfPage key={`flows-${pageNumber}`} title="برترین جذب پول صندوق ها" subject={subject} pageNumber={pageNumber++} totalPages={totalPages}>
          <div className="mb-3">
            <h2 className="mb-1.5 text-3xl font-black">برترین صندوق ها در جذب پول به تفکیک دسته</h2>
            <p className="text-xs text-slate-400">فقط صندوق هایی نمایش داده می شوند که در بازه گزارش ورود پول مثبت داشته اند.</p>
          </div>
          <div className="grid grid-cols-2 gap-5">
            {groups.map((group) => <CategoryPanel key={group.id} title={group.label} rows={group.rows} columns={flowColumns} />)}
          </div>
        </MarketPdfPage>
      ))}

      <MarketPdfPage title="مدیران برتر در جذب سرمایه" subject={subject} pageNumber={pageNumber++} totalPages={totalPages}>
        <div className="mb-5">
          <h2 className="mb-2 text-3xl font-black">۱۰ نهاد مالی برتر در جذب سرمایه</h2>
          <p className="text-sm text-slate-400">تغییر رتبه بر اساس جایگاه دارایی تحت مدیریت نسبت به دوره قبل هم اندازه با گزارش محاسبه شده است.</p>
        </div>
        <MarketPdfTable columns={managerColumns} rows={data.managersByFlow} />
      </MarketPdfPage>
    </div>
  )
}

// ── Live market flow table ────────────────────────────────────────────────────
const LIVE_REFRESH_MS = 20000
function fundLiveFlow(payload) {
  try {
    const c = payload?.clientType
    const p = payload?.closingPriceInfo
    if (!c || !p) return null
    return ((c.buy_I_Volume ?? 0) - (c.sell_I_Volume ?? 0)) * (p.pClosing ?? 0) / 1e10
  } catch { return null }
}

const LIVE_TYPES = [
  { id: 4,  label: 'درآمد ثابت',  route: '/funds/fixed-income',  color: '#00FF9D' },
  { id: 6,  label: 'سهامی',        route: '/funds/equity',         color: '#00D4FF' },
  { id: 7,  label: 'مختلط',        route: '/funds/mixed',          color: '#A78BFA' },
  { id: 5,  label: 'کالایی',       route: '/funds/commodity',      color: '#FBBF24' },
  { id: 22, label: 'اهرمی',        route: '/funds/leveraged',      color: '#F97316' },
  { id: 23, label: 'شاخصی',        route: '/funds/index-fund',     color: '#60A5FA' },
  { id: 21, label: 'بخشی',         route: '/funds/sector',         color: '#34D399' },
  { id: 11, label: 'بازارگردانی',  route: '/funds/market-maker',   color: '#FB7185' },
  { id: 12, label: 'جسورانه',      route: '/funds/venture',        color: '#C084FC' },
]

function LiveFlowTable() {
  const navigate = useNavigate()
  const [flows, setFlows] = useState({})
  const [coverage, setCoverage] = useState({})
  const [refreshing, setRefreshing] = useState(false)
  const [phase, setPhase] = useState('init') // init | done | error
  const [ts, setTs] = useState(null)
  const fundsRef = useRef({})

  const load = useCallback(async () => {
    try {
      const snap = await fetchFundCompare(todayISO())
      for (const cfg of LIVE_TYPES) {
        fundsRef.current[cfg.id] = snap.funds
          .filter((f) => f.type === cfg.id && f.isETF && !f.isCharity && f.insCode)
      }
      await refresh()
      setPhase('done')
    } catch {
      setPhase('error')
    }
  }, [])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    const result = {}
    const nextCoverage = {}
    try {
      const allFunds = LIVE_TYPES.flatMap((cfg) => fundsRef.current[cfg.id] ?? [])
      const batch = await fetchTsetmcLiveBatch(allFunds.map((fund) => fund.insCode))
      await Promise.all(LIVE_TYPES.map(async (cfg) => {
        const list = fundsRef.current[cfg.id] ?? []
        if (!list.length) {
          result[cfg.id] = null
          nextCoverage[cfg.id] = { ok: 0, total: 0 }
          return
        }
        const vals = list.map((fund) => fundLiveFlow(batch[fund.insCode]))
        const valid = vals.filter(Number.isFinite)
        result[cfg.id] = valid.length ? valid.reduce((s, v) => s + v, 0) : null
        nextCoverage[cfg.id] = { ok: valid.length, total: list.length }
      }))
    } finally {
      setRefreshing(false)
    }
    setFlows(result)
    setCoverage(nextCoverage)
    setTs(new Date())
  }, [])

  useEffect(() => { load() }, [load])

  // Auto-refresh live TSETMC readings frequently; these endpoints must not use stale cache.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && isFundMarketOpen()) refresh()
    }, LIVE_REFRESH_MS)
    return () => clearInterval(t)
  }, [refresh])

  const fmtFlow = (v) => {
    if (!Number.isFinite(v)) return '—'
    const sign = v >= 0 ? '+' : '−'
    return sign + faNum(Math.abs(v).toFixed(1))
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.3 }}
      className="mt-10"
    >
      {/* Section header */}
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <div className="w-2 h-2 rounded-full bg-neon-cyan animate-pulse" />
          <h2 className="text-base font-dana text-white" style={{ fontWeight: 900 }}>
            دیتای زنده بازار
          </h2>
          <span className="text-xs font-dana px-2.5 py-1 rounded-full"
            style={{ background: 'rgba(0,212,255,0.1)', color: '#00D4FF', border: '1px solid rgba(0,212,255,0.2)', fontWeight: 600 }}>
            {refreshing ? 'در حال آپدیت' : 'لایو'}
          </span>
        </div>
        {ts && (
          <span className="text-xs font-dana text-text-muted/40" style={{ fontWeight: 600 }}>
            آپدیت: {ts.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>
        )}
      </div>

      <div className="rounded-2xl border border-neon-cyan/10 overflow-hidden bg-surface/40 backdrop-blur-sm">
        {/* Table header */}
        <div className="grid grid-cols-2 px-4 sm:px-6 py-3 text-xs font-dana text-text-muted border-b border-neon-cyan/10"
          style={{ fontWeight: 600, background: 'linear-gradient(135deg, rgba(0,212,255,0.05), rgba(124,58,237,0.05))' }}>
          <span>نوع صندوق</span>
          <span className="text-center">ورود و خروج پول (میلیارد تومان)</span>
        </div>

        {phase === 'init' && (
          <div className="flex items-center gap-3 px-6 py-10 justify-center text-text-muted/40">
            <div className="w-4 h-4 rounded-full border-2 border-neon-cyan/20 border-t-neon-cyan animate-spin" />
            <span className="text-sm font-dana" style={{ fontWeight: 600 }}>در حال دریافت اطلاعات از مراجع...</span>
          </div>
        )}

        {phase === 'error' && (
          <div className="px-6 py-8 text-center">
            <p className="text-sm font-dana" style={{ color: '#EF4444', fontWeight: 600 }}>خطا در دریافت</p>
            <button onClick={load} className="mt-2 text-xs text-neon-cyan font-dana cursor-pointer" style={{ fontWeight: 600 }}>
              تلاش دوباره
            </button>
          </div>
        )}

        {phase === 'done' && LIVE_TYPES.map((cfg, i) => {
          const flow = flows[cfg.id]
          const hasFlow = Number.isFinite(flow)
          const color = !hasFlow ? '#8A94A6' : flow >= 0 ? '#00FF9D' : '#FF3B6B'
          const barW = hasFlow ? `${Math.min(Math.abs(flow) / 200 * 100, 100)}%` : '0%'
          const cov = coverage[cfg.id]
          return (
            <motion.button
              key={cfg.id}
              onClick={() => navigate(cfg.route)}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.04 }}
              className="w-full grid grid-cols-2 items-center px-4 sm:px-6 py-4 border-b border-neon-cyan/5 hover:bg-neon-cyan/5 transition-colors duration-200 cursor-pointer text-right"
            >
              {/* Category */}
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full shrink-0" style={{ background: cfg.color }} />
                <span className="text-sm font-dana text-text-primary" style={{ fontWeight: 800 }}>{cfg.label}</span>
                {cov?.total > 0 && cov.ok < cov.total && (
                  <span className="rounded bg-amber-300/10 px-1.5 py-0.5 text-[0.6rem] text-amber-300">
                    {faNum(cov.ok)}/{faNum(cov.total)}
                  </span>
                )}
                <svg className="w-3 h-3 text-text-muted/30 mr-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
              </div>

              {/* Flow */}
              <div className="flex flex-col items-center gap-1">
                <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 900, color }}>
                  {fmtFlow(flow)}
                </span>
                <div className="w-full max-w-[120px] h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.05)' }}>
                  <div className="h-full rounded-full" style={{ width: barW, background: color, opacity: 0.6 }} />
                </div>
              </div>
            </motion.button>
          )
        })}
      </div>

      <p className="text-center text-text-muted/40 text-xs font-dana mt-3" style={{ fontWeight: 600 }}>
        منبع: TSETMC · به‌روزرسانی خودکار هر {faNum(LIVE_REFRESH_MS / 1000)} ثانیه · همه ETFهای هر دسته محاسبه می‌شوند
      </p>
    </motion.div>
  )
}

// Diverging bar: grows right (green) for inflow, left (red) for outflow, from a
// shared center axis. Length is proportional to |value| / max.
function DivergingBar({ value, max }) {
  // sqrt scale: one category can dwarf the rest, so compress magnitude to keep
  // smaller bars visible. Exact value is shown numerically beside the bar.
  const ratio = Math.min(1, Math.abs(value) / (max || 1))
  const pct = Math.sqrt(ratio) * 100
  const inflow = value >= 0
  return (
    <div dir="ltr" className="hidden sm:flex items-center w-full max-w-[180px]">
      {/* outflow side (left, red) */}
      <div className="flex-1 flex justify-end">
        {!inflow && (
          <div
            className="h-2 rounded-l-full"
            style={{ width: `${pct}%`, background: '#FF3B6B', boxShadow: '0 0 8px rgba(255,59,107,0.5)' }}
          />
        )}
      </div>
      {/* center axis */}
      <div className="w-px h-4 bg-white/25 shrink-0" />
      {/* inflow side (right, green) */}
      <div className="flex-1 flex justify-start">
        {inflow && (
          <div
            className="h-2 rounded-r-full"
            style={{ width: `${pct}%`, background: '#00FF9D', boxShadow: '0 0 8px rgba(0,255,157,0.5)' }}
          />
        )}
      </div>
    </div>
  )
}

function SummaryCard({ label, value, unit, color }) {
  return (
    <div
      className="relative p-5 rounded-2xl border border-neon-cyan/10 bg-surface/50 backdrop-blur-sm overflow-hidden group hover:border-neon-cyan/25 transition-colors duration-300"
    >
      <div
        className="absolute inset-0 opacity-5 group-hover:opacity-10 transition-opacity duration-300"
        style={{ background: `radial-gradient(circle at 30% 0%, ${color}, transparent 70%)` }}
      />
      <p className="relative text-text-muted text-xs font-dana mb-2" style={{ fontWeight: 600 }}>
        {label}
      </p>
      <div className="relative flex items-baseline gap-2">
        <span
          className="text-2xl font-dana tabular-nums"
          style={{ fontWeight: 900, color, textShadow: `0 0 20px ${color}50` }}
        >
          {value}
        </span>
        {unit && (
          <span className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>
            {unit}
          </span>
        )}
      </div>
    </div>
  )
}

function AggSkeleton() {
  return (
    <div>
      {Array.from({ length: 9 }).map((_, i) => (
        <div key={i} className="grid grid-cols-12 items-center px-4 sm:px-6 py-4 border-b border-neon-cyan/5">
          <div className="col-span-4 sm:col-span-3 flex flex-col gap-1.5">
            <div className="h-3.5 w-20 rounded bg-white/5 animate-pulse" />
            <div className="h-2.5 w-12 rounded bg-white/5 animate-pulse" />
          </div>
          <div className="col-span-4 sm:col-span-4 flex justify-center">
            <div className="h-4 w-16 rounded bg-white/5 animate-pulse" />
          </div>
          <div className="col-span-4 sm:col-span-5 flex justify-center">
            <div className="h-4 w-24 rounded bg-white/5 animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  )
}
