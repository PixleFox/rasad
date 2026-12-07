import { useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import FundsPageLayout from '../components/FundsPageLayout'
import FundsTable from '../components/FundsTable'
import { useRankingData } from '../hooks/useRankingData'
import { computeManagers, faNum, monthsBeforeISO, todayISO } from '../lib/fipiran'
import { filterManagerFunds } from '../lib/managerFundFilter'

const validISODate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value || '') &&
  !Number.isNaN(new Date(`${value}T00:00:00`).getTime())

function FlowCell({ value }) {
  if (!Number.isFinite(value)) return <span className="text-text-muted/40 text-xs">—</span>
  const color = value > 0 ? '#00FF9D' : value < 0 ? '#FF3B6B' : '#8A94A6'
  const arrow = value > 0 ? '▲' : value < 0 ? '▼' : ''
  return (
    <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 700, color }}>
      {arrow} {faNum(Math.abs(Math.round(value)))}
    </span>
  )
}

function FlowPctCell({ value }) {
  if (!Number.isFinite(value)) return <span className="text-text-muted/40 text-xs">—</span>
  const color = value > 0 ? '#00FF9D' : value < 0 ? '#FF3B6B' : '#8A94A6'
  const arrow = value > 0 ? '▲' : value < 0 ? '▼' : ''
  return (
    <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 700, color }}>
      {arrow} {faNum(Math.abs(value).toFixed(1))}٪
    </span>
  )
}

function RankChangeCell({ value }) {
  if (value == null) return <span className="text-text-muted/40 text-xs">—</span>
  if (value === 0) return <span className="text-text-muted/50 text-sm" style={{ fontWeight: 700 }}>═</span>
  const up = value > 0
  return <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 900, color: up ? '#00FF9D' : '#FF3B6B' }}>{up ? '▲' : '▼'} {faNum(Math.abs(value))}</span>
}

