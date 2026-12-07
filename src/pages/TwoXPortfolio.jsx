import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ExternalLink, RefreshCw, Search } from 'lucide-react'
import { buildTwoXPortfolio, normalizeHoldingText, twoXPortfolioPage } from '../lib/twoXPortfolio'

const SOURCE = '/api/leveraged-portfolios/latest'
const digits = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 })
const date = (value) => String(value || '—').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d])
const fmt = (value) => Number.isFinite(value) ? digits.format(value) : '—'
const pct = (value) => Number.isFinite(value) ? `${fmt(value)}٪` : '—'
const panel = 'rounded-3xl border border-white/10 bg-[#0d1422] p-4 sm:p-6'
const control = 'inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 px-3.5 py-2.5 text-sm text-slate-100 hover:border-cyan-300/60 hover:bg-white/5 focus-visible:outline focus-visible:outline-cyan-300 disabled:opacity-50'

function usePortfolio() {
  const [state, setState] = useState({ payload: null, loading: true, error: false })
  const refresh = useRef(() => {})
  useEffect(() => {
    let active = true
    let controller
    const load = async () => {
      if (!active || controller) return
      controller = new AbortController()
      const timeout = setTimeout(() => controller?.abort(), 12000)
      setState((old) => ({ ...old, loading: true }))
      try {
        const result = await fetch(SOURCE, { signal: controller.signal, cache: 'no-store' })
        if (!result.ok) throw new Error('Portfolio unavailable')
        const payload = await result.json()
        if (active) setState({ payload, loading: false, error: false })
      } catch {
        if (active) setState((old) => ({ ...old, error: true, loading: false }))
      } finally {
        clearTimeout(timeout)
        controller = undefined
      }
    }
    refresh.current = load
    load()
    const interval = setInterval(() => { if (!document.hidden) load() }, 5 * 60 * 1000)
    return () => { active = false; controller?.abort(); clearInterval(interval) }
  }, [])
  return { ...state, refresh: () => refresh.current() }
}

function Delta({ value }) {
  if (value == null) return <span className="text-slate-400">—</span>
  const Icon = value > 0 ? ArrowUp : ArrowDown
  const tone = value > 0 ? 'text-emerald-300' : value < 0 ? 'text-rose-300' : 'text-slate-400'
  return <span dir="ltr" className={`inline-flex items-center gap-1 whitespace-nowrap ${tone}`}>{value !== 0 && <Icon size={12} aria-hidden="true" />}{value > 0 ? '+' : value < 0 ? '−' : ''}{fmt(Math.abs(value))}</span>
}

function CompositionChart({ stock, other }) {
  return <figure className={panel}>
    <figcaption className="font-bold text-white">ترکیب ارزش دارایی‌ها</figcaption>
    {other != null ? <>
      <div className="relative mx-auto my-4 grid aspect-square w-36 place-items-center rounded-full sm:w-44" style={{ background: `conic-gradient(#67e8f9 0% ${stock}%, #334155 ${stock}% 100%)` }} aria-hidden="true">
        <div className="grid h-[78%] w-[78%] content-center rounded-full bg-[#0d1422] text-center"><strong dir="ltr" className="text-2xl text-white">{pct(stock)}</strong><span className="mt-1 text-xs text-slate-300">وزن سهام</span></div>
      </div>
      <dl className="space-y-2 text-sm text-slate-200">
        <div className="flex justify-between gap-3"><dt><span aria-hidden="true" className="ml-2 inline-block size-2 rounded-full bg-cyan-300" />سهام گزارش‌شده</dt><dd dir="ltr">{pct(stock)}</dd></div>
        <div className="flex justify-between gap-3"><dt><span aria-hidden="true" className="ml-2 inline-block size-2 rounded-full bg-slate-500" />باقی ارزش دارایی‌ها</dt><dd dir="ltr">{pct(other)}</dd></div>
      </dl>
    </> : <p className="mt-5 text-sm text-slate-300">وزن گزارش‌شدهٔ سهام: <b dir="ltr">{pct(stock)}</b></p>}
    <p className="mt-3 text-xs leading-6 text-slate-400">باقی دارایی‌ها از تفاضل وزن سهام با ۱۰۰٪ به دست می‌آید؛ ترکیب آن در این جدول تفکیک نشده است.</p>
  </figure>
}

