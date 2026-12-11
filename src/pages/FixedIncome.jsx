import { useState, useMemo, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import FundsPageLayout from '../components/FundsPageLayout'
import FundsTable from '../components/FundsTable'
import { fixedIncomeColumnParts } from '../components/fundColumns'
import { useRangeFunds } from '../hooks/useRangeFunds'
import { ASAMID_LIQUIDATED_ON, ASAMID_REG_NO, NAKHL_REG_NO } from '../lib/fixedIncomeAuditFacts'
import { splitFixedIncome, enrichFunds, fetchEtfDividendEvent, computeBoardQualityScore, faNum, toMonthlyScheduleLabel, fundIdentityKey, todayISO } from '../lib/fipiran'
import { currentAnnouncement } from '../lib/bankFixedIncome'
import bundledDeclaredRateAudit from '../data/verifiedFixedIncomeDeclaredRates.json'
import FundSummary from '../components/FundSummary'
import payoutEvidence from '../data/fixedIncomePayoutEvidence.json'
import fundClassificationAudit from '../data/fixedIncomeFundClassificationAudit.json'
import { verifiedFundClassification } from '../lib/fixedIncomeFundClassificationAudit.mjs'
import { payoutConfirmed, fixedIncomePeriod } from '../lib/fixedIncomePeriod.mjs'

const TABS = [
  { id: 'all',                  label: 'همه صندوق‌ها',       badge: 'نمایش همه ساختارها' },
  { id: 'etfDividend',          label: 'ETF تقسیم سودی',    badge: 'قابل معامله · با پرداخت سود' },
  { id: 'etfAccumulating',      label: 'ETF جمع‌شونده',      badge: 'قابل معامله · بدون پرداخت سود' },
  { id: 'issuanceDividend',     label: 'صدور/ابطالی تقسیم سودی',    badge: 'غیرقابل معامله · با پرداخت سود' },
  { id: 'issuanceAccumulating', label: 'صدور/ابطالی جمع‌شونده',      badge: 'غیرقابل معامله · بدون پرداخت سود' },
]

const RELATED_LINKS = [
  { to: '/blog/which-investment-fund-pays-more/', label: 'کدام صندوق سرمایه گذاری سود بیشتری میدهد' },
  { to: '/blog/toranj-soudmand-investment-fund/', label: 'راهنمای صندوق ترنج سودمند' },
  { to: '/best-monthly-dividend-fixed-income-funds/', label: 'بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه' },
  { to: '/investment-fund-profit-calculator/', label: 'محاسبه آنلاین سود صندوق سرمایه گذاری' },
  { to: '/blog/what-is-fixed-income-fund/', label: 'صندوق ثابت چیست؟ راهنمای کامل صندوق درآمد ثابت' },
  { to: '/blog/highest-fixed-income-fund-return/', label: 'بالاترین سود صندوق درآمد ثابت؛ رتبه امروز را چطور بخوانیم؟' },
  { to: '/highest-bank-investment-fund-return/', label: 'بالاترین سود صندوق سرمایه گذاری بانکها' },
]

const percentCell = (value) => {
  if (!Number.isFinite(value)) return <span className="text-text-muted/40 text-xs">—</span>
  const color = value >= 0 ? '#00FF9D' : '#FF3B6B'
  return (
    <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 900, color, textShadow: `0 0 10px ${color}40` }}>
      {faNum(value.toFixed(1))}٪
    </span>
  )
}

function reserveScore(fund) {
  const aumBT = fund.sizeRial > 0 ? fund.sizeRial / 1e10 : null
  if (!Number.isFinite(fund.reserve) || !aumBT) return 0
  const pct = (fund.reserve / aumBT) * 100
  if (pct <= 0) return 0
  return Number(Math.min(15, 15 * Math.pow(Math.min(pct, 30) / 30, 0.55)).toFixed(1))
}

function negativeReservePenalty(fund) {
  if (!Number.isFinite(fund.reserve) || fund.reserve >= 0) return 0
  const absReserveBT = Math.abs(fund.reserve)
  if (absReserveBT >= 100) return -10
  if (absReserveBT >= 50) return -7
  if (absReserveBT >= 20) return -4
  return -2
}

function historyScore(years) {
  if (!Number.isFinite(years)) return 0
  if (years > 5) return 5
  if (years >= 3) return 4
  if (years >= 1) return 3
  return 0
}

