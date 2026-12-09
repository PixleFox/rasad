import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import FundsPageLayout from '../components/FundsPageLayout'
import FundsTable from '../components/FundsTable'
import { otherFundsColumns } from '../components/fundColumns'
import { useRangeFunds } from '../hooks/useRangeFunds'
import { enrichFunds, faNum } from '../lib/fipiran'
import FundSummary from '../components/FundSummary'
import { useMarketBubbles } from '../hooks/useMarketBubbles'

const TABS = [
  { id: 'all', label: 'همه صندوق‌ها', badge: 'ETF و صدور/ابطالی' },
  { id: 'etf', label: 'ETF', badge: 'قابل معامله در بازار' },
  { id: 'issuance', label: 'صدور/ابطالی', badge: 'بدون معامله روزانه در تابلو' },
]

const equityEtfColumns = otherFundsColumns
const equityIssuanceColumns = otherFundsColumns.filter((column) => !['symbol', 'bubble'].includes(column.key))

export default function Equity() {
  const { funds, startDate, endDate, coverage, loading, error, startISO, endISO, setStartISO, setEndISO } = useRangeFunds()
  const [tab, setTab] = useState('etf')
  const [indexReturn, setIndexReturn] = useState(null)
  const [indexLoading, setIndexLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setIndexLoading(true)
    fetch(`/api/market-benchmarks/range?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}`)
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (!cancelled) setIndexReturn(Number.isFinite(Number(payload?.returnPct)) ? Number(payload.returnPct) : null)
      })
      .catch(() => {
        if (!cancelled) setIndexReturn(null)
      })
      .finally(() => {
        if (!cancelled) setIndexLoading(false)
      })
    return () => { cancelled = true }
  }, [startISO, endISO])

  const allRows = useMemo(
    () => enrichFunds(funds.filter((f) => f.type === 6), endDate || endISO),
    [funds, endDate, endISO]
  )
  const etfRows = useMemo(() => allRows.filter((fund) => fund.isETF), [allRows])
  const issuanceRows = useMemo(() => allRows.filter((fund) => !fund.isETF), [allRows])
  const marketEtfRows = useMarketBubbles(etfRows)
  const rows = tab === 'all' ? [...marketEtfRows, ...issuanceRows] : tab === 'etf' ? marketEtfRows : issuanceRows
  const alphaColumn = useMemo(() => ({
    key: 'alpha',
    label: 'اختلاف با شاخص کل',
    headerHelp: 'تفاوت بازدهی صندوق با بازدهی شاخص کل در همین بازه؛ مقدار مثبت یعنی عملکرد بهتر از شاخص. این معیار آلفای تعدیل‌شده با ریسک نیست.',
    sortVal: (fund) => Number.isFinite(fund.rangeReturn) && Number.isFinite(indexReturn) ? fund.rangeReturn - indexReturn : null,
    exportValue: (fund) => Number.isFinite(fund.rangeReturn) && Number.isFinite(indexReturn) ? fund.rangeReturn - indexReturn : null,
    render: (fund) => {
      if (indexLoading) return <span className="animate-pulse text-xs text-text-muted/50">...</span>
      if (!Number.isFinite(fund.rangeReturn) || !Number.isFinite(indexReturn)) return <span className="text-xs text-text-muted">داده کافی نیست</span>
      const alpha = fund.rangeReturn - indexReturn
      return <span className="whitespace-nowrap text-sm tabular-nums" style={{ color: alpha >= 0 ? '#00FF9D' : '#FF3B6B', fontWeight: 900 }}>{alpha >= 0 ? '+' : '−'}{faNum(Math.abs(alpha).toFixed(2))}٪</span>
    },
  }), [indexReturn, indexLoading])
  const columns = useMemo(() => {
    const base = tab === 'issuance' ? equityIssuanceColumns : equityEtfColumns
    const scoreIndex = base.findIndex((column) => column.key === 'score')
    return scoreIndex < 0 ? [...base, alphaColumn] : [...base.slice(0, scoreIndex), alphaColumn, ...base.slice(scoreIndex)]
  }, [tab, alphaColumn])
  const getTabCount = (id) => id === 'all' ? allRows.length : id === 'etf' ? etfRows.length : issuanceRows.length

  return (
    <FundsPageLayout
      badge="صندوق‌های سهامی"
      accentColor="#00D4FF"
      title="صندوق‌های"
      highlight="سهامی"
      titleTail="کلاسیک"
      subtitle="پربازده‌ترین و پرریسک‌ترین دسته — سرمایه‌گذاری در سهام"
      loading={loading}
      startDate={startDate}
      endDate={endDate}
      startISO={startISO}
      endISO={endISO}
      setStartISO={setStartISO}
      setEndISO={setEndISO}
      floatAsset="/assets/Purple-planet.png"
      coverage={coverage}
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="flex flex-wrap gap-2 mb-6"
      >
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex flex-col items-start px-4 py-2 rounded-lg text-sm font-dana cursor-pointer transition-all duration-200 ${
              tab === item.id
                ? item.id === 'all'
                  ? 'border border-amber-400/45 bg-amber-400/15 text-amber-300'
                  : 'bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/40'
                : 'bg-surface/60 text-text-muted border border-neon-cyan/10 hover:border-neon-cyan/30 hover:text-text-primary'
            }`}
            style={{ fontWeight: 600 }}
          >
            <span className="flex items-center gap-1.5">
              {item.label}
              {!loading && <span className="text-xs opacity-70">({faNum(getTabCount(item.id))})</span>}
            </span>
            <span className="text-[0.65rem] opacity-50 mt-0.5" style={{ fontWeight: 400 }}>{item.badge}</span>
          </button>
        ))}
      </motion.div>

      {tab === 'all' && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-400/35 bg-amber-400/[0.08] px-4 py-3 text-amber-300">
          <span aria-hidden="true">⚠️</span>
          <p className="text-xs leading-6 sm:text-sm" style={{ fontWeight: 700 }}>صندوق‌های ETF و صدور/ابطالی سازوکار معامله متفاوتی دارند؛ برای مقایسه دقیق‌تر، نوع صندوق را هم در نظر بگیرید.</p>
        </div>
      )}

      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <FundSummary rows={rows} loading={loading} />
        <FundsTable
          key={tab}
          columns={columns}
          rows={rows}
          defaultSortKey="score"
          minWidth={tab === 'etf' ? 880 : 760}
          loading={loading}
          error={error}
          onRetry={() => setStartISO((d) => d)}
          emptyText="صندوقی یافت نشد."
          exportFileName={`equity-funds-${tab}`}
        />
      </motion.div>

      <p className="text-center text-text-muted text-xs font-dana mt-5 leading-relaxed" style={{ fontWeight: 600 }}>
        منابع: فیپیران، TSETMC و محاسبه رصد · آلفا = بازده صندوق منهای بازده شاخص کل در همان بازه · حباب NAV = اختلاف درصدی آخرین قیمت معامله و NAV ابطال · شاخص رصد امتیاز اختصاصی ۱۰ تا ۱۰۰ است.
      </p>
    </FundsPageLayout>
  )
}