function TopChart({ rows, compare }) {
  const max = Math.max(1, ...rows.flatMap((row) => [row.assetPct ?? 0, row.previousWeight ?? 0]))
  return <figure className={panel}>
    <figcaption className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-bold text-white">سنگین‌ترین سهم‌ها</span><span className="text-xs text-slate-400">وزن از کل دارایی‌های صندوق</span></figcaption>
    {compare && <div className="mb-3 mt-3 flex flex-wrap gap-4 text-xs text-slate-300"><span><i className="ml-1.5 inline-block size-2 rounded-full bg-cyan-300" /> گزارش آخر</span><span><i className="ml-1.5 inline-block size-2 rounded-full bg-indigo-400" /> گزارش قبلی</span></div>}
    <ol className="mt-3 space-y-3">{rows.map((row) => <li key={row.key} className="grid grid-cols-[minmax(3rem,auto)_1fr_auto] items-center gap-2 sm:gap-3">
      <span className="max-w-32 truncate text-xs font-bold text-slate-100" title={row.name}>{row.symbol || row.name}</span>
      <div aria-hidden="true" className="grid gap-1">
        <div className="h-2 rounded-full bg-white/5"><div className="h-full rounded-full bg-cyan-300" style={{ width: `${(row.assetPct ?? 0) / max * 100}%` }} /></div>
        {compare && <div className="h-1.5 rounded-full bg-white/5"><div className="h-full rounded-full bg-indigo-400" style={{ width: `${(row.previousWeight ?? 0) / max * 100}%` }} /></div>}
      </div>
      <div dir="ltr" className="text-right text-xs tabular-nums"><div className="font-bold text-cyan-200">{pct(row.assetPct)}</div>{compare && <div className="text-indigo-300">{pct(row.previousWeight)}</div>}</div>
    </li>)}</ol>
  </figure>
}