function aumScore(sizeRial) {
  const hemat = Number(sizeRial) / 1e13
  if (!Number.isFinite(hemat) || hemat <= 0) return 0
  if (hemat >= 50) return 20
  if (hemat >= 5) return Number((8 + ((hemat - 5) / 45) * 12).toFixed(1))
  if (hemat >= 1) return Number((2 + ((hemat - 1) / 4) * 6).toFixed(1))
  return Number(Math.max(0.5, hemat * 2).toFixed(1))
}

function buildReturnScoreMap(rows) {
  const validRows = rows
    .filter((fund) => Number.isFinite(fund.ytmReturn))
    .sort((a, b) => b.ytmReturn - a.ytmReturn)
  const returnBand = (percentile) => {
    if (percentile <= 2) return { score: 40, cap: 100 }
    if (percentile <= 5) return { score: 30, cap: 86 }
    if (percentile <= 10) return { score: 20, cap: 72 }
    if (percentile <= 20) return { score: 10, cap: 54 }
    if (percentile <= 30) return { score: 5, cap: 38 }
    return { score: 0, cap: 30 }
  }
  const scores = new Map()
  for (let index = 0; index < validRows.length; index += 1) {
    const fund = validRows[index]
    const firstSameIndex = validRows.findIndex((row) => row.ytmReturn === fund.ytmReturn)
    const percentile = ((firstSameIndex + 1) / validRows.length) * 100
    scores.set(fundIdentityKey(fund), returnBand(percentile))
  }
  return scores
}

function applyEtfScore(rows, qData) {
  const returnScores = buildReturnScoreMap(rows)
  return rows.map((fund) => {
    const market = qData[fund.insCode]
    const boardRaw = computeBoardQualityScore(fund, market)?.total ?? 0
    const boardScore = Number(((boardRaw / 35) * 25).toFixed(1))
    const reserve = Number(((reserveScore(fund) / 15) * 10).toFixed(1))
    const ytmBand = returnScores.get(fundIdentityKey(fund)) ?? { score: 0, cap: 30 }
    const ytm = ytmBand.score
    const history = historyScore(fund.years)
    const aum = aumScore(fund.sizeRial)
    const reservePenalty = negativeReservePenalty(fund)
    const rawScore = boardScore + reserve + reservePenalty + ytm + history + aum
    const rasadScore = Math.max(0, Math.min(100, ytmBand.cap, rawScore))
    return {
      ...fund,
      rasadScore,
      rasadScoreMax: 100,
      rasadScoreParts: { board: boardScore, reserve, reservePenalty, ytm, history, aum, ytmCap: ytmBand.cap },
      fundAtCapacity: market?.fundAtCapacity === true,
      fundIssuedUnits: market?.issuedUnits ?? null,
      fundMaxUnits: market?.maxUnits ?? null,
      fundCapacityDataDate: market?.capacityDataDate ?? null,
    }
  })
}

function buildIssuanceReturnScoreMap(rows, returnKey) {
  const validRows = rows
    .filter((fund) => Number.isFinite(fund[returnKey]))
    .sort((a, b) => b[returnKey] - a[returnKey])
  const returnBand = (percentile) => {
    if (percentile <= 2) return { score: 55, cap: 100 }
    if (percentile <= 5) return { score: 42, cap: 85 }
    if (percentile <= 10) return { score: 28, cap: 68 }
    if (percentile <= 20) return { score: 12, cap: 48 }
    if (percentile <= 30) return { score: 5, cap: 35 }
    return { score: 0, cap: 28 }
  }
  const scores = new Map()
  for (let index = 0; index < validRows.length; index += 1) {
    const fund = validRows[index]
    const firstSameIndex = validRows.findIndex((row) => row[returnKey] === fund[returnKey])
    const percentile = ((firstSameIndex + 1) / validRows.length) * 100
    scores.set(fundIdentityKey(fund), returnBand(percentile))
  }
  return scores
}

function applyIssuanceScore(rows, returnKey) {
  const returnScores = buildIssuanceReturnScoreMap(rows, returnKey)
  return rows.map((fund) => {
    const returnBand = returnScores.get(fundIdentityKey(fund)) ?? { score: 0, cap: 28 }
    const returnScore = returnBand.score
    const aum = aumScore(fund.sizeRial)
    const reserve = Number(((reserveScore(fund) / 15) * 20).toFixed(1))
    const history = historyScore(fund.years)
    const reservePenalty = negativeReservePenalty(fund)
    const rawScore = returnScore + aum + reserve + history + reservePenalty
    const rasadScore = Math.max(0, Math.min(100, returnBand.cap, rawScore))
    return {
      ...fund,
      rasadScore,
      rasadScoreMax: 100,
      rasadScoreParts: { returnScore, aum, reserve, history, reservePenalty, returnCap: returnBand.cap },
    }
  })
}

