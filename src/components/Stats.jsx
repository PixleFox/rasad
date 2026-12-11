import { motion, useInView } from 'framer-motion'
import { useRef, useEffect, useState } from 'react'
import { ASAMID_REG_NO } from '../lib/fixedIncomeAuditFacts'
import { computeManagers, fetchFundCompare, todayISO, toJalali } from '../lib/fipiran'

function useCounter(target, duration = 2000, inView = false) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!inView) return
    let start = 0
    const step = target / (duration / 16)
    const timer = setInterval(() => {
      start += step
      if (start >= target) {
        setCount(target)
        clearInterval(timer)
      } else {
        setCount(Math.floor(start))
      }
    }, 16)
    return () => clearInterval(timer)
  }, [inView, target, duration])
  return count
}

const stats = [
  { value: 347, suffix: '', label: 'صندوق در کل فهرست', color: '#00D4FF', icon: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
        d="M2.25 18.75a60.07 60.07 0 0115.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 013 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 01-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 01-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 003 15h-.75" />
    </svg>
  )},
  { value: 890, suffix: ' همت', label: 'دارایی تحت مدیریت', color: '#00D4FF', icon: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
        d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33" />
    </svg>
  )},
  { value: 141, suffix: '', label: 'شرکت مدیریت دارایی', color: '#00D4FF', icon: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
        d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
    </svg>
  )},
]

function StatCard({ stat, inView, liveValue, loading, error }) {
  const effectiveValue = liveValue ?? 0
  const count = useCounter(effectiveValue, 1800, inView && !loading)
  const displayValue = inView ? count : effectiveValue

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      whileInView={{ opacity: 1, scale: 1 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5 }}
      className="group relative overflow-hidden rounded-2xl border border-neon-cyan/15 bg-surface/65 p-5 backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:border-neon-cyan/35 sm:p-6"
    >
      <div
        className="absolute inset-0 rounded-2xl opacity-[0.035] transition-opacity duration-300 group-hover:opacity-[0.07]"
        style={{ background: `radial-gradient(circle at center, ${stat.color}, transparent 70%)` }}
      />

      <div className="relative z-10 flex items-center gap-4 text-right">
        <div
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
          style={{ color: stat.color, background: `${stat.color}15`, boxShadow: `0 0 0 1px ${stat.color}30` }}
        >
          {stat.icon}
        </div>

        <div className="min-w-0">
          <div
            className="font-dana text-2xl tabular-nums text-neon-cyan sm:text-3xl"
            style={{ fontWeight: 900, textShadow: '0 0 18px rgba(0,212,255,0.34)' }}
          >
            {loading
              ? <span className="block h-8 w-24 animate-pulse rounded-lg bg-white/[0.07]" aria-label="در حال بارگذاری" />
              : error || liveValue == null
                ? <span className="text-base text-[#93A1B5]">در دسترس نیست</span>
              : <>{displayValue.toLocaleString('fa-IR')}{stat.suffix}</>
            }
          </div>
          <p className="mt-1 text-xs text-[#93A1B5] sm:text-sm" style={{ fontWeight: 600 }}>
            {stat.label}
          </p>
        </div>
      </div>
    </motion.div>
  )
}

export default function Stats() {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, margin: '-100px' })

  // Live fund count and total AUM from Fipiran
  const [liveCount, setLiveCount] = useState(null)
  const [liveAUM, setLiveAUM]     = useState(null)
  const [liveManagerCount, setLiveManagerCount] = useState(null)
  const [liveLoading, setLiveLoading] = useState(true)
  const [dataDate, setDataDate] = useState(null)
  const [coverage, setCoverage] = useState(null)
  const [hasLiquidated, setHasLiquidated] = useState(false)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    const run = async () => {
      const { funds, date, coverage: snapshotCoverage } = await fetchFundCompare(todayISO())
      setLiveCount(funds.length)
      setCoverage(snapshotCoverage)
      setHasLiquidated(funds.some((fund) => String(fund.regNo) === ASAMID_REG_NO))
      setLiveManagerCount(computeManagers(funds, todayISO()).length)
      const totalRial = funds.reduce((s, f) => s + (f.sizeRial > 0 ? f.sizeRial : 0), 0)
      setLiveAUM(Math.round(totalRial / 1e13))
      setDataDate(date)
    }

    run().catch(() => setLoadError(true)).finally(() => setLiveLoading(false))
  }, [])

  return (
    <section ref={ref} className="relative overflow-hidden px-4 py-14 sm:py-16">
      {/* Divider line */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-16 bg-gradient-to-b from-transparent via-neon-cyan/30 to-transparent" />

      {/* Background */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[300px] bg-neon-cyan/5 blur-[100px] rounded-full" />
      </div>

      <div className="max-w-7xl mx-auto relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="mb-8 flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:text-right"
        >
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-neon-cyan/25 bg-neon-cyan/5 px-4 py-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-neon-cyan" />
              <span className="text-sm text-neon-cyan" style={{ fontWeight: 700 }}>خلاصه بازار صندوق‌ها</span>
            </div>
            <h2 className="text-3xl text-white sm:text-4xl" style={{ fontWeight: 900 }}>
              بازار در یک نگاه
            </h2>
          </div>
          <p className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-4 py-2 text-xs text-[#93A1B5]" style={{ fontWeight: 600 }}>
            منابع: فیپیران، TSETMC و محاسبه رصد{dataDate ? ` · تاریخ بستهٔ داده ${toJalali(dataDate)}` : ''}
          </p>
        </motion.div>

        {coverage?.valid && (
          <div className="mb-4 text-xs leading-6 text-[#A4B7CC]">
            <p>{coverage.current.toLocaleString('fa-IR')} هم‌تاریخ · {coverage.fallback.toLocaleString('fa-IR')} دادهٔ جایگزین
              {coverage.undated > 0 && ` · ${coverage.undated.toLocaleString('fa-IR')} بدون تاریخ`}
            </p>
            <p>دارایی کل از آخرین دادهٔ موجود هر صندوق جمع شده؛ تاریخ همهٔ صندوق‌ها لزوماً یکی نیست.</p>
            <details>
              <summary className="cursor-pointer">پوشش داده یعنی چه؟</summary>
              <p>دارایی و مدیران برای کل فهرست‌اند؛ شمار صندوق‌های فعال از این بسته تأیید نمی‌شود.{hasLiquidated && ' آسامیدِ منحل‌شده هم در فهرست ثبت شده است.'}</p>
            </details>
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-5">
          {stats.map((stat) => {
            const liveValue =
              stat.label === 'صندوق در کل فهرست' && liveCount != null ? liveCount
              : stat.label === 'دارایی تحت مدیریت' && liveAUM != null ? liveAUM
              : stat.label === 'شرکت مدیریت دارایی' && liveManagerCount != null ? liveManagerCount
              : null
            const isLiveStat = true
            return <StatCard key={stat.label} stat={stat} inView={inView} liveValue={liveValue} loading={isLiveStat && liveLoading} error={loadError} />
          })}
        </div>
      </div>
    </section>
  )
}
