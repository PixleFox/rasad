import { motion } from 'framer-motion'
import { Activity, ArrowDownRight, ArrowUpRight } from 'lucide-react'

export default function CategoryFlowChart({ categories, summary, formatNumber, dataNote, coverageNote, compactHome = false, instant = false, maxBarHeight = 125 }) {
  if (!categories.length) return null
  const maxValue = Math.max(...categories.flatMap((item) => [item.inflow, item.outflow]), 1)
  const barHeight = (value) => value > 0 ? `${(value / maxValue) * maxBarHeight}px` : '0px'
  const describeNet = (item) => `${item.label}؛ ${item.net < 0 ? 'خروج خالص' : item.net > 0 ? 'ورود خالص' : 'خالص صفر'} ${formatNumber(Math.abs(item.net))} میلیارد تومان`
  const topNet = compactHome ? [...categories].sort((a, b) => Math.abs(b.net) - Math.abs(a.net)).slice(0, 3) : []
  const netTone = summary.net > 0 ? '#00FF9D' : summary.net < 0 ? '#FF5B7F' : '#94A3B8'

  return (
    <motion.section
      initial={instant ? false : { opacity: 0, y: 14 }}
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
              <p className="mt-1 text-[0.68rem] text-text-muted sm:text-xs">خالص خرید حقیقی ETFها · میلیارد تومان</p>
              {dataNote && <p className="mt-1 text-xs text-text-muted">{dataNote}</p>}
              {coverageNote && <p className="mt-1 text-xs text-text-muted">{coverageNote}</p>}
            </div>
          </div>
        </div>

        <div className="grid w-full grid-cols-3 gap-1.5 sm:w-auto sm:gap-2">
          <div className="min-w-0 rounded-xl border border-neon-green/15 bg-neon-green/[0.06] px-2 py-2 sm:min-w-[105px] sm:px-3">
            <span className="flex items-center gap-1 text-[0.62rem] text-text-muted"><ArrowUpRight size={13} className="text-neon-green" />کل ورود</span>
            <strong className="mt-1 block text-sm tabular-nums text-neon-green"><bdi dir="ltr">+{formatNumber(summary.inflow)}</bdi></strong>
          </div>
          <div className="min-w-0 rounded-xl border border-[#FF5B7F]/15 bg-[#FF5B7F]/[0.06] px-2 py-2 sm:min-w-[105px] sm:px-3">
            <span className="flex items-center gap-1 text-[0.62rem] text-text-muted"><ArrowDownRight size={13} className="text-[#FF5B7F]" />کل خروج</span>
            <strong className="mt-1 block text-sm tabular-nums text-[#FF5B7F]"><bdi dir="ltr">−{formatNumber(summary.outflow)}</bdi></strong>
          </div>
          <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.035] px-2 py-2 sm:min-w-[112px] sm:px-3">
            <span className="text-[0.62rem] text-text-muted">برآیند کل</span>
            <strong className="mt-1 block text-sm tabular-nums" style={{ color: netTone }}>
              <bdi dir="ltr">{summary.net > 0 ? '+' : summary.net < 0 ? '−' : ''}{formatNumber(Math.abs(summary.net))}</bdi>
            </strong>
          </div>
        </div>
      </div>

      <div className="hidden px-4 pb-4 pt-4 lg:block lg:px-5">
        <div className="grid h-[375px] w-full gap-1.5 lg:gap-2.5" style={{ gridTemplateColumns: `repeat(${categories.length}, minmax(0, 1fr))` }}>
          {categories.map((item, index) => {
            const tone = item.net > 0 ? '#00FF9D' : item.net < 0 ? '#FF5B7F' : '#94A3B8'
            return (
              <div key={item.type} className="grid min-w-0 grid-rows-[150px_1px_150px_74px] text-center">
                <div className="relative flex items-end justify-center">
                  {item.inflow > 0 && (
                    <motion.div
                      initial={instant ? false : { height: 0 }}
                      animate={{ height: barHeight(item.inflow) }}
                      transition={{ duration: 0.7, delay: index * 0.05, ease: 'easeOut' }}
                      className="relative w-7 rounded-t-lg border-x border-t border-neon-green/30 bg-gradient-to-t from-neon-green/45 to-neon-green shadow-[0_-8px_25px_rgba(0,255,157,.13)] md:w-9 lg:w-10 lg:rounded-t-xl"
                      title={`${item.label}: ورود ${formatNumber(item.inflow)} میلیارد تومان`}
                    >
                    </motion.div>
                  )}
                  {item.inflow > 0 && <span className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded bg-[#0b111c] px-0.5 text-xs font-bold leading-4 tabular-nums" style={{ bottom: `calc(${barHeight(item.inflow)} + 4px)`, color: '#8dffc5' }}><bdi dir="ltr">+{formatNumber(item.inflow)}</bdi></span>}
                </div>
                <div className="relative bg-white/20"><span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70 ring-4 ring-white/[0.05]" /></div>
                <div className="relative flex items-start justify-center">
                  {item.outflow > 0 && (
                    <motion.div
                      initial={instant ? false : { height: 0 }}
                      animate={{ height: barHeight(item.outflow) }}
                      transition={{ duration: 0.7, delay: index * 0.05 + 0.08, ease: 'easeOut' }}
                      className="relative w-7 rounded-b-lg border-x border-b border-[#FF5B7F]/30 bg-gradient-to-b from-[#FF5B7F] to-[#FF5B7F]/45 shadow-[0_8px_25px_rgba(255,91,127,.13)] md:w-9 lg:w-10 lg:rounded-b-xl"
                      title={`${item.label}: خروج ${formatNumber(item.outflow)} میلیارد تومان`}
                    >
                    </motion.div>
                  )}
                  {item.outflow > 0 && <span className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded bg-[#0b111c] px-0.5 text-xs font-bold leading-4 tabular-nums" style={{ top: `calc(${barHeight(item.outflow)} + 4px)`, color: '#ff9bb2' }}><bdi dir="ltr">−{formatNumber(item.outflow)}</bdi></span>}
                </div>
                <div className="pt-2">
                  <div
                    className="relative flex h-[64px] min-w-0 flex-col items-center justify-center border-l border-white/[0.055] bg-white/[0.018] px-1.5"
                    title={describeNet(item)}
                  >
                    <span className="absolute inset-x-2 top-0 h-[2px] rounded-full" style={{ background: tone, boxShadow: `0 0 10px ${tone}55` }} />
                    <div className="line-clamp-2 text-[0.56rem] leading-4 text-text-primary md:text-[0.6rem] lg:text-[0.66rem]" style={{ fontWeight: 850 }}>{item.label}</div>
                    <div className="mt-1 flex items-baseline justify-center gap-1 tabular-nums" style={{ color: tone }}>
                      <span className="text-[0.46rem] opacity-60">خالص</span>
                      <strong className="text-xs" style={{ fontWeight: 950 }}><span className="sr-only">{describeNet(item)}</span><bdi aria-hidden="true" dir="ltr">{item.net > 0 ? '+' : item.net < 0 ? '−' : ''}{formatNumber(Math.abs(item.net))}</bdi></strong>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {compactHome && (
        <div className="rasad-home-flow-brief px-4 pb-4 pt-3">
          <p className="mb-1 text-xs font-bold text-white">سه دسته با بیشترین ورود یا خروج خالص</p>
          <ul aria-label="سه دسته با بیشترین ورود یا خروج خالص">
            {topNet.map((item) => (
              <li key={item.type} className="flex items-center justify-between gap-2 py-2 text-xs text-text-primary">
                <span>{item.label}</span>
                <span className={item.net < 0 ? 'text-neon-pink' : item.net > 0 ? 'text-neon-green' : 'text-text-primary'}><span className="sr-only">{describeNet(item)}</span><bdi aria-hidden="true" dir="ltr">{item.net > 0 ? '+' : item.net < 0 ? '−' : ''}{formatNumber(Math.abs(item.net))}</bdi></span>
              </li>
            ))}
          </ul>
          <details className="mt-2 rounded-xl border border-white/10">
            <summary>نمایش همهٔ دسته‌ها</summary>
            <ul className="px-3 pb-3" aria-label="ورود و خروج همهٔ دسته‌ها">
              {categories.map((item) => (
                <li key={item.type} className="space-y-1 py-2 text-xs text-text-primary">
                  <p className="font-bold">{item.label}</p>
                  <div className="flex items-center gap-2">
                    <span className="w-9">ورود</span><span aria-hidden="true" className="h-3 flex-1 overflow-hidden rounded bg-white/10"><span className="block h-full rounded bg-neon-green" style={{ width: `${item.inflow / maxValue * 100}%` }} /></span>
                    <bdi className="w-16 shrink-0 text-left" dir="ltr">+{formatNumber(item.inflow)}</bdi>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-9">خروج</span><span aria-hidden="true" className="h-3 flex-1 overflow-hidden rounded bg-white/10"><span className="block h-full rounded bg-neon-pink" style={{ width: `${item.outflow / maxValue * 100}%` }} /></span>
                    <bdi className="w-16 shrink-0 text-left" dir="ltr">−{formatNumber(item.outflow)}</bdi>
                  </div>
                  <p>خالص <bdi dir="ltr">{item.net > 0 ? '+' : item.net < 0 ? '−' : ''}{formatNumber(Math.abs(item.net))}</bdi></p>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
      <div className={`grid gap-2 p-4 sm:grid-cols-2 lg:hidden ${compactHome ? 'rasad-home-flow-original' : ''}`}>
        {categories.map((item, index) => {
          const tone = item.net > 0 ? '#00FF9D' : item.net < 0 ? '#FF5B7F' : '#94A3B8'
          return (
            <div key={item.type} className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-xs text-white" style={{ fontWeight: 850 }}>{item.label}</span>
                <span className="text-[0.65rem] tabular-nums" style={{ color: tone, fontWeight: 900 }}><span className="sr-only">{describeNet(item)}</span><span aria-hidden="true">خالص </span><bdi aria-hidden="true" dir="ltr">{item.net > 0 ? '+' : item.net < 0 ? '−' : ''}{formatNumber(Math.abs(item.net))}</bdi></span>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2"><span className="w-9 text-[0.58rem] text-neon-green">ورود</span><div className="h-5 flex-1 overflow-hidden rounded-md bg-white/[0.04]"><motion.div initial={instant ? false : { width: 0 }} animate={{ width: `${item.inflow > 0 ? item.inflow / maxValue * 100 : 0}%` }} transition={{ duration: .65, delay: index * .04 }} className="flex h-full min-w-0 items-center justify-end rounded-md bg-gradient-to-r from-neon-green/35 to-neon-green" style={{ fontWeight: 900 }}></motion.div></div><bdi dir="ltr" className="w-16 shrink-0 text-right text-xs font-bold tabular-nums text-neon-green">{item.inflow > 0 ? `+${formatNumber(item.inflow)}` : '—'}</bdi></div>
                <div className="flex items-center gap-2"><span className="w-9 text-[0.58rem] text-[#FF5B7F]">خروج</span><div className="h-5 flex-1 overflow-hidden rounded-md bg-white/[0.04]"><motion.div initial={instant ? false : { width: 0 }} animate={{ width: `${item.outflow > 0 ? item.outflow / maxValue * 100 : 0}%` }} transition={{ duration: .65, delay: index * .04 + .05 }} className="flex h-full min-w-0 items-center justify-end rounded-md bg-gradient-to-r from-[#FF5B7F]/35 to-[#FF5B7F]" style={{ fontWeight: 900 }}></motion.div></div><bdi dir="ltr" className="w-16 shrink-0 text-right text-xs font-bold tabular-nums text-[#ff9bb2]">{item.outflow > 0 ? `−${formatNumber(item.outflow)}` : '—'}</bdi></div>
              </div>
            </div>
          )
        })}
      </div>

      {compactHome && (
        <details className="mx-4 mb-4 rounded-xl border border-white/10 px-3 py-2 text-xs text-text-primary">
          <summary className="cursor-pointer font-bold">روش محاسبهٔ جریان پول</summary>
          <p className="mt-2 leading-6 text-[#A4B7CC]">
            منبع: TSETMC. ورود و خروج، جمع جداگانهٔ خالص‌های مثبت و منفی صندوق‌هاست، نه ارزش کل خرید و فروش. نمادهای بدون داده در جمع نیستند.
          </p>
        </details>
      )}
      {!compactHome && <div className={`flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[0.06] px-5 py-3 text-[0.65rem] text-text-muted sm:px-6 ${compactHome ? 'rasad-home-flow-original' : ''}`}>
        <span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-neon-green" />بالای خط: ورود پول</span>
        <span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#FF5B7F]" />پایین خط: خروج پول</span>
        <span className="mr-auto">اعداد بر مبنای داده‌های زنده TSETMC</span>
      </div>}
    </motion.section>
  )
}
