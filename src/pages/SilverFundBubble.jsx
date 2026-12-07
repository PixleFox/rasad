import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpDown, ChevronDown, ChevronUp, Download, RefreshCw } from 'lucide-react'
import { commoditySubtype } from '../lib/commodity'
import { fetchFundCompare, fundPagePath, todayISO } from '../lib/fipiran'
import { useMarketBubbles } from '../hooks/useMarketBubbles'
import { useSilverPortfolioMetrics } from '../hooks/useSilverPortfolioMetrics'
import { exportRowsToCsv } from '../lib/tableExport'
import { BubbleComparisonChart } from './GoldFundBubble'

const faNum = (value, digits = 0) => Number.isFinite(Number(value))
  ? Number(value).toLocaleString('fa-IR', { maximumFractionDigits: digits, minimumFractionDigits: digits })
  : '—'
const faDate = (value) => value ? String(value).replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[digit]) : '—'
const color = (value) => !Number.isFinite(value) ? '#94a3b8' : value > 0 ? '#fda4af' : value < 0 ? '#67e8f9' : '#fff'
const Bubble = ({ value }) => <b className="tabular-nums" style={{ color: color(value), fontWeight: 900 }}>{Number.isFinite(value) ? `${value > 0 ? '+' : ''}${faNum(value, 2)}٪` : '—'}</b>
const Allocation = ({ value, change }) => <span className="inline-flex flex-col tabular-nums"><b className="text-slate-100">{Number.isFinite(value) ? `${faNum(value, 2)}٪` : '—'}</b>{Number.isFinite(change) && <small className={change > 0 ? 'text-rose-300' : change < 0 ? 'text-cyan-300' : 'text-text-muted'}>{change > 0 ? '+' : ''}{faNum(change, 2)} واحد درصد</small>}</span>

const SILVER_BUBBLE_METRICS = [
  { key: 'marketBubble', label: 'حباب NAV', description: 'اختلاف قیمت معامله با NAV ابطال' },
  { key: 'intrinsicBubble', label: 'حباب ذاتی', description: 'اثر وزنی حباب شمش نقره در پورتفو' },
  { key: 'totalSilverBubble', label: 'حباب کل', description: 'جمع حباب NAV و حباب ذاتی' },
]

