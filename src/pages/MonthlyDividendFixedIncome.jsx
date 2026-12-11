import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, ExternalLink, RefreshCw } from 'lucide-react'
import {
  faNum,
  fetchEtfDividendEvent,
  fundPagePath,
  todayISO,
  toJalali,
  toMonthlyScheduleLabel,
} from '../lib/fipiran'
import { normalizeFundWebsiteUrl } from '../lib/fundWebsite'
import { useLiveFundRefresh } from '../hooks/useLiveFundRefresh'

const PAGE_PATH = '/best-monthly-dividend-fixed-income-funds'

const formatPercent = (value) => Number.isFinite(Number(value))
  ? `${faNum(Number(value).toFixed(2))}٪`
  : '—'

const normalizeRow = (row) => ({
  ...row,
  type: 4,
  website: normalizeFundWebsiteUrl(row.website),
  annualReturn: Number.isFinite(Number(row.annualReturn)) ? Number(row.annualReturn) : null,
})

export default function MonthlyDividendFixedIncome() {
  const [payload, setPayload] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [sortDir, setSortDir] = useState('desc')
  const [etfSchedules, setEtfSchedules] = useState({})
  const liveVersion = useLiveFundRefresh(true)
  const hasLoadedRef = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    if (!hasLoadedRef.current) setLoading(true)
    setError('')
    fetch(`/api/funds/fixed-income/monthly-dividend?date=${encodeURIComponent(todayISO())}`, {
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error('دریافت داده صندوق‌ها ناموفق بود')
        return response.json()
      })
      .then((data) => {
        setPayload({ ...data, rows: (data.rows || []).map(normalizeRow) })
        hasLoadedRef.current = true
      })
      .catch((requestError) => {
        if (requestError.name !== 'AbortError' && !hasLoadedRef.current) {
          setError(requestError.message || 'خطا در دریافت داده')
        }
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [refreshKey, liveVersion])

  const etfRows = useMemo(
    () => (payload?.rows || []).filter((row) => row.isETF && row.insCode),
    [payload]
  )

  useEffect(() => {
    if (!etfRows.length || !payload?.date) {
      setEtfSchedules({})
      return undefined
    }
    let cancelled = false
    Promise.all(etfRows.map(async (fund) => {
      try {
        const event = await fetchEtfDividendEvent(fund, payload.date, 'pDrCotVal')
        return [fund.id, event]
      } catch {
        return [fund.id, null]
      }
    })).then((entries) => {
      if (!cancelled) setEtfSchedules(Object.fromEntries(entries.filter(([, event]) => event)))
    })
    return () => { cancelled = true }
  }, [etfRows, payload?.date])

  const rows = useMemo(() => [...(payload?.rows || [])].sort((a, b) => {
    const aValue = a.annualReturn
    const bValue = b.annualReturn
    if (aValue == null && bValue == null) return String(a.name).localeCompare(String(b.name), 'fa')
    if (aValue == null) return 1
    if (bValue == null) return -1
    return sortDir === 'desc' ? bValue - aValue : aValue - bValue
  }), [payload, sortDir])

  const topReturn = rows.find((row) => row.annualReturn != null)?.annualReturn ?? null
  const websiteFunds = rows.filter((row) => row.purchaseMethod === 'fund-website').length
  const brokerageFunds = rows.filter((row) => row.purchaseMethod === 'brokerage').length

  return (
    <main className="min-h-screen px-3 pb-20 pt-20 sm:px-6 sm:pt-28 lg:px-8" dir="rtl">
      <div className="mx-auto max-w-7xl">
        <section className="relative overflow-hidden rounded-2xl border border-emerald-300/15 bg-gradient-to-br from-emerald-300/[0.09] via-surface/80 to-cyan-300/[0.04] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.25)] sm:rounded-[2rem] sm:p-9">
          <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-emerald-300/10 blur-3xl" />
          <div className="relative max-w-4xl">
            <p className="text-xs text-emerald-200" style={{ fontWeight: 850 }}>جدول زنده صندوق‌های درآمد ثابت تقسیم سودی</p>
            <h1 className="mt-3 text-[1.75rem] leading-[1.5] text-white sm:text-5xl sm:leading-[1.55]" style={{ fontWeight: 950 }}>
              بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-8 text-text-muted sm:text-base">
              صندوق‌های دارای دوره پرداخت ماهانه، به‌صورت پیش‌فرض از بیشترین بازده یک‌ساله مرتب شده‌اند. روش خرید هر صندوق و لینک رسمی صندوق‌های صدور و ابطالی نیز در جدول آمده است.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-emerald-300/20 bg-emerald-300/[0.07] px-3 py-1.5 text-emerald-100">داده صندوق: {payload?.date ? toJalali(payload.date) : 'در حال دریافت'}</span>
              <span className="rounded-full border border-cyan-300/20 bg-cyan-300/[0.07] px-3 py-1.5 text-cyan-100">مرتب‌سازی: بازده سالانه</span>
              <button
                type="button"
                onClick={() => setRefreshKey((value) => value + 1)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-text-muted transition hover:border-emerald-300/25 hover:text-white"
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                به‌روزرسانی
              </button>
            </div>
          </div>
        </section>

        <section className="mt-5 grid gap-3 sm:grid-cols-3">
          {[
            ['تعداد صندوق‌های ماهانه', loading ? '—' : faNum(rows.length), 'همه صندوق‌های عادی دارای دوره پرداخت یک‌ماهه'],
            ['بالاترین بازده سالانه ثبت‌شده', loading ? '—' : formatPercent(topReturn), 'رتبه‌بندی فقط بر مبنای بازده یک‌ساله منبع داده'],
            ['روش خرید', loading ? '—' : `${faNum(brokerageFunds)} کارگزاری · ${faNum(websiteFunds)} سایت`, 'ETF از کارگزاری؛ صدور و ابطالی از سایت صندوق'],
          ].map(([label, value, hint]) => (
            <article key={label} className="rounded-2xl border border-white/[0.07] bg-surface/55 p-4">
              <p className="text-xs text-text-muted">{label}</p>
              <p className="mt-2 text-xl text-white" style={{ fontWeight: 950 }}>{value}</p>
              <p className="mt-2 text-[0.68rem] leading-5 text-text-muted/75">{hint}</p>
            </article>
          ))}
        </section>

        <section className="mt-5 overflow-hidden rounded-[1.75rem] border border-white/[0.08] bg-surface/50 shadow-[0_20px_70px_rgba(0,0,0,0.22)]">
          <div className="flex flex-col gap-3 border-b border-white/[0.07] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl text-white" style={{ fontWeight: 950 }}>جدول صندوق‌های درآمد ثابت با سود ماهانه</h2>
              <p className="mt-1 text-xs leading-6 text-text-muted">بازده سالانه، زمان پرداخت و مسیر خرید هر صندوق</p>
            </div>
            <button
              type="button"
              onClick={() => setSortDir((direction) => direction === 'desc' ? 'asc' : 'desc')}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-300/20 bg-emerald-300/[0.06] px-3 py-2 text-xs text-emerald-100 transition hover:bg-emerald-300/[0.1]"
              style={{ fontWeight: 800 }}
            >
              {sortDir === 'desc' ? <ArrowDown size={15} /> : <ArrowUp size={15} />}
              بازده سالانه {sortDir === 'desc' ? 'بیشترین به کمترین' : 'کمترین به بیشترین'}
            </button>
          </div>

          {error ? (
            <div className="p-10 text-center">
              <p className="text-sm text-rose-300">{error}</p>
              <button type="button" onClick={() => setRefreshKey((value) => value + 1)} className="mt-4 rounded-xl border border-white/10 px-4 py-2 text-xs text-white">تلاش دوباره</button>
            </div>
          ) : (
            <>
            <div className="space-y-2 p-3 md:hidden">
              {loading && !rows.length ? Array.from({ length: 5 }).map((_, index) => <div key={index} className="h-32 animate-pulse rounded-xl bg-white/[0.04]" />) : rows.map((fund, index) => {
                const event = etfSchedules[fund.id]
                const paymentLabel = event?.dividendDate ? toMonthlyScheduleLabel(event.dividendDate) : 'ماهیانه'
                return (
                  <article key={fund.id || fund.regNo || fund.name} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0"><Link to={fundPagePath(fund)} state={{ fund }} className="line-clamp-2 text-sm leading-6 text-white" style={{ fontWeight: 900 }}>{fund.name}</Link>{fund.symbol && <span className="mt-1 inline-flex rounded bg-white/[0.05] px-1.5 py-0.5 text-[0.6rem] text-text-muted">{fund.symbol}</span>}</div>
                      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs ${index < 3 && sortDir === 'desc' ? 'bg-amber-300/15 text-amber-200' : 'bg-white/[0.04] text-text-muted'}`} style={{ fontWeight: 900 }}>{faNum(index + 1)}</span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2"><div className="rounded-lg bg-emerald-300/[0.06] p-2"><p className="text-[0.58rem] text-text-muted">سود سالانه</p><strong className="mt-1 block text-lg text-emerald-300">{formatPercent(fund.annualReturn)}</strong></div><div className="rounded-lg bg-white/[0.025] p-2"><p className="text-[0.58rem] text-text-muted">پرداخت سود</p><strong className="mt-1 block text-sm text-white">{paymentLabel}</strong></div></div>
                    <div className="mt-2">{fund.purchaseMethod === 'brokerage' ? <span className="inline-flex rounded-lg border border-cyan-300/20 bg-cyan-300/[0.06] px-3 py-2 text-xs text-cyan-100">خرید از کارگزاری</span> : fund.website ? <a href={fund.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300/25 bg-emerald-300/[0.07] px-3 py-2 text-xs text-emerald-100">سایت صندوق <ExternalLink size={13} /></a> : <span className="text-xs text-text-muted">خرید از سایت صندوق</span>}</div>
                  </article>
                )
              })}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[820px] border-collapse text-right">
                <thead>
                  <tr className="bg-white/[0.025] text-xs text-text-muted">
                    <th className="w-14 px-4 py-4 text-center">رتبه</th>
                    <th className="px-4 py-4">نام صندوق</th>
                    <th className="px-4 py-4">سود سالانه</th>
                    <th className="px-4 py-4">زمان پرداخت سود</th>
                    <th className="px-4 py-4">نحوه خرید</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && !rows.length ? Array.from({ length: 7 }).map((_, index) => (
                    <tr key={index} className="border-t border-white/[0.05]">
                      {Array.from({ length: 5 }).map((__, cell) => <td key={cell} className="px-4 py-4"><span className="block h-5 animate-pulse rounded bg-white/[0.06]" /></td>)}
                    </tr>
                  )) : rows.map((fund, index) => {
                    const event = etfSchedules[fund.id]
                    const paymentLabel = event?.dividendDate ? toMonthlyScheduleLabel(event.dividendDate) : 'ماهیانه'
                    return (
                      <tr key={fund.id || fund.regNo || fund.name} className="border-t border-white/[0.055] transition hover:bg-white/[0.025]">
                        <td className="px-4 py-4 text-center">
                          <span className={`inline-grid h-8 w-8 place-items-center rounded-full text-xs ${index < 3 && sortDir === 'desc' ? 'bg-amber-300/15 text-amber-200 ring-1 ring-amber-300/20' : 'bg-white/[0.04] text-text-muted'}`} style={{ fontWeight: 900 }}>
                            {faNum(index + 1)}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <Link to={fundPagePath(fund)} state={{ fund }} className="text-sm text-white hover:text-emerald-200" style={{ fontWeight: 850 }}>
                            {fund.name}
                          </Link>
                          <div className="mt-1 flex flex-wrap gap-1.5 text-[0.66rem] text-text-muted">
                            {fund.symbol && <span className="rounded bg-white/[0.05] px-1.5 py-0.5">نماد {fund.symbol}</span>}
                            {fund.dataDate && <span>داده {toJalali(fund.dataDate)}</span>}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <span className="text-base tabular-nums text-emerald-300" dir="ltr" style={{ fontWeight: 950 }}>{formatPercent(fund.annualReturn)}</span>
                        </td>
                        <td className="px-4 py-4">
                          <span className="text-sm text-white" style={{ fontWeight: 800 }}>{paymentLabel}</span>
                          {event?.dividendDate && <p className="mt-1 text-[0.65rem] text-text-muted">برآورد از آخرین رویداد تقسیم سود ETF</p>}
                        </td>
                        <td className="px-4 py-4">
                          {fund.purchaseMethod === 'brokerage' ? (
                            <span className="inline-flex rounded-xl border border-cyan-300/20 bg-cyan-300/[0.06] px-3 py-2 text-xs text-cyan-100" style={{ fontWeight: 800 }}>از طریق کارگزاری</span>
                          ) : fund.website ? (
                            <a href={fund.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/25 bg-emerald-300/[0.07] px-3 py-2 text-xs text-emerald-100 transition hover:bg-emerald-300/[0.13]" style={{ fontWeight: 850 }}>
                              از طریق سایت صندوق <ExternalLink size={13} />
                            </a>
                          ) : (
                            <div>
                              <span className="text-xs text-white" style={{ fontWeight: 800 }}>از طریق سایت صندوق</span>
                              <p className="mt-1 text-[0.65rem] text-text-muted">لینک رسمی در منبع ثبت نشده</p>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </section>

        <section className="mt-5 grid gap-4 lg:grid-cols-2">
          <article className="rounded-2xl border border-white/[0.07] bg-surface/45 p-5">
            <h2 className="text-base text-white" style={{ fontWeight: 900 }}>مبنای رتبه‌بندی این صفحه چیست؟</h2>
            <p className="mt-3 text-xs leading-7 text-text-muted">جدول فقط صندوق‌های درآمد ثابت عادی با دوره پرداخت یک‌ماهه را نمایش می‌دهد و به‌صورت پیش‌فرض بر اساس آخرین بازده یک‌ساله ثبت‌شده مرتب می‌شود. صندوق‌های نیکوکاری به‌دلیل متفاوت‌بودن منفعت توزیعی در این مقایسه قرار نگرفته‌اند.</p>
            <Link to="/blog/highest-fixed-income-fund-return/" className="mt-3 inline-flex text-xs text-amber-200 hover:text-white" style={{ fontWeight: 850 }}>راهنمای تشخیص بالاترین سود صندوق درآمد ثابت ←</Link>
          </article>
          <article className="rounded-2xl border border-white/[0.07] bg-surface/45 p-5">
            <h2 className="text-base text-white" style={{ fontWeight: 900 }}>قبل از خرید چه چیزی را بررسی کنیم؟</h2>
            <p className="mt-3 text-xs leading-7 text-text-muted">بازده گذشته تضمین آینده نیست. شیوه محاسبه و تقسیم سود، نقدشوندگی، فاصله قیمت ETF با NAV، زمان تسویه و امیدنامه هر صندوق را نیز کنترل کنید.</p>
            <Link to="/blog/toranj-soudmand-investment-fund/" className="mt-3 inline-flex text-xs text-emerald-200">راهنمای سود ماهانه ترنج سودمند ←</Link>
            <Link to="/funds/fixed-income" className="mt-3 inline-flex text-xs text-emerald-200 hover:text-white" style={{ fontWeight: 850 }}>مقایسه کامل صندوق‌های درآمد ثابت ←</Link>
          </article>
        </section>

        <p className="mt-5 text-center text-[0.68rem] leading-6 text-text-muted/70">مسیر صفحه: {PAGE_PATH} · منبع اطلاعات صندوق‌ها: داده‌های به‌روز صندوق‌ها در رصد و اطلاعات منتشرشده توسط صندوق‌ها</p>
      </div>
    </main>
  )
}
