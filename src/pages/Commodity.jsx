import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import FundsPageLayout from '../components/FundsPageLayout'
import FundsTable from '../components/FundsTable'
import { otherFundsColumns } from '../components/fundColumns'
import { useRangeFunds } from '../hooks/useRangeFunds'
import { enrichFunds, faNum } from '../lib/fipiran'
import FundSummary from '../components/FundSummary'
import { useMarketBubbles } from '../hooks/useMarketBubbles'
import { useGoldPortfolioMetrics } from '../hooks/useGoldPortfolioMetrics'
import { commoditySubtype } from '../lib/commodity'

const TABS = [
  { id: 'all', label: 'همه صندوق‌ها', badge: 'تمام صندوق‌های کالایی' },
  { id: 'gold', label: 'طلا', badge: 'طلا، سکه و پشتوانه طلا' },
  { id: 'silver', label: 'نقره', badge: 'صندوق‌های مبتنی بر نقره' },
  { id: 'saffron', label: 'زعفران', badge: 'صندوق‌های مبتنی بر زعفران' },
  { id: 'energy', label: 'انرژی', badge: 'نفت، برق، گاز و انرژی' },
]

const commodityColumns = otherFundsColumns.filter((column) => column.key !== 'risk')

const allocationColumn = (key, label) => ({
  key,
  label,
  sortVal: (fund) => fund[key],
  exportValue: (fund) => fund[key],
  render: (fund) => {
    if (fund.goldPortfolioLoading) return <span className="text-text-muted/40 text-xs animate-pulse">...</span>
    const value = fund[key]
    if (value == null) return <span className="text-text-muted/40 text-xs" title={fund.goldPortfolioStatusDetail || 'گزارش قابل‌استفاده کدال موجود نیست'}>—</span>
    const title = `صورت وضعیت پورتفوی منتهی به ${fund.goldPortfolioReportDate || '—'}${fund.goldPortfolioStatusDetail ? ` · ${fund.goldPortfolioStatusDetail}` : ''}`
    return <span className="text-sm font-dana tabular-nums text-amber-200" style={{ fontWeight: 800 }} title={title}>{faNum(value.toFixed(2))}٪</span>
  },
})

const derivedBubbleColumn = (key, label, titleForFund) => ({
  key,
  label,
  sortVal: (fund) => fund[key],
  exportValue: (fund) => fund[key],
  render: (fund) => {
    if (fund.goldPortfolioLoading) return <span className="text-text-muted/40 text-xs animate-pulse">...</span>
    const value = fund[key]
    if (value == null) return <span className="text-text-muted/40 text-xs">—</span>
    const color = Math.abs(value) < 0.1 ? '#8A94A6' : value > 0 ? '#FF3B6B' : '#00D4FF'
    return (
      <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 800, color }} title={titleForFund(fund)}>
        {(value >= 0 ? '+' : '') + faNum(value.toFixed(2)) + '٪'}
      </span>
    )
  },
})

const intrinsicBubbleColumn = derivedBubbleColumn(
  'intrinsicBubble',
  'حباب ذاتی',
  (fund) => `حباب ذاتی = سهم شمش × حباب شمش + سهم سکه × حباب سکه · حباب شمش: ${faNum(fund.goldBarUnderlyingBubble?.toFixed(2))}٪ · حباب سکه: ${faNum(fund.goldCoinUnderlyingBubble?.toFixed(2))}٪`,
)

const totalBubbleColumn = derivedBubbleColumn(
  'totalGoldBubble',
  'حباب کل',
  (fund) => `حباب کل = حباب NAV (${faNum(fund.marketBubble?.toFixed(2))}٪) + حباب ذاتی (${faNum(fund.intrinsicBubble?.toFixed(2))}٪)`,
)

const goldColumns = commodityColumns.flatMap((column) => column.key === 'bubble'
  ? [
      allocationColumn('goldBarAssetPct', 'درصد شمش'),
      allocationColumn('goldCoinAssetPct', 'درصد سکه'),
      column,
      intrinsicBubbleColumn,
      totalBubbleColumn,
    ]
  : [column])