export default function SilverFundBubble() {
  const [snapshot, setSnapshot] = useState({ funds: [], date: null })
  const [loading, setLoading] = useState(true)
  const [sort, setSort] = useState({ key: 'totalSilverBubble', direction: 'asc' })

  useEffect(() => {
    let cancelled = false
    fetchFundCompare(todayISO()).then((data) => { if (!cancelled) setSnapshot(data) }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const silverFunds = useMemo(() => snapshot.funds.filter((fund) =>
    fund.type === 5 && fund.isETF && fund.symbol && fund.insCode && commoditySubtype(fund) === 'silver'
  ), [snapshot.funds])
  const marketRows = useMarketBubbles(silverFunds)
  const enriched = useSilverPortfolioMetrics(marketRows, true)
  const rows = useMemo(() => [...enriched].sort((a, b) => {
    if (sort.key === 'name') return String(a.symbol).localeCompare(String(b.symbol), 'fa') * (sort.direction === 'asc' ? 1 : -1)
    const av = Number(a[sort.key]); const bv = Number(b[sort.key])
    if (!Number.isFinite(av)) return 1
    if (!Number.isFinite(bv)) return -1
    return (av - bv) * (sort.direction === 'asc' ? 1 : -1)
  }), [enriched, sort])
  const changeSort = (key) => setSort((current) => current.key === key ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' })
  const columns = [
    ['name', 'صندوق'], ['marketPrice', 'آخرین قیمت'], ['marketRedemptionNav', 'NAV ابطال'],
    ['marketBubble', 'حباب NAV'], ['silverBarAssetPct', 'درصد شمش نقره'],
    ['intrinsicBubble', 'حباب ذاتی'], ['totalSilverBubble', 'حباب کل'],
    ['impliedDollarRate', 'دلار ضمنی'], ['silverPortfolioReportDate', 'تاریخ پورتفو'],
  ]
  const validTotal = rows.filter((row) => Number.isFinite(row.totalSilverBubble))
  const lowest = [...validTotal].sort((a, b) => a.totalSilverBubble - b.totalSilverBubble)[0]
  const highest = [...validTotal].sort((a, b) => b.totalSilverBubble - a.totalSilverBubble)[0]
  const lowestNav = [...rows].filter((row) => Number.isFinite(row.marketBubble)).sort((a, b) => a.marketBubble - b.marketBubble)[0]
  const portfolioDate = rows.find((row) => row.silverPortfolioRequestedDate)?.silverPortfolioRequestedDate
  const priceDate = rows.find((row) => row.silverPriceDate)?.silverPriceDate
  const underlyingBubble = rows.find((row) => Number.isFinite(row.silverUnderlyingBubble))?.silverUnderlyingBubble
  const changes = rows.filter((row) => Number.isFinite(row.silverBarAssetPctChange))
  const exportCsv = () => exportRowsToCsv({
    fileName: 'silver-fund-bubble-today', rows,
    columns: [
      { label: 'نماد', exportValue: (row) => row.symbol }, { label: 'نام', exportValue: (row) => row.name },
      { label: 'حباب NAV', exportValue: (row) => row.marketBubble }, { label: 'درصد شمش نقره', exportValue: (row) => row.silverBarAssetPct },
      { label: 'حباب ذاتی', exportValue: (row) => row.intrinsicBubble }, { label: 'حباب کل', exportValue: (row) => row.totalSilverBubble },
      { label: 'تاریخ پورتفو', exportValue: (row) => row.silverPortfolioReportDate },
    ],
  })

  return <div dir="rtl" className="min-h-screen bg-[#070b12] text-text-primary">
    <main className="mx-auto max-w-[1480px] px-3 pb-20 pt-24 sm:px-6 lg:px-8">
      <nav className="mb-5 flex gap-2 text-xs text-text-muted"><Link to="/funds/commodity/" className="hover:text-cyan-300">صندوق‌های کالایی</Link><span>/</span><span>حباب صندوق نقره</span></nav>
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs text-slate-300">داده زنده بازار و صورت‌وضعیت ماهانه کدال</p><h1 className="mt-2 text-3xl text-white sm:text-4xl" style={{ fontWeight: 950 }}>حباب صندوق‌های نقره امروز</h1><p className="mt-3 text-xs text-text-muted">پورتفو: {faDate(portfolioDate)} · قیمت شمش نقره بورس کالا: {faDate(priceDate)}</p></div><button type="button" onClick={() => window.location.reload()} className="inline-flex h-11 w-fit items-center gap-2 rounded-xl border border-white/10 px-4 text-xs"><RefreshCw size={15} />تازه‌سازی</button></header>

      <section className="mt-6 grid gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-4">{[
        ['صندوق نقره', faNum(rows.length)], ['دارای حباب NAV', `${faNum(rows.filter((row) => Number.isFinite(row.marketBubble)).length)} از ${faNum(rows.length)}`],
        ['دارای حباب کل', `${faNum(validTotal.length)} از ${faNum(rows.length)}`], ['حباب شمش نقره', Number.isFinite(underlyingBubble) ? `${underlyingBubble > 0 ? '+' : ''}${faNum(underlyingBubble, 2)}٪` : '—'],
      ].map(([label, value]) => <div key={label} className="bg-[#0c131d] p-5"><span className="text-[0.68rem] text-text-muted">{label}</span><strong className="mt-2 block text-lg text-white">{loading ? '…' : value}</strong></div>)}</section>

      <section className="mt-6 rounded-2xl border border-white/[0.08] bg-[#0c131d] p-4 sm:p-6"><div className="mb-5"><p className="text-[0.68rem] text-slate-300">مقایسه تصویری</p><h2 className="mt-1 text-2xl text-white" style={{ fontWeight: 950 }}>نمودار حباب همه صندوق‌های نقره</h2></div>{rows.length ? <BubbleComparisonChart rows={rows} metrics={SILVER_BUBBLE_METRICS} assetLabel="نقره" /> : <p className="py-16 text-center text-sm text-text-muted">در حال دریافت داده…</p>}</section>

      <section className="mt-6 grid gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-3">{[
        ['کمترین حباب کل', lowest, lowest?.totalSilverBubble], ['کمترین حباب NAV', lowestNav, lowestNav?.marketBubble], ['بیشترین حباب کل', highest, highest?.totalSilverBubble],
      ].map(([label, fund, value]) => <Link key={label} to={fund ? fundPagePath(fund) : '#'} className="bg-[#0c131d] p-5 hover:bg-[#111b27]"><span className="text-[0.68rem] text-text-muted">{label}</span><div className="mt-4 flex justify-between gap-3"><strong className="text-white">{fund?.symbol || '—'}</strong><Bubble value={value} /></div></Link>)}</section>

      <section className="mt-8 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c131d]"><div className="flex items-center justify-between gap-4 border-b border-white/[0.07] p-5"><div><p className="text-[0.68rem] text-slate-300">مقایسه ماهانه</p><h2 className="mt-1 text-xl text-white" style={{ fontWeight: 950 }}>تغییر سهم شمش نقره نسبت به ماه قبل</h2></div></div>{changes.length ? <div className="overflow-x-auto"><table className="w-full text-xs"><thead className="bg-black/20 text-text-muted"><tr><th className="p-3 text-right">صندوق</th><th className="p-3">ماه قبل</th><th className="p-3">فعلی / تغییر</th><th className="p-3">تاریخ گزارش</th></tr></thead><tbody>{changes.map((row) => <tr key={row.insCode} className="border-t border-white/[0.05]"><td className="p-3 text-white">{row.symbol}</td><td className="p-3 text-center">{faNum(row.previousSilverBarAssetPct, 2)}٪</td><td className="p-3 text-center"><Allocation value={row.silverBarAssetPct} change={row.silverBarAssetPctChange} /></td><td className="p-3 text-center text-text-muted">{faDate(row.previousSilverPortfolioReportDate)} ← {faDate(row.silverPortfolioReportDate)}</td></tr>)}</tbody></table></div> : <p className="p-6 text-sm text-text-muted">پس از ثبت دومین ماه، تغییرات ماهانه اینجا نمایش داده می‌شود.</p>}</section>

      <section className="mt-8 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c131d]"><div className="flex flex-col gap-4 border-b border-white/[0.07] p-5 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-2xl text-white" style={{ fontWeight: 950 }}>جدول حباب صندوق‌های نقره</h2><p className="mt-2 text-xs text-text-muted">حباب کل = حباب NAV + حباب ذاتی</p></div><button type="button" onClick={exportCsv} disabled={!rows.length} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-200 px-4 text-xs text-slate-950 disabled:opacity-50" style={{ fontWeight: 900 }}><Download size={15} />خروجی اکسل</button></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-xs"><thead className="bg-black/20 text-text-muted"><tr>{columns.map(([key, label]) => <th key={key} className="p-2"><button type="button" onClick={() => changeSort(key)} className={`inline-flex items-center gap-1 p-2 ${sort.key === key ? 'text-slate-100' : ''}`}>{label}{sort.key === key ? (sort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />) : <ArrowUpDown size={13} className="opacity-40" />}</button></th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.insCode} className="border-t border-white/[0.05] hover:bg-white/[0.025]"><td className="p-4"><Link to={fundPagePath(row)} state={{ fund: row }} className="text-white hover:text-cyan-200"><b className="ml-2 rounded-lg bg-slate-300/10 px-2 py-1 text-slate-200">{row.symbol}</b>{row.name}</Link></td><td className="p-4 text-center">{faNum(row.marketPrice)}</td><td className="p-4 text-center">{faNum(row.marketRedemptionNav)}</td><td className="p-4 text-center"><Bubble value={row.marketBubble} /></td><td className="p-4 text-center"><Allocation value={row.silverBarAssetPct} change={row.silverBarAssetPctChange} /></td><td className="p-4 text-center"><Bubble value={row.intrinsicBubble} /></td><td className="p-4 text-center"><Bubble value={row.totalSilverBubble} /></td><td className="p-4 text-center text-slate-200">{Number.isFinite(row.impliedDollarRate) ? `${faNum(Math.round(row.impliedDollarRate))} تومان` : '—'}</td><td className="p-4 text-center text-text-muted">{faDate(row.silverPortfolioReportDate)}</td></tr>)}</tbody></table></div>
      </section>

      <section className="mt-8 grid gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.08] lg:grid-cols-2"><article className="bg-[#0c131d] p-6"><h2 className="text-xl text-white" style={{ fontWeight: 900 }}>روش محاسبه حباب صندوق نقره</h2><p className="mt-4 text-sm leading-8 text-text-muted">حباب ذاتی از ضرب درصد شمش نقره موجود در آخرین صورت‌وضعیت پورتفو در حباب شمش نقره بورس کالا به دست می‌آید. حباب شمش، فاصله قیمت گواهی سپرده نقره با ارزش جهانی نقره بر مبنای اونس و دلار است.</p></article><article className="bg-[#0c131d] p-6"><h2 className="text-xl text-white" style={{ fontWeight: 900 }}>منابع داده</h2><p className="mt-4 text-sm leading-8 text-text-muted">قیمت و NAV صندوق از بازار، ترکیب دارایی از فایل ماهانه کدال، قیمت شمش نقره از بورس کالای ایران و قیمت جهانی از اونس نقره دریافت می‌شود. داده‌های بازار و مبنای حباب هر ساعت بازخوانی می‌شوند.</p></article></section>
    </main>
  </div>
}