function buildColumns(tab) {
  const c = fixedIncomeColumnParts
  const dividend = tab === 'etfDividend' || tab === 'issuanceDividend'
  const issuance = tab === 'issuanceDividend' || tab === 'issuanceAccumulating'
  const oneYearReturnColumn = {
    key: 'oneYearReturn',
    label: 'بازدهی یک‌ساله',
    sortVal: (f) => f.oneYearReturn,
    exportValue: (f) => f.oneYearReturn,
    render: (f) => percentCell(f.oneYearReturn),
  }
  return [
    c.name,
    ...(!issuance ? [c.symbol] : []),
    c.size,
    ...(!dividend ? [{ ...c.return, render: (fund) => <span title={fund.periodTitle}>{c.return.render(fund)}</span> }] : []),
    ...(tab === 'etfDividend' || !dividend ? [c.ytm] : []),
    ...(tab === 'issuanceDividend' ? [oneYearReturnColumn] : []),
    { ...c.dailyAverageRate, label: 'میانگین نرخ روزانه' },
    ...(tab === 'etfDividend' ? [{
      key: 'dividendDate',
      label: 'زمان تقسیم سود',
      sortVal: (f) => f.dividendDayOfMonth,
      exportValue: (f) => f.dividendDate ? toMonthlyScheduleLabel(f.dividendDate) : null,
      render: (f) => f.dividendDate ? (
        <span className="text-sm font-dana tabular-nums text-text-primary" style={{ fontWeight: 700 }}>
          {toMonthlyScheduleLabel(f.dividendDate)}
        </span>
      ) : <span className="text-text-muted/40 text-xs">—</span>,
    }] : []),
    c.declaredRate,
    {
      key: 'reserve',
      label: 'ذخیره صندوق (میلیارد تومان)',
      sortVal: (f) => f.reserve,
      exportValue: (f) => f.reserve,
      render: (f) =>
        f.reserve != null ? (
          <span
            className="text-sm font-dana tabular-nums"
            style={{ fontWeight: 700, color: f.reserve >= 0 ? '#00FF9D' : '#FF3B6B' }}
          >
            {(f.reserve >= 0 ? '+' : '−') + faNum(Math.abs(Math.round(f.reserve)))}
          </span>
        ) : (
          <span className="text-text-muted/40 text-xs">—</span>
        ),
    },
    c.score,
  ]
}