export default function TwoXPortfolio() {
  const { payload, loading, error, refresh } = usePortfolio()
  const model = useMemo(() => buildTwoXPortfolio(payload), [payload])
  const [query, setQuery] = useState('')
  const [view, setView] = useState('holdings')
  const needle = normalizeHoldingText(query)
  const comparing = Boolean(model?.previousReport)
  const changes = view === 'changes' && comparing
  const rows = (changes ? [...model.holdings, ...model.exits].filter((row) => row.change || Math.abs(row.delta ?? 0) >= .005)
    .sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0)) : model?.holdings || [])
    .filter((row) => !needle || normalizeHoldingText(`${row.symbol || ''} ${row.name}`).includes(needle))
  let officialSource = null
  try {
    const link = new URL(model?.report.sourceUrl)
    if (link.protocol === 'https:' && ['codal.ir', 'www.codal.ir'].includes(link.hostname)) officialSource = link.href
  } catch { /* No verified report link in this snapshot. */ }

  return <main dir="rtl" className="mx-auto max-w-6xl px-3 pb-20 pt-24 text-slate-100 sm:px-6 sm:pt-32">
    <nav className="mb-5 text-xs text-slate-300" aria-label="مسیر صفحه"><a href="/leveraged-fund-portfolio/" className="hover:text-cyan-200">پورتفوی صندوق‌های اهرمی</a><span aria-hidden="true" className="mx-2">/</span><span aria-current="page">دوایکس</span></nav>
    <header className="mb-5 rounded-3xl border border-cyan-300/20 bg-gradient-to-bl from-[#112d39] to-[#0c1320] p-5 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-bold tracking-wide text-cyan-200">دوایکس · سهامی اهرمی شاخصی کیان</p><h1 className="my-3 text-3xl font-black leading-tight text-white sm:text-5xl">{twoXPortfolioPage.title}</h1><p className="text-sm leading-7 text-slate-300">وزن سهام، ارزش دارایی‌ها و تغییر پورتفو بر اساس صورت‌وضعیت ماهانهٔ کدال</p></div>
        <button type="button" className={control} onClick={refresh} disabled={loading}><RefreshCw size={16} aria-hidden="true" className={loading ? 'animate-spin' : ''} />بازخوانی گزارش</button>
      </div>
      {model && <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/10 pt-4 text-sm text-slate-300">
        <span>گزارش منتهی به <b dir="ltr" className="text-white">{date(model.report.reportEndDate)}</b></span>
        {comparing && <span>گزارش مقایسه <b dir="ltr" className="text-white">{date(model.previousReport.reportEndDate)}</b></span>}
        {officialSource && <a href={officialSource} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-cyan-200 hover:underline">گزارش اصلی کدال <ExternalLink size={13} aria-hidden="true" /></a>}
      </div>}
    </header>
    <div role="status">
      {loading && !model && <p className={panel}>در حال دریافت آخرین گزارش دوایکس…</p>}
      {error && <p className="mb-4 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">{model ? 'بازخوانی انجام نشد؛ آخرین گزارش دریافت‌شده نمایش داده می‌شود.' : 'دریافت گزارش ممکن نشد. دوباره «بازخوانی گزارش» را بزنید.'}</p>}
      {!loading && !error && !model && <p className={panel}>در منبع فعلی، گزارش قابل‌نمایشی برای دوایکس موجود نیست.</p>}
    </div>
    {model && <>
      {model.report.isDateFallback && <p className="mb-4 rounded-xl border border-amber-400/30 p-3 text-sm text-amber-100">گزارش دورهٔ جدید در دسترس نیست؛ آخرین گزارش معتبر نمایش داده شده است.</p>}
      <dl className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
        {[['تعداد نمادهای پورتفو', fmt(model.holdings.length)], ['وزن پنج سهم اول', pct(model.topFiveWeight)], ['بزرگ‌ترین سهم', `${model.holdings[0]?.symbol || model.holdings[0]?.name || '—'} · ${pct(model.holdings[0]?.assetPct)}`]].map(([label, value]) => <div key={label} className="rounded-2xl border border-white/10 bg-[#0d1422] px-3 py-4 sm:px-5"><dt className="text-xs text-slate-300">{label}</dt><dd className="mt-1 text-lg font-black text-white sm:text-2xl">{value}</dd></div>)}
      </dl>
      <div className="mb-4 grid gap-4 md:grid-cols-[1fr_1.6fr]"><CompositionChart stock={model.stockWeight} other={model.otherWeight} /><TopChart rows={model.holdings.slice(0, 6)} compare={comparing} /></div>
      <section className={panel} aria-labelledby="two-x-holdings">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><h2 id="two-x-holdings" className="text-lg font-black">ریز سهام پورتفو</h2><p className="mt-1 text-xs text-slate-400">{fmt(rows.length)} ردیف · {changes ? 'بیشترین تغییر وزن' : 'بیشترین وزن اول'}</p></div>
          <label className="flex max-w-full items-center gap-2 rounded-xl border border-white/15 bg-black/20 px-3 focus-within:border-cyan-300"><Search size={16} aria-hidden="true" className="text-slate-400" /><input className="w-44 max-w-full bg-transparent py-2.5 text-sm outline-none" type="search" aria-label="جست‌وجوی نماد یا نام سهم" placeholder="جست‌وجوی نماد یا نام سهم" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        </div>
        {comparing && <div role="group" aria-label="نمای جدول" className="mb-4 flex flex-wrap gap-2">
          {[['holdings', 'پورتفوی فعلی'], ['changes', 'تغییرات نسبت به دورهٔ قبل']].map(([value, label]) => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)} className={`${control} ${view === value ? 'border-cyan-300/50 bg-cyan-300/10 font-bold' : ''}`}>{label}</button>)}
        </div>}
        {rows.length ? <div className="overflow-x-auto rounded-xl border border-white/10" tabIndex="0" role="region" aria-label="جدول قابل پیمایش دارایی‌های دوایکس">
          <table className="w-full min-w-[500px] text-right text-xs sm:text-sm">
            <thead className="bg-white/5 text-slate-200"><tr><th scope="col" className="px-3 py-3">نماد / شرکت</th><th scope="col" className="px-3 py-3">وزن فعلی</th>{changes && <th scope="col" className="px-3 py-3">وزن قبلی</th>}{comparing && <th scope="col" className="px-3 py-3">تغییر وزن</th>}<th scope="col" className="px-3 py-3">تعداد سهام</th><th scope="col" className="px-3 py-3">ارزش بازار<br /><span className="text-[10px] text-slate-400">میلیارد تومان</span></th></tr></thead>
            <tbody className="divide-y divide-white/5">{rows.map((row) => <tr key={row.key} className="hover:bg-white/5"><th scope="row" className="px-3 py-2.5"><span className="text-white">{row.symbol || row.name}</span>{row.symbol && <span className="mt-1 block text-[10px] font-normal text-slate-400">{row.name}</span>}{changes && row.change && <span className={`mt-1 block text-[10px] ${row.change === 'added' ? 'text-emerald-300' : 'text-rose-300'}`}>{row.change === 'added' ? 'اضافه‌شده به گزارش' : 'حذف‌شده از گزارش'}</span>}</th><td className="px-3 py-2.5 font-bold tabular-nums text-cyan-200"><bdi>{pct(row.assetPct)}</bdi></td>{changes && <td className="px-3 py-2.5 tabular-nums"><bdi>{pct(row.previousWeight)}</bdi></td>}{comparing && <td className="px-3 py-2.5 tabular-nums"><Delta value={row.delta} /></td>}<td className="px-3 py-2.5 tabular-nums"><bdi>{fmt(row.quantity)}</bdi></td><td className="px-3 py-2.5 tabular-nums"><bdi>{fmt(row.marketValue == null ? null : row.marketValue / 1e10)}</bdi></td></tr>)}</tbody>
          </table>
        </div> : <p className="py-6 text-sm text-slate-300">ردیفی برای نمایش پیدا نشد.</p>}
        <p className="mt-4 text-xs leading-6 text-slate-400">تغییر وزن بر حسب واحد درصد است و به‌تنهایی نشانهٔ خرید یا فروش نیست. جدول فقط سهام گزارش‌شده را نشان می‌دهد و قیمت‌ها مربوط به پایان دورهٔ گزارش‌اند.</p>
      </section>
    </>}
  </main>
}
