import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ArrowLeft, Radio, TrendingDown, TrendingUp } from 'lucide-react'
import {
  aggregateByCategory,
  estimateFundFlowRial,
  faNum,
  fetchRangeReturns,
  fundIdentityKey,
  fundPagePath,
  monthsBeforeISO,
  todayISO,
  toJalali,
} from '../lib/fipiran'

const flowBT = (fund) => {
  const value = estimateFundFlowRial(fund)
  return Number.isFinite(value) ? value / 1e10 : null
}

const signedFlow = (value) => {
  if (!Number.isFinite(value)) return '—'
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${faNum(Math.abs(Math.round(value)))}`
}

function Metric({ icon: Icon, label, value, tone = 'cyan', suffix = 'میلیارد تومان' }) {
  const palette = {
    cyan: 'text-neon-cyan bg-neon-cyan/10 border-neon-cyan/18',
    green: 'text-neon-green bg-neon-green/10 border-neon-green/20',
    red: 'text-[#FF6B8F] bg-[#FF3B6B]/10 border-[#FF3B6B]/20',
  }
  return (
    <div className="rounded-lg border border-white/8 bg-white/[0.025] p-4">
      <div className="flex items-center gap-2 text-[0.68rem] text-text-muted" style={{ fontWeight: 700 }}>
        <span className={`grid h-8 w-8 place-items-center rounded-lg border ${palette[tone] || palette.cyan}`}>
          <Icon size={16} />
        </span>
        {label}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <strong className={`text-2xl tabular-nums ${tone === 'green' ? 'text-neon-green' : tone === 'red' ? 'text-[#FF6B8F]' : 'text-white'}`}>
          {value}
        </strong>
        <span className="text-[0.68rem] text-text-muted">{suffix}</span>
      </div>
    </div>
  )
}

function LoadingBlock() {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {[0, 1, 2].map((item) => (
        <div key={item} className="h-28 animate-pulse rounded-lg border border-white/8 bg-white/[0.035]" />
      ))}
    </div>
  )
}

export default function MarketPulse() {
  const [state, setState] = useState({ phase: 'loading', data: null })

  useEffect(() => {
    let alive = true
    const run = async () => {
      const endISO = todayISO()
      const startISO = monthsBeforeISO(endISO, 1)
      const [snap, flowHistory] = await Promise.all([
        fetchRangeReturns(startISO, endISO),
        fetch(`/api/funds/category-flow-history?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}`, { cache: 'no-store' })
          .then((response) => response.ok ? response.json() : null)
          .catch(() => null),
      ])
      const funds = snap.funds.filter((fund) => !fund.isCharity)
      const rangeAggregate = aggregateByCategory(funds)
      const categoryTotals = new Map((flowHistory?.categories || []).map((item) => [item.label, item.total]))
      const rows = rangeAggregate.rows.map((row) => ({
        ...row,
        netFlow: Number.isFinite(categoryTotals.get(row.label)) ? categoryTotals.get(row.label) : null,
      }))
      const aggregate = categoryTotals.size ? {
        ...rangeAggregate,
        rows,
        total: {
          ...rangeAggregate.total,
          netFlow: rows.reduce((sum, row) => sum + (Number.isFinite(row.netFlow) ? row.netFlow : 0), 0),
        },
      } : rangeAggregate
      const flowFunds = funds
        .map((fund) => ({ ...fund, flowBT: flowBT(fund) }))
        .filter((fund) => Number.isFinite(fund.flowBT))

      const inflow = flowFunds.reduce((sum, fund) => fund.flowBT > 0 ? sum + fund.flowBT : sum, 0)
      const outflow = flowFunds.reduce((sum, fund) => fund.flowBT < 0 ? sum + Math.abs(fund.flowBT) : sum, 0)
      const topFunds = [...flowFunds].filter((fund) => fund.flowBT > 0).sort((a, b) => b.flowBT - a.flowBT).slice(0, 4)
      const hotCategories = [...aggregate.rows]
        .filter((row) => Number.isFinite(row.netFlow) && row.count > 0)
        .sort((a, b) => b.netFlow - a.netFlow)
        .slice(0, 4)

      if (alive) {
        setState({
          phase: 'ready',
          data: {
            startDate: snap.startDate,
            endDate: snap.endDate,
            netFlow: aggregate.total.netFlow,
            inflow,
            outflow,
            coveredFunds: flowFunds.length,
            hotCategories,
            topFunds,
          },
        })
      }
    }

    run().catch(() => {
      if (alive) setState({ phase: 'error', data: null })
    })

    return () => { alive = false }
  }, [])

  const statusText = useMemo(() => {
    if (state.phase === 'error') return 'داده جریان پول فعلاً در دسترس نیست'
    if (!state.data) return 'در حال دریافت داده‌های جریان پول'
    return `برآورد یک‌ماهه · ${toJalali(state.data.startDate)} تا ${toJalali(state.data.endDate)}`
  }, [state.data, state.phase])

  return (
    <section className="relative px-4 py-10 sm:py-12" dir="rtl">
      <div className="mx-auto max-w-7xl">
        <div className="overflow-hidden rounded-lg border border-neon-cyan/14 bg-[#07101D]/88 shadow-[0_24px_70px_rgba(0,0,0,0.22)]">
          <div className="grid gap-0 lg:grid-cols-[0.95fr_1.35fr]">
            <div className="border-b border-neon-cyan/10 p-5 sm:p-6 lg:border-b-0 lg:border-l">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-neon-green/25 bg-neon-green/8 px-3 py-1.5 text-xs text-neon-green" style={{ fontWeight: 800 }}>
                <Radio size={14} className="animate-pulse" />
                نبض جریان پول
              </div>
              <h2 className="text-2xl leading-tight text-white sm:text-3xl" style={{ fontWeight: 900 }}>
                بازار صندوق‌ها امروز از کجا نفس می‌کشد؟
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-7 text-text-muted" style={{ fontWeight: 600 }}>
                این نما خلاصه‌ای از جریان پول برآوردی رصد است؛ برای رصد لحظه‌ای تابلو، وارد صفحه جریان پول زنده شوید.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Link
                  to="/live-flow"
                  className="inline-flex h-11 items-center gap-2 rounded-lg bg-neon-green px-4 text-sm text-space transition hover:bg-white"
                  style={{ fontWeight: 900 }}
                >
                  دیدن جریان پول زنده <ArrowLeft size={16} />
                </Link>
                <span className="text-xs text-text-muted" style={{ fontWeight: 700 }}>{statusText}</span>
              </div>
            </div>

            <div className="p-5 sm:p-6">
              {state.phase === 'loading' && <LoadingBlock />}
              {state.phase === 'error' && (
                <div className="rounded-lg border border-[#FF3B6B]/20 bg-[#FF3B6B]/8 p-5 text-sm leading-7 text-[#FFB3C4]">
                  الان داده جریان پول در دسترس نیست. صفحه اصلی بدون عدد ساختگی نمایش داده می‌شود.
                </div>
              )}
              {state.phase === 'ready' && state.data && (
                <div className="space-y-5">
                  <div className="grid gap-3 md:grid-cols-3">
                    <Metric icon={Activity} label="خالص جریان پول" value={signedFlow(state.data.netFlow)} tone={state.data.netFlow >= 0 ? 'green' : 'red'} />
                    <Metric icon={TrendingUp} label="ورود پول" value={signedFlow(state.data.inflow)} tone="green" />
                    <Metric icon={TrendingDown} label="خروج پول" value={signedFlow(state.data.outflow)} tone="red" />
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <h3 className="text-sm text-white" style={{ fontWeight: 900 }}>دسته‌های داغ</h3>
                        <span className="text-[0.68rem] text-text-muted">{faNum(state.data.coveredFunds)} صندوق پوشش‌دار</span>
                      </div>
                      <div className="space-y-2">
                        {state.data.hotCategories.map((row) => (
                          <div key={row.label} className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.025] px-3 py-2">
                            <span className="text-xs text-text-primary" style={{ fontWeight: 800 }}>{row.label}</span>
                            <span className={`text-xs tabular-nums ${row.netFlow >= 0 ? 'text-neon-green' : 'text-[#FF6B8F]'}`} style={{ fontWeight: 900 }}>
                              {signedFlow(row.netFlow)} میلیارد
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <h3 className="text-sm text-white" style={{ fontWeight: 900 }}>بیشترین جذب پول</h3>
                        <Link to="/ranking" className="text-[0.68rem] text-neon-cyan hover:text-white" style={{ fontWeight: 800 }}>رتبه‌بندی کامل</Link>
                      </div>
                      <div className="space-y-2">
                        {state.data.topFunds.map((fund) => (
                          <Link
                            key={fundIdentityKey(fund)}
                            to={fundPagePath(fund)}
                            state={{ fund }}
                            className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.025] px-3 py-2 transition hover:bg-neon-cyan/[0.06]"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-xs text-text-primary" style={{ fontWeight: 850 }}>{fund.name}</span>
                              <span className="mt-0.5 block text-[0.65rem] text-text-muted">{fund.symbol || fund.manager || 'صندوق سرمایه‌گذاری'}</span>
                            </span>
                            <span className="shrink-0 text-xs tabular-nums text-neon-green" style={{ fontWeight: 900 }}>
                              {signedFlow(fund.flowBT)} میلیارد
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