export default function FixedIncome() {
  const [declaredRateAudit, setDeclaredRateAudit] = useState(bundledDeclaredRateAudit)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/data/fixed-income-declared-rates.json', { signal: controller.signal, cache: 'no-cache' })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.rates && !Array.isArray(data.rates) && !controller.signal.aborted) setDeclaredRateAudit(data)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  const { funds, startDate, endDate, coverage, loading, error, startISO, endISO, setStartISO, setEndISO } = useRangeFunds({
    // Historical return must come from Rasad's persisted snapshots. Live board
    // enrichment is secondary and must never hold the whole table hostage.
    useEtfMarketReturns: false,
    storedOnly: true,
    fundType: 4,
  })
  const [tab, setTab] = useState('etfAccumulating')
  const [qData, setQData] = useState({})
  const [qLoading, setQLoading] = useState(false)
  const [dividendData, setDividendData] = useState({})
  const [dividendLoading, setDividendLoading] = useState(false)
  const [dailyRates, setDailyRates] = useState({})
  const [dailyRatesLoading, setDailyRatesLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setDailyRatesLoading(true)
    fetch(`/api/funds/fixed-income/daily-average?date=${encodeURIComponent(endISO)}`)
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (!cancelled) setDailyRates(payload?.rates || {})
      })
      .catch(() => {
        if (!cancelled) setDailyRates({})
      })
      .finally(() => {
        if (!cancelled) setDailyRatesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [endISO])

  const classifiedFunds = useMemo(() => funds.map((fund) => {
    if (fund.type !== 4) return fund
    const initial = String(fund.regNo) === NAKHL_REG_NO || payoutConfirmed(fund, payoutEvidence)
      ? { ...fund, dividendDays: fund.dividendDays || 1 } : fund
    return verifiedFundClassification(initial, fundIdentityKey(initial), fundClassificationAudit)
  }), [funds])
  const fixedIncomeEtfs = useMemo(
    () => classifiedFunds.filter((fund) => fund.type === 4 && fund.isETF && fund.insCode),
    [classifiedFunds]
  )
  const dividendEtfs = useMemo(() => fixedIncomeEtfs.filter((fund) => fund.dividendDays > 0), [fixedIncomeEtfs])

  useEffect(() => {
    if (!fixedIncomeEtfs.length) {
      setQLoading(false)
      return
    }
    let cancelled = false
    setQLoading(true)
    const insCodes = fixedIncomeEtfs.map((fund) => fund.insCode).join(',')
    fetch(`/api/tsetmc-quality-cache?insCodes=${encodeURIComponent(insCodes)}`)
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (cancelled) return
        if (payload?.qualities) setQData((prev) => ({ ...prev, ...payload.qualities }))
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setQLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [fixedIncomeEtfs])

  useEffect(() => {
    if (!dividendEtfs.length) {
      setDividendData({})
      setDividendLoading(false)
      return
    }
    let cancelled = false
    setDividendLoading(true)
    Promise.all(dividendEtfs.map(async (fund) => {
      try {
        return [fund.regNo, await fetchEtfDividendEvent(fund, endISO, 'pDrCotVal')]
      } catch {
        return [fund.regNo, null]
      }
    }))
      .then((pairs) => {
        if (!cancelled) setDividendData(Object.fromEntries(pairs.filter(([, data]) => data)))
      })
      .finally(() => {
        if (!cancelled) setDividendLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [dividendEtfs, endISO])

  const groups = useMemo(() => {
    const activeAtEnd = classifiedFunds
      .filter((fund) => String(fund.regNo) !== ASAMID_REG_NO || endISO < ASAMID_LIQUIDATED_ON)
    const split = splitFixedIncome(activeAtEnd)
    const auditDay = todayISO()
    const addDeclaredAndYtm = (rows, checkFreshness = false) => enrichFunds(rows, endDate || endISO).map((fund) => {
      const regNo = String(fund.regNo ?? '')
      const record = declaredRateAudit.rates[regNo]
      const announced = checkFreshness ? currentAnnouncement(declaredRateAudit, regNo, auditDay) : null
      const declared = checkFreshness
        ? (announced ? [announced.rate, announced.source, announced.note, announced.checkedAt] : null)
        : record
      const period = fixedIncomePeriod(fund, startISO, endISO)
      const dailyRate = dailyRates[fundIdentityKey(fund)]
      return {
        ...fund,
        declaredRate: declared?.[0] ?? null,
        declaredRateSource: declared?.[1] ?? null,
        declaredRateNote: declared?.[2] ?? null,
        declaredRateUpdatedAt: declared ? declared[3] || declaredRateAudit.checkedAt : null,
        rangeReturn: period.value,
        ytmReturn: period.annualized,
        periodTitle: period.title,
        dailyAverageRate: dailyRate?.averageDailyRate ?? null,
        dailyAverageRateStartDate: dailyRate?.startDate ?? null,
        dailyAverageRateEndDate: dailyRate?.endDate ?? null,
        dailyAverageRateSource: dailyRate?.source ?? null,
        dailyAverageRateLoading: dailyRatesLoading,
      }
    })
    const etfAccumulating = addDeclaredAndYtm(split.etfAccumulating, true)
    const etfDividend = addDeclaredAndYtm(split.etfDividend).map((fund) => {
      const event = dividendData[fund.regNo]
      return event ? { ...fund, ...event, ytmReturn: event.dividendAnnualizedReturn } : { ...fund, ytmReturn: null }
    })
    const grouped = {
      etfDividend:          applyEtfScore(etfDividend, qData),
      etfAccumulating:      applyEtfScore(etfAccumulating, qData),
      issuanceDividend:     applyIssuanceScore(addDeclaredAndYtm(split.issuanceDividend), 'oneYearReturn'),
      issuanceAccumulating: applyIssuanceScore(addDeclaredAndYtm(split.issuanceAccumulating), 'ytmReturn'),
    }
    return {
      ...grouped,
      all: Object.values(grouped).flat(),
    }
  }, [classifiedFunds, startDate, endDate, startISO, endISO, qData, dividendData, dailyRates, dailyRatesLoading, declaredRateAudit])

  const rows = groups[tab]
  const getTabCount = (id) => groups[id]?.length ?? 0
  const dividendTab = tab === 'etfDividend' || tab === 'issuanceDividend'
  const activeLoading = loading || (tab === 'etfDividend' && dividendLoading)
  const columns = useMemo(() => buildColumns(tab), [tab])

  return (
    <FundsPageLayout
      badge="صندوق‌های درآمد ثابت"
      accentColor="#00FF9D"
      title="صندوق‌های"
      highlight="درآمد ثابت"
      subtitle="کم‌ریسک‌ترین دسته — مناسب حفظ ارزش سرمایه‌"
      loading={activeLoading}
      startDate={startDate}
      endDate={endDate}
      startISO={startISO}
      endISO={endISO}
      setStartISO={setStartISO}
      setEndISO={setEndISO}
      floatAsset="/assets/satelite.png"
      coverage={coverage}
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="flex flex-wrap gap-2 mb-6"
      >
        {[...TABS].sort((a, b) => getTabCount(b.id) - getTabCount(a.id)).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex flex-col items-start px-4 py-2 rounded-lg text-sm font-dana cursor-pointer transition-all duration-200 ${
              tab === t.id
                ? t.id === 'all'
                  ? 'border border-amber-400/45 bg-amber-400/15 text-amber-300'
                  : 'bg-neon-green/15 text-neon-green border border-neon-green/40'
                : 'bg-surface/60 text-text-muted border border-neon-cyan/10 hover:border-neon-cyan/30 hover:text-text-primary'
            }`}
            style={{ fontWeight: 600 }}
          >
            <span className="flex items-center gap-1.5">
              {t.label}
              {(!loading || t.id === 'declaredRates') && (
                <span className="text-xs opacity-70">({faNum(getTabCount(t.id))})</span>
              )}
            </span>
            <span className="text-[0.65rem] opacity-50 mt-0.5" style={{ fontWeight: 400 }}>{t.badge}</span>
          </button>
        ))}
      </motion.div>

      {tab === 'all' && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 flex items-start gap-3 rounded-xl border border-amber-400/35 bg-amber-400/[0.08] px-4 py-3 text-amber-300"
        >
          <span className="mt-0.5 text-lg" aria-hidden="true">⚠️</span>
          <p className="text-xs leading-6 sm:text-sm" style={{ fontWeight: 700 }}>
            این صندوق‌ها از نظر معامله‌پذیری و شیوه پرداخت سود با هم متفاوت‌اند؛ بنابراین بازده و شاخص رصد آن‌ها همیشه مستقیماً قابل مقایسه نیست. برای مقایسه دقیق‌تر، یکی از دسته‌های تخصصی را انتخاب کنید.
          </p>
        </motion.div>
      )}

      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.1 }}>
        <FundSummary rows={rows} loading={activeLoading} showReturns={!dividendTab || tab === 'etfDividend'} returnKey="ytmReturn" returnLabel="بازدهی سالانه‌شده میانگین" />
        <FundsTable
          key={tab}
          columns={columns}
          rows={rows}
          defaultSortKey={tab === 'all' ? 'size' : 'score'}
          minWidth={1080}
          containTable
          loading={activeLoading}
          error={error}
          onRetry={() => setStartISO((d) => d)}
          emptyText="صندوقی در این دسته یافت نشد."
          goodSortKeys={['score', 'ytm', 'dailyAverageRate', 'size', 'years', 'reserve', 'declaredRate']}
          rowKey={(row) => fundIdentityKey(row)}
          exportFileName="fixed-income-funds"
        />
      </motion.div>

      <p className="text-center text-text-muted text-xs font-dana mt-5 leading-relaxed" style={{ fontWeight: 600 }}>
        نرخ اعلامی از اطلاعیه صندوق، مدیر آن یا گزارش مستند نرخ اعلامی مدیران گرفته شده است و بازده تضمینی نیست. برای دیدن منبع روی عدد کلیک کنید؛ خانه خالی یعنی نرخ قابل‌تأیید پیدا نشده است. · نرخ روزانهٔ صندوق بورسی از قیمت‌های تی‌اس‌ای و نرخ صندوق صدور و ابطالی از گزارش‌های تاریخ‌دار فیپیران محاسبه می‌شود؛ دادهٔ ناکافی خط تیره است. بازده مبتنی بر NAV بدون احتساب پرداخت نقدی، بازده کل صندوق سودپرداز نیست. · ذخیره صندوق = (قیمت آماری − قیمت ابطال) × تعداد واحد
      </p>

      <section className="mt-10 border-t border-white/[0.07] pt-7" aria-labelledby="fixed-income-related-title">
        <h2 id="fixed-income-related-title" className="mb-4 text-lg text-text-primary" style={{ fontWeight: 850 }}>راهنماها و ابزارهای مرتبط</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {RELATED_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="flex min-h-14 items-center justify-between rounded-xl border border-neon-cyan/10 bg-surface/40 px-4 py-3 text-sm text-text-muted transition hover:border-neon-cyan/30 hover:text-text-primary"
              style={{ fontWeight: 700 }}
            >
              <span>{item.label}</span>
              <span className="mr-3 shrink-0 text-neon-cyan" aria-hidden="true">←</span>
            </Link>
          ))}
        </div>
      </section>
    </FundsPageLayout>
  )
}
