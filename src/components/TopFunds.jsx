import { motion } from 'framer-motion'
import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ASAMID_REG_NO, ASAMID_LIQUIDATED_ON } from '../lib/fixedIncomeAuditFacts'
import DatePickerNS from 'react-multi-date-picker'
import persianNS from 'react-date-object/calendars/persian'
import persianFaNS from 'react-date-object/locales/persian_fa'

// These packages are CJS; Vite's interop hands back the namespace object, so
// unwrap `.default` when present.
const DatePicker = DatePickerNS?.default ?? DatePickerNS
const persian = persianNS?.default ?? persianNS
const persian_fa = persianFaNS?.default ?? persianFaNS
import {
  CATEGORIES,
  fetchRangeReturns,
  topByRange,
  fmtSize,
  fmtPercent,
  faNum,
  toJalali,
  todayISO,
  monthsBeforeISO,
  dateToISO,
  fundIdentityKey,
  fundPagePath,
} from '../lib/fipiran'

// react-multi-date-picker DateObject → timezone-safe ISO string
const objToISO = (dobj) => dateToISO(dobj.toDate())

export default function TopFunds() {
  const [startISO, setStartISO] = useState(() => monthsBeforeISO(todayISO(), 1))
  const [endISO, setEndISO] = useState(() => todayISO())

  const [funds, setFunds] = useState([])
  const [basis, setBasis] = useState('market')
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [activeType, setActiveType] = useState(CATEGORIES[0].id)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchRangeReturns(startISO, endISO, { includeRedemptionNavReturn: true })
      .then((res) => {
        if (cancelled) return
        setFunds(res.funds)
      })
      .catch((e) => {
        if (cancelled) return
        setError(e.message || 'خطا در دریافت داده')
        setFunds([])
      })
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [startISO, endISO, retry])

  const activeFunds = funds.filter((fund) => !(String(fund.regNo) === ASAMID_REG_NO && endISO >= ASAMID_LIQUIDATED_ON))
  const comparableFunds = basis === 'nav'
    ? activeFunds.map((fund) => ({
      ...fund,
      rangeReturn: fund.navRangeReturn,
      rangeReturnStartDate: fund.navRangeStartDate,
      rangeReturnEndDate: fund.navRangeEndDate,
    }))
    : activeFunds.filter((fund) => fund.rangeSource === 'market')
  const eligible = topByRange(comparableFunds, activeType, comparableFunds.length)
  const categoryCount = activeFunds.filter((fund) => fund.type === activeType && !fund.isCharity).length
  const rows = eligible.slice(0, 5)

  const pickerInputClass =
    'bg-surface/70 border border-neon-cyan/20 rounded-lg px-3 py-2 text-sm text-text-primary font-dana cursor-pointer hover:border-neon-cyan/40 focus:border-neon-cyan/60 focus:outline-none transition-colors duration-200 w-32 text-center'

  return (
    <section id="funds" className="rasad-home-rank relative overflow-hidden px-4 py-16 sm:py-20">
      {/* Background */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute bottom-0 right-1/4 w-[400px] h-[300px] bg-neon-cyan/5 blur-[100px] rounded-full" />
        <div className="absolute top-1/2 left-0 w-[300px] h-[200px] bg-neon-violet/5 blur-[80px] rounded-full" />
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

      <div className="max-w-7xl mx-auto relative z-10">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="mb-7 flex flex-col gap-5"
        >
          <div>
            <h2 className="text-3xl sm:text-4xl font-dana text-white" style={{ fontWeight: 900 }}>
              برترین‌های{' '}
              <span className="text-neon-gold" style={{ textShadow: '0 0 30px rgba(251,191,36,0.5)' }}>
                بازدهی
              </span>
            </h2>
            <p className="mt-2 text-sm leading-7 text-[#B9C7D9]">
              قیمت تعدیل‌شده، بازده معامله در بورس را نشان می‌دهد. برای صندوق‌های صدور و ابطالی، بازده را در تب NAV ابطال فیپیران ببینید.
            </p>
            <p className="text-text-muted text-sm font-dana mt-2" style={{ fontWeight: 600 }}>
              {loading ? (
                <span className="inline-flex items-center gap-2 text-neon-cyan">
                  <span className="w-3 h-3 rounded-full border-2 border-neon-cyan/30 border-t-neon-cyan animate-spin" />
                  در حال محاسبهٔ بازدهی…
                </span>
              ) : (
                <>
                  بازهٔ درخواستی: {toJalali(startISO)} تا {toJalali(endISO)}
                </>
              )}
            </p>
          </div>

          {/* Shamsi range pickers */}
          <div className="rasad-home-rank-controls ml-auto flex w-fit items-end gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="home-ranking-start" className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>
                از تاریخ
              </label>
              <DatePicker
                calendar={persian}
                locale={persian_fa}
                value={new Date(startISO + 'T00:00:00')}
                maxDate={new Date(endISO + 'T00:00:00')}
                onChange={(d) => d && setStartISO(objToISO(d))}
                inputClass={pickerInputClass}
                calendarPosition="bottom-right"
                className="rmdp-rasad"
                render={(value, open) => <input id="home-ranking-start" className={pickerInputClass} value={value} readOnly onClick={open} onKeyDown={(event) => { if (['Enter', ' ', 'ArrowDown'].includes(event.key)) { event.preventDefault(); open() } }} />}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="home-ranking-end" className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>
                تا تاریخ
              </label>
              <DatePicker
                calendar={persian}
                locale={persian_fa}
                value={new Date(endISO + 'T00:00:00')}
                minDate={new Date(startISO + 'T00:00:00')}
                maxDate={new Date(todayISO() + 'T00:00:00')}
                onChange={(d) => d && setEndISO(objToISO(d))}
                inputClass={pickerInputClass}
                calendarPosition="bottom-right"
                className="rmdp-rasad"
                render={(value, open) => <input id="home-ranking-end" className={pickerInputClass} value={value} readOnly onClick={open} onKeyDown={(event) => { if (['Enter', ' ', 'ArrowDown'].includes(event.key)) { event.preventDefault(); open() } }} />}
              />
            </div>
          </div>
        </motion.div>

        {/* Category tabs */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0"
        >
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              aria-pressed={activeType === cat.id}
              onClick={() => setActiveType(cat.id)}
              className={`shrink-0 px-4 py-2 rounded-xl text-sm font-dana cursor-pointer transition-all duration-200 ${
                activeType === cat.id
                  ? 'bg-neon-cyan text-space shadow-neon-cyan'
                  : 'bg-surface/60 text-text-muted border border-neon-cyan/10 hover:border-neon-cyan/30 hover:text-text-primary'
              }`}
              style={{ fontWeight: 600 }}
            >
              {cat.label}
            </button>
          ))}
        </motion.div>

        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="مبنای رتبه‌بندی بازدهی">
          {[['market', 'TSETMC — قیمت تعدیل‌شده'], ['nav', 'فیپیران — NAV ابطال']].map(([key, label]) => (
            <button type="button" key={key} aria-pressed={basis === key} onClick={() => setBasis(key)}
              className={`rounded-lg border px-3 py-2 text-xs ${basis === key ? 'border-neon-cyan/50 text-neon-cyan' : 'border-white/10 text-text-muted'}`}>
              {label}
            </button>
          ))}
        </div>
        {!loading && !error && categoryCount > 0 && (
          <p className="mb-3 text-xs leading-6 text-text-muted" role="status">
            پوشش بازده: {faNum(eligible.length)} از {faNum(categoryCount)} صندوقِ دسته
          </p>
        )}
        {!loading && !error && rows.length > 0 && (
          <ol className="rasad-home-mobile-rank rounded-2xl border border-neon-cyan/10 bg-surface/40" aria-label="برترین صندوق‌ها بر اساس بازدهی">
            {rows.map((fund, i) => (
              <li key={fundIdentityKey(fund)}>
                <div className="rasad-home-row-head">
                  <span className="text-xs text-[#A4B7CC]" aria-label={`رتبه ${faNum(i + 1)}`}>{faNum(i + 1)}</span>
                  <Link to={fundPagePath(fund)} state={{ fund }} className="text-sm font-bold text-text-primary">{fund.name}</Link>
                  <bdi dir="ltr" className={`text-sm font-bold tabular-nums ${fund.rangeReturn >= 0 ? 'text-neon-green' : 'text-neon-pink'}`}>{fmtPercent(fund.rangeReturn)}</bdi>
                </div>
                <span className="rasad-home-row-date">{fund.rangeReturnStartDate && fund.rangeReturnEndDate ? `${toJalali(fund.rangeReturnStartDate)} تا ${toJalali(fund.rangeReturnEndDate)}` : 'تاریخ مؤثر نامشخص'}</span>
                <details>
                  <summary>جزئیات صندوق <span className="sr-only">{fund.name}</span></summary>
                  <dl className="space-y-1 px-3 pb-3 text-xs text-text-primary">
                    <div><dt className="inline font-bold">مدیر: </dt><dd className="inline">{fund.manager || 'نامشخص'}</dd></div>
                    <div><dt className="inline font-bold">نماد: </dt><dd className="inline">{fund.symbol || '—'}</dd></div>
                    <div><dt className="inline font-bold">دارایی تحت مدیریت (میلیارد تومان): </dt><dd className="inline">{fmtSize(fund.sizeRial)}</dd></div>
                    <div><dt className="inline font-bold">مبنای بازده: </dt><dd className="inline">{basis === 'market' ? 'قیمت تعدیل‌شدهٔ بازار (TSETMC)' : 'NAV ابطال (فیپیران)'}</dd></div>
                    {fund.stale && fund.staleDate && <div>تاریخ دادهٔ جایگزین: {toJalali(fund.staleDate)}</div>}
                  </dl>
                </details>
              </li>
            ))}
          </ol>
        )}
        {/* Table */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          role="table"
          aria-label="برترین صندوق‌ها بر اساس بازدهی"
          aria-busy={loading}
          className={`rounded-2xl border border-neon-cyan/10 overflow-hidden bg-surface/40 backdrop-blur-sm ${!loading && !error && rows.length ? 'rasad-home-rank-table-data' : ''}`}
        >
          {/* Table header */}
          <div
            role="row"
            className="grid grid-cols-12 px-4 sm:px-6 py-3 text-xs font-dana text-text-muted border-b border-neon-cyan/10"
            style={{
              fontWeight: 600,
              background: 'linear-gradient(135deg, rgba(0,212,255,0.05), rgba(124,58,237,0.05))',
            }}
          >
            <span role="columnheader" className="col-span-1 text-center">رتبه</span>
            <span role="columnheader" className="col-span-5 sm:col-span-4">نام صندوق</span>
            <span role="columnheader" className="col-span-2 text-center hidden sm:block">نماد</span>
            <span role="columnheader" className="col-span-3 text-center hidden md:block">دارایی تحت مدیریت (میلیارد تومان)</span>
            <span role="columnheader" className="col-span-6 sm:col-span-5 md:col-span-2 text-center">بازدهی، مبنا و تاریخ مؤثر</span>
          </div>

          {/* Body states */}
          {loading ? (
            <TableSkeleton />
          ) : error ? (
            <div className="px-6 py-16 text-center">
              <p className="text-neon-pink text-sm font-dana mb-2" style={{ fontWeight: 600 }}>
                {error}
              </p>
              <button
                onClick={() => setRetry((value) => value + 1)}
                className="text-neon-cyan text-sm font-dana cursor-pointer hover:text-white transition-colors"
                style={{ fontWeight: 600 }}
              >
                تلاش دوباره
              </button>
            </div>
          ) : rows.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <p className="text-text-muted text-sm font-dana" style={{ fontWeight: 600 }}>
                {basis === 'nav' ? 'برای این دسته و بازه، دو مشاهدهٔ قابل‌مقایسه از NAV ابطال فیپیران پیدا نشد.' : 'برای این دسته و بازه، بازده قیمت تعدیل‌شدهٔ TSETMC در دسترس نیست.'}
              </p>
            </div>
          ) : (
            rows.map((fund, i) => (
              <motion.div
                key={fundIdentityKey(fund)}
                role="row"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.04 }}
                className="grid grid-cols-12 items-center px-4 sm:px-6 py-4 border-b border-neon-cyan/5 last:border-0 hover:bg-neon-cyan/5 transition-all duration-200 group"
                style={
                  i === 0 ? { background: 'rgba(255,215,0,0.04)' }
                  : i === 1 ? { background: 'rgba(192,192,192,0.03)' }
                  : i === 2 ? { background: 'rgba(205,127,50,0.03)' }
                  : {}
                }
              >
                {/* Rank */}
                <div role="cell" className="col-span-1 flex justify-center">
                  {i < 3 ? (
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-lg leading-none">{['🏆','🥈','🥉'][i]}</span>
                      <span className="text-[0.6rem] font-dana tabular-nums"
                        style={{ fontWeight: 700, color: ['#FFD700','#C0C0C0','#CD7F32'][i] }}>
                        {faNum(i + 1)}
                      </span>
                    </div>
                  ) : (
                    <span
                      className="w-6 h-6 rounded-md flex items-center justify-center text-xs font-dana tabular-nums"
                      style={{ fontWeight: 900, color: '#8A94A6', background: 'rgba(255,255,255,0.03)' }}
                    >
                      {faNum(i + 1)}
                    </span>
                  )}
                </div>

                {/* Name + manager */}
                <div role="cell" className="col-span-5 sm:col-span-4 flex flex-col gap-0.5 min-w-0">
                  <Link
                    to={fundPagePath(fund)}
                    state={{ fund }}
                    className="text-text-primary text-sm font-dana group-hover:text-neon-cyan transition-colors duration-200 truncate"
                    style={{ fontWeight: 900 }}
                  >
                    {fund.name}
                  </Link>
                  <span className="text-text-muted text-xs font-dana truncate" style={{ fontWeight: 600 }}>
                    {fund.manager}
                  </span>
                  {fund.stale && fund.staleDate && <span className="text-[0.58rem] text-amber-300">داده {toJalali(fund.staleDate)}</span>}
                </div>

                {/* Symbol */}
                <div role="cell" className="col-span-2 hidden sm:flex items-center justify-center">
                  {fund.symbol ? (
                    <span
                      className="px-2 py-0.5 rounded text-xs font-dana text-neon-cyan"
                      style={{ fontWeight: 600, background: 'rgba(0,212,255,0.1)', border: '1px solid rgba(0,212,255,0.2)' }}
                    >
                      {fund.symbol}
                    </span>
                  ) : (
                    <span className="text-text-muted/50 text-xs">—</span>
                  )}
                </div>

                {/* Size */}
                <div role="cell" className="col-span-3 hidden md:flex items-center justify-center">
                  <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 600 }}>
                    {fmtSize(fund.sizeRial)}
                  </span>
                </div>

                {/* Range return */}
                <div role="cell" className="col-span-6 sm:col-span-5 md:col-span-2 flex flex-col items-center text-center gap-1">
                  <div className="flex items-center justify-center gap-1">
                  {fund.rangeReturn >= 0 ? (
                    <svg className="w-3.5 h-3.5 text-neon-green" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4.5 15.75l7.5-7.5 7.5 7.5" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5 text-neon-pink" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                    </svg>
                  )}
                  <span
                    className="text-sm font-dana tabular-nums"
                    style={{
                      fontWeight: 900,
                      color: fund.rangeReturn >= 0 ? '#00FF9D' : '#FF3B6B',
                      textShadow: fund.rangeReturn >= 0 ? '0 0 10px rgba(0,255,157,0.4)' : '0 0 10px rgba(255,59,107,0.4)',
                    }}
                  >
                    <bdi dir="ltr">{fmtPercent(fund.rangeReturn)}</bdi>
                  </span>
                  </div>
                  <span className="text-xs text-text-primary">{basis === 'market' ? 'قیمت تعدیل‌شدهٔ بازار (TSETMC)' : 'NAV ابطال (فیپیران)'}</span>
                  <span className="text-xs text-text-muted">{fund.rangeReturnStartDate && fund.rangeReturnEndDate ? `${toJalali(fund.rangeReturnStartDate)} تا ${toJalali(fund.rangeReturnEndDate)}` : 'تاریخ مؤثر نامشخص'}</span>
                </div>
              </motion.div>
            ))
          )}
        </motion.div>

        <details id="home-ranking-method" className="scroll-mt-24 mt-4 rounded-xl border border-white/10 px-3 py-2 text-xs font-dana text-text-primary">
          <summary className="cursor-pointer font-bold">روش رتبه‌بندی</summary>
          <p className="mt-2 leading-6 text-[#A4B7CC]">
            هر تب جدا رتبه‌بندی می‌شود. TSETMC قیمت تعدیل‌شدهٔ بازار و فیپیران NAV ابطال را در هر دو سر بازه به کار می‌برد.
            برای فیپیران، دادهٔ حداکثر هفت روز پیش از هر تاریخ پذیرفته می‌شود؛ دادهٔ منبع دیگر جایگزین نمی‌شود.
          </p>
        </details>
        <div className="mt-6 flex justify-center">
          <Link
            to="/ranking/"
            className="rounded-xl border border-neon-cyan/25 bg-neon-cyan/[0.06] px-6 py-3 text-sm text-neon-cyan transition hover:border-neon-cyan/55 hover:bg-neon-cyan/10"
            style={{ fontWeight: 900 }}
          >
            مشاهده رتبه‌بندی کامل صندوق‌ها
          </Link>
        </div>
      </div>
    </section>
  )
}

function TableSkeleton() {
  return (
    <div>
      {Array.from({ length: 5 }).map((_, i) => (
        <div
          key={i}
          className="grid grid-cols-12 items-center px-4 sm:px-6 py-4 border-b border-neon-cyan/5 last:border-0"
        >
          <div className="col-span-1 flex justify-center">
            <div className="w-6 h-6 rounded-md bg-white/5 animate-pulse" />
          </div>
          <div className="col-span-5 sm:col-span-4 flex flex-col gap-1.5">
            <div className="h-3.5 w-32 rounded bg-white/5 animate-pulse" />
            <div className="h-2.5 w-20 rounded bg-white/5 animate-pulse" />
          </div>
          <div className="col-span-2 hidden sm:flex justify-center">
            <div className="h-4 w-12 rounded bg-white/5 animate-pulse" />
          </div>
          <div className="col-span-3 hidden md:flex justify-center">
            <div className="h-3.5 w-16 rounded bg-white/5 animate-pulse" />
          </div>
          <div className="col-span-6 sm:col-span-3 md:col-span-2 flex justify-center">
            <div className="h-3.5 w-14 rounded bg-white/5 animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  )
}
