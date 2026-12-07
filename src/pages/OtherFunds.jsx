import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import FundsPageLayout from '../components/FundsPageLayout'
import FundsTable from '../components/FundsTable'
import { useRangeFunds } from '../hooks/useRangeFunds'
import { enrichFunds, FUND_TYPES, faNum, fmtSize, fmtPercent, fundIdentityKey } from '../lib/fipiran'
import FundSummary from '../components/FundSummary'

// انواعی که در منوهای اصلی نیستند
const OTHER_TYPE_IDS = [13, 16, 17, 18, 24, 25]
const TYPE_TABS = [
  { id: 'all', label: 'همه صندوق‌ها' },
  ...OTHER_TYPE_IDS.map((id) => ({ id, label: FUND_TYPES[id] })),
]

const columns = [
  {
    key: 'name',
    label: 'نام صندوق',
    align: 'start',
    render: (f) => (
      <div className="flex flex-col gap-0.5 min-w-[140px]">
        <span className="text-text-primary text-sm font-dana truncate" style={{ fontWeight: 900 }}>{f.name}</span>
        <span className="text-text-muted text-xs font-dana truncate" style={{ fontWeight: 600 }}>{f.manager}</span>
      </div>
    ),
  },
  {
    key: 'type',
    label: 'نوع',
    render: (f) => (
      <span className="px-2 py-0.5 rounded text-xs font-dana text-text-muted"
        style={{ fontWeight: 600, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}>
        {FUND_TYPES[f.type] || 'سایر'}
      </span>
    ),
  },
  {
    key: 'size',
    label: 'دارایی (میلیارد تومان)',
    sortVal: (f) => f.sizeRial,
    render: (f) => <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 700 }}>{fmtSize(f.sizeRial)}</span>,
  },
  {
    key: 'return',
    label: 'بازدهی بازه',
    sortVal: (f) => f.rangeReturn,
    render: (f) => {
      if (f.rangeReturn == null) return <span className="text-text-muted/40 text-xs">—</span>
      const color = f.rangeReturn >= 0 ? '#00FF9D' : '#FF3B6B'
      return <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 800, color }}>{fmtPercent(f.rangeReturn)}</span>
    },
  },
  {
    key: 'score',
    label: 'امتیاز رصد',
    sortVal: (f) => f.rasadScore,
    render: (f) => {
      const s = f.rasadScore ?? 0
      const color = s >= 70 ? '#00FF9D' : s >= 50 ? '#FBBF24' : '#FF3B6B'
      return <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 900, color }}>{faNum(s)}</span>
    },
  },
]

export default function OtherFunds() {
  const { funds, startDate, endDate, coverage, loading, error, startISO, endISO, setStartISO, setEndISO } = useRangeFunds()
  const [tab, setTab] = useState('all')

  const allRows = useMemo(() => {
    const filtered = funds.filter((f) => OTHER_TYPE_IDS.includes(f.type))
    return enrichFunds(filtered, endDate || endISO)
  }, [funds, endDate, endISO])
  const rows = tab === 'all' ? allRows : allRows.filter((fund) => fund.type === tab)
  const getTabCount = (id) => id === 'all' ? allRows.length : allRows.filter((fund) => fund.type === id).length
  const visibleTabs = loading ? TYPE_TABS : TYPE_TABS.filter((item) => item.id === 'all' || getTabCount(item.id) > 0)

  return (
    <FundsPageLayout
      badge="سایر صندوق‌ها"
      accentColor="#8A94A6"
      title="سایر"
      highlight="صندوق‌ها"
      subtitle="پروژه، خصوصی، نیکوکاری، املاک، تضمین اصل سرمایه و بازنشستگی"
      loading={loading}
      startDate={startDate}
      endDate={endDate}
      startISO={startISO}
      endISO={endISO}
      setStartISO={setStartISO}
      setEndISO={setEndISO}
      coverage={coverage}
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="mb-6 flex flex-wrap gap-2"
      >
        {visibleTabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-dana transition-all duration-200 ${
              tab === item.id
                ? 'border-slate-300/50 bg-slate-300/15 text-white'
                : 'border-white/10 bg-surface/60 text-text-muted hover:border-slate-300/30 hover:text-text-primary'
            }`}
            style={{ fontWeight: 700 }}
          >
            <span>{item.label}</span>
            {!loading && <span className="text-xs opacity-65">({faNum(getTabCount(item.id))})</span>}
          </button>
        ))}
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <FundSummary rows={rows} loading={loading} />
        <FundsTable
          key={tab}
          columns={columns}
          rows={rows}
          defaultSortKey="size"
          minWidth={720}
          loading={loading}
          error={error}
          onRetry={() => setStartISO((d) => d)}
          emptyText="صندوقی در این دسته یافت نشد."
          rowKey={(f) => fundIdentityKey(f)}
          exportFileName={`other-funds-${tab}`}
        />
      </motion.div>
    </FundsPageLayout>
  )
}