export default function Managers() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const excludeMarketMaking = searchParams.get('excludeMarketMaking') === '1'
  const requestedEnd = searchParams.get('end')
  const initialEnd = validISODate(requestedEnd) ? requestedEnd : todayISO()
  const requestedStart = searchParams.get('start')
  const initialStart = validISODate(requestedStart) && requestedStart <= initialEnd
    ? requestedStart
    : monthsBeforeISO(initialEnd, 1)
  const {
    currentFunds,
    priorFunds,
    startDate,
    endDate,
    coverage,
    loading,
    rangePending,
    error,
    startISO,
    endISO,
    setStartISO: setRankingStartISO,
    setEndISO: setRankingEndISO,
  } = useRankingData({ startISO: initialStart, endISO: initialEnd, storedOnly: true, rankSnapshotOnly: true })

  const setStartISO = (value) => {
    setRankingStartISO(value)
    if (typeof value === 'function') return
    setSearchParams((params) => {
      params.set('start', value)
      params.set('end', endISO)
      return params
    }, { replace: true })
  }

  const setEndISO = (value) => {
    setRankingEndISO(value)
    if (typeof value === 'function') return
    setSearchParams((params) => {
      params.set('start', startISO)
      params.set('end', value)
      return params
    }, { replace: true })
  }

  const visibleCurrentFunds = useMemo(() => filterManagerFunds(currentFunds, excludeMarketMaking), [currentFunds, excludeMarketMaking])
  const visiblePriorFunds = useMemo(() => filterManagerFunds(priorFunds, excludeMarketMaking), [priorFunds, excludeMarketMaking])

  const rows = useMemo(() => {
    const current = computeManagers(visibleCurrentFunds, endDate || endISO)
    const prior = computeManagers(visiblePriorFunds, startDate || startISO)
    const priorRanks = new Map(prior.map((manager, index) => [manager.id, index + 1]))
    return current.map((manager, index) => {
      const rank = index + 1
      const priorRank = priorRanks.get(manager.id) ?? null
      return { ...manager, rank, priorRank, rankChange: priorRank == null ? null : priorRank - rank }
    })
  }, [visibleCurrentFunds, visiblePriorFunds, startDate, endDate, startISO, endISO])

  const columns = [
    {
      key: 'name',
      label: 'نام مدیر',
      align: 'start',
      render: (row) => (
        <a
          href={`/managers/${encodeURIComponent(row.core)}?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}${excludeMarketMaking ? '&excludeMarketMaking=1' : ''}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 hover:opacity-75 transition-opacity text-right"
        >
          <span className="text-neon-violet text-sm" style={{ fontWeight: 700 }}>↗</span>
          <span className="text-text-primary text-sm font-dana underline underline-offset-2 decoration-neon-violet/40" style={{ fontWeight: 900 }}>
            {row.name}
          </span>
        </a>
      ),
    },
    {
      key: 'aum',
      label: 'دارایی تحت مدیریت (هزار میلیارد تومان)',
      sortVal: (row) => row.aumTBT,
      render: (row) => (
        <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 700 }}>
          {Number.isFinite(row.aumTBT) ? faNum(row.aumTBT.toFixed(1)) : '—'}
        </span>
      ),
    },
    {
      key: 'priorRank',
      label: 'رتبه در آغاز بازه',
      sortVal: (row) => row.priorRank,
      render: (row) => <span className="text-text-primary text-sm font-dana tabular-nums">{row.priorRank == null ? '—' : faNum(row.priorRank)}</span>,
      exportValue: (row) => row.priorRank,
    },
    {
      key: 'rankChange',
      label: 'تغییر رتبه',
      sortVal: (row) => row.rankChange,
      render: (row) => <RankChangeCell value={row.rankChange} />,
      exportValue: (row) => row.rankChange,
    },
    {
      key: 'count',
      label: 'تعداد صندوق',
      sortVal: (row) => row.fundCount,
      render: (row) => (
        <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 700 }}>
          {faNum(row.fundCount)}
        </span>
      ),
    },
    {
      key: 'years',
      label: 'سابقه (سال)',
      sortVal: (row) => row.years,
      render: (row) =>
        row.years != null ? (
          <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 600 }}>
            {faNum(row.years.toFixed(1))}
          </span>
        ) : <span className="text-text-muted/40 text-xs">—</span>,
    },
    {
      key: 'flow',
      label: 'تغییرات دارایی (میلیارد تومان)',
      sortVal: (row) => row.flowBT,
      render: (row) => <FlowCell value={row.flowBT} />,
    },
    {
      key: 'flowPct',
      label: 'درصد تغییرات',
      sortVal: (row) => row.flowPct,
      render: (row) => <FlowPctCell value={row.flowPct} />,
    },
  ]

  return (
    <FundsPageLayout
      badge="مدیران صندوق‌ها"
      accentColor="#7C3AED"
      title="مدیران"
      highlight="صندوق‌ها"
      subtitle="رتبه‌بندی شرکت‌های مدیریت دارایی — برای مشاهده داشبورد هر مدیر روی نامش کلیک کنید"
      loading={loading}
      rangePending={rangePending}
      startDate={startDate}
      endDate={endDate}
      startISO={startISO}
      endISO={endISO}
      setStartISO={setStartISO}
      setEndISO={setEndISO}
      floatAsset="/assets/Purple-planet.png"
      coverage={coverage}
    >
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-neon-violet/30 bg-neon-violet/5 px-4 py-3 text-sm text-text-primary">
            <input
              type="checkbox"
              checked={excludeMarketMaking}
              onChange={(event) => {
                const checked = event.target.checked
                setSearchParams((params) => {
                  if (checked) params.set('excludeMarketMaking', '1')
                  else params.delete('excludeMarketMaking')
                  return params
                }, { replace: true })
              }}
              className="h-4 w-4 accent-violet-500"
            />
            <span>حذف صندوق‌های بازارگردانی</span>
          </label>
          <button onClick={() => navigate('/managers/rank-history')} className="rounded-xl border border-neon-violet/30 bg-neon-violet/10 px-4 py-2.5 text-xs text-neon-violet transition hover:bg-neon-violet/20 hover:text-white" style={{ fontWeight: 900 }}>
            مشاهده نمودار تغییر رتبه مدیران ←
          </button>
        </div>
        {excludeMarketMaking && (
          <p className="mb-4 text-xs text-text-muted leading-relaxed">
            دارایی، تعداد صندوق‌ها، تغییرات و رتبه مدیران در هر دو تاریخ بدون صندوق‌های بازارگردانی محاسبه شده‌اند.
          </p>
        )}
        {!loading && rows.length > 0 && (
          <div className="flex flex-wrap gap-4 mb-6">
            {[
              { label: 'شرکت‌های مدیریت دارایی', value: faNum(rows.length) },
              { label: 'مجموع دارایی (هزار میلیارد تومان)', value: faNum(rows.reduce((s, r) => s + r.aumTBT, 0).toFixed(1)) },
              { label: 'تعداد کل صندوق‌ها', value: faNum(visibleCurrentFunds.length) },
              { label: 'صندوق‌های دارای مدیر شناسایی‌شده', value: faNum(rows.reduce((s, r) => s + r.fundCount, 0)) },
            ].map((stat) => (
              <div
                key={stat.label}
                className="flex flex-col gap-0.5 px-4 py-3 rounded-xl border border-neon-violet/20 bg-neon-violet/5"
              >
                <span className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>{stat.label}</span>
                <span className="text-neon-violet text-xl font-dana tabular-nums" style={{ fontWeight: 900 }}>{stat.value}</span>
              </div>
            ))}
          </div>
        )}

        <FundsTable
          columns={columns}
          rows={rows}
          defaultSortKey="aum"
          minWidth={860}
          loading={loading}
          error={error}
          onRetry={() => setStartISO((d) => d)}
          emptyText="داده‌ای یافت نشد."
          goodSortKeys={['aum', 'rankChange', 'count', 'years', 'flow', 'flowPct']}
          rowKey={(row) => row.id}
        />
      </motion.div>

      <p className="text-center text-text-muted text-xs font-dana mt-5 leading-relaxed" style={{ fontWeight: 600 }}>
        منابع: فیپیران، TSETMC و محاسبه رصد · برندهای یکسان با انواع مختلف نهاد در یک گروه ادغام شده‌اند · سابقه از تاریخ تأسیس اولین صندوق
      </p>
    </FundsPageLayout>
  )
}