export default function Commodity() {
  const { funds, startDate, endDate, coverage, loading, error, startISO, endISO, setStartISO, setEndISO } = useRangeFunds()
  const [tab, setTab] = useState('gold')

  const allRows = useMemo(() => {
    const commodityFunds = funds.filter((fund) => fund.type === 5 && !fund.isCharity)
    return enrichFunds(commodityFunds, endDate || endISO)
  }, [funds, endDate, endISO])
  const groups = useMemo(() => {
    const next = Object.fromEntries(TABS.filter((item) => item.id !== 'all').map((item) => [item.id, []]))
    allRows.forEach((fund) => {
      next[commoditySubtype(fund)].push(fund)
    })
    return { all: allRows, ...next }
  }, [allRows])
  const marketRows = useMarketBubbles(groups[tab] || [])
  const rows = useGoldPortfolioMetrics(marketRows, tab === 'gold')
  const getTabCount = (id) => groups[id]?.length ?? 0

  return (
    <FundsPageLayout
      badge="صندوق‌های کالایی"
      accentColor="#FBBF24"
      title="صندوق‌های"
      highlight="کالایی"
      subtitle="سرمایه‌گذاری در طلا، نقره، زعفران، انرژی و سایر کالاها"
      loading={loading}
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
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex flex-col items-start px-4 py-2 rounded-lg text-sm font-dana cursor-pointer transition-all duration-200 ${
              tab === item.id
                ? 'bg-amber-400/15 text-amber-300 border border-amber-300/40'
                : 'bg-surface/60 text-text-muted border border-neon-cyan/10 hover:border-amber-300/30 hover:text-text-primary'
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
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-amber-300/30 bg-amber-300/[0.08] px-4 py-3 text-amber-200">
          <span aria-hidden="true" className="text-lg">⚠</span>
          <p className="text-xs leading-6 sm:text-sm" style={{ fontWeight: 700 }}>
            صندوق‌های کالایی پشتوانه‌های متفاوتی دارند و بازده آن‌ها همیشه مستقیماً قابل مقایسه نیست؛ برای مقایسه دقیق‌تر، نوع کالا را هم در نظر بگیرید.
          </p>
        </div>
      )}

      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <FundSummary rows={rows} loading={loading} />
        <FundsTable
          key={tab}
          columns={tab === 'gold' ? goldColumns : commodityColumns}
          rows={rows}
          defaultSortKey="score"
          minWidth={tab === 'gold' ? 1380 : 860}
          loading={loading}
          error={error}
          onRetry={() => setStartISO((date) => date)}
          emptyText="صندوقی در این دسته یافت نشد."
          exportFileName={`commodity-funds-${tab}`}
        />
      </motion.div>

      <div className="mt-8 mb-5 flex flex-col gap-3 rounded-2xl border border-amber-300/25 bg-amber-300/[0.08] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm text-white" style={{ fontWeight: 900 }}>بهترین صندوق های طلا در بورس کدام‌اند؟</h2>
          <p className="mt-1 text-xs leading-6 text-text-muted">راهنمای انتخاب با مقایسه بازده، حباب، نقدشوندگی، اندازه و ترکیب دارایی.</p>
        </div>
        <Link to="/blog/best-gold-funds-in-stock-market/" className="shrink-0 rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-2.5 text-center text-xs text-amber-200 hover:bg-amber-300/15" style={{ fontWeight: 850 }}>
          راهنمای انتخاب بهترین صندوق طلا
        </Link>
      </div>

      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-orange-300/20 bg-orange-300/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm text-white" style={{ fontWeight: 900 }}>صندوق مس چیست و چه زمانی در ایران عرضه می‌شود؟</h2>
          <p className="mt-1 text-xs leading-6 text-text-muted">راهنمای صندوق کالایی مس و تفاوت آن با صندوق بخشی مسگون.</p>
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <Link to="/blog/copper-fund-iran/" className="rounded-xl border border-orange-300/30 bg-orange-300/10 px-4 py-2.5 text-center text-xs text-orange-200 hover:bg-orange-300/15" style={{ fontWeight: 850 }}>
            راهنمای صندوق مس ایران
          </Link>
          <Link to="/blog/global-copper-funds-etfs/" className="rounded-xl border border-orange-300/30 bg-orange-300/10 px-4 py-2.5 text-center text-xs text-orange-200 hover:bg-orange-300/15" style={{ fontWeight: 850 }}>
            صندوق‌های مس جهان
          </Link>
        </div>
      </div>

      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/[0.07] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm text-white" style={{ fontWeight: 900 }}>حباب صندوق طلا امروز را دقیق‌تر مقایسه کنید</h2>
          <p className="mt-1 text-xs leading-6 text-text-muted">جدول اختصاصی حباب NAV، حباب ذاتی شمش و سکه و حباب کل، همراه با تاریخ واقعی هر منبع.</p>
        </div>
        <Link to="/blog/multi-commodity-investment-fund/" className="text-xs text-amber-200 hover:underline">صندوق سرمایه‌گذاری چند کالایی</Link>
        <Link to="/gold-fund-bubble/" className="shrink-0 rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-2.5 text-center text-xs text-amber-200 hover:bg-amber-300/15" style={{ fontWeight: 850 }}>
          جدول حباب صندوق‌های طلا امروز
        </Link>
      </div>

      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-slate-300/20 bg-slate-300/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="text-sm text-white" style={{ fontWeight: 900 }}>حباب صندوق‌های نقره را مقایسه کنید</h2><p className="mt-1 text-xs leading-6 text-text-muted">حباب NAV، حباب ذاتی شمش نقره، حباب کل و ترکیب آخرین پورتفوی کدال.</p></div>
        <Link to="/silver-fund-bubble/" className="shrink-0 rounded-xl border border-slate-300/30 bg-slate-300/10 px-4 py-2.5 text-center text-xs text-slate-200 hover:bg-slate-300/15" style={{ fontWeight: 850 }}>جدول حباب صندوق‌های نقره</Link>
      </div>

      <p className="text-center text-text-muted text-xs font-dana mt-5 leading-relaxed" style={{ fontWeight: 600 }}>
        منابع: فیپیران، TSETMC، کدال، داده بازار طلا و محاسبه رصد · حباب NAV اختلاف قیمت معامله و NAV ابطال است؛ حباب ذاتی میانگین وزنی حباب شمش و سکه بر اساس ترکیب واقعی پورتفو است؛ حباب کل جمع این دو است.
      </p>
    </FundsPageLayout>
  )
}
