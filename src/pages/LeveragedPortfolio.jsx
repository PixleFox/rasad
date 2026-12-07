import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ChevronDown, ChevronUp, Download, Eye, Search } from 'lucide-react'
import { exportRowsToCsv } from '../lib/tableExport'
import PhoneCaptureModal from '../components/PhoneCaptureModal'
import { getSavedExportPhone, recordExportLead, saveExportPhone } from '../lib/exportLeads'

const faNum = (value, digits = 0) => Number.isFinite(Number(value))
  ? Number(value).toLocaleString('fa-IR', { maximumFractionDigits: digits, minimumFractionDigits: digits })
  : '—'

const faDate = (value) => String(value || '—').replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[digit])

const normalize = (value) => String(value || '')
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/[()（）]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

const displayName = (value) => String(value || '')
  .replace(/\(\s*\)?$/g, '')
  .replace(/\(\s*/g, ' (')
  .trim()

function aggregatePortfolio(rows) {
  const fundCount = rows.length
  const funds = rows.map((row) => ({ id: String(row.fundId), symbol: row.symbol, reportEndDate: row.reportEndDate }))
  const holdings = new Map()
  rows.forEach((fund) => {
    const withinFund = new Map()
    ;(fund.holdings || []).forEach((holding) => {
      const key = normalize(holding.name)
      if (!key || !Number.isFinite(Number(holding.assetPct))) return
      const previous = withinFund.get(key)
      withinFund.set(key, previous ? { ...previous, assetPct: previous.assetPct + Number(holding.assetPct), quantity: previous.quantity + Number(holding.quantity || 0), marketValue: previous.marketValue + Number(holding.marketValue || 0) } : {
        name: displayName(holding.name), symbol: holding.symbol || null, assetPct: Number(holding.assetPct),
        quantity: Number(holding.quantity || 0), marketValue: Number(holding.marketValue || 0),
      })
    })
    withinFund.forEach((holding, key) => {
      const item = holdings.get(key) || { key, name: holding.name, symbol: holding.symbol, byFund: [] }
      item.symbol ||= holding.symbol
      item.byFund.push({ fundId: String(fund.fundId), fundSymbol: fund.symbol, ...holding })
      holdings.set(key, item)
    })
  })
  const items = [...holdings.values()].map((item) => {
    const totalWeight = item.byFund.reduce((sum, row) => sum + row.assetPct, 0)
    const max = [...item.byFund].sort((a, b) => b.assetPct - a.assetPct)[0]
    return {
      ...item,
      holderCount: item.byFund.length,
      coveragePct: fundCount ? item.byFund.length / fundCount * 100 : 0,
      aggregateWeight: fundCount ? totalWeight / fundCount : 0,
      holderAverageWeight: item.byFund.length ? totalWeight / item.byFund.length : 0,
      maxWeight: max?.assetPct || 0,
      maxFund: max?.fundSymbol || '—',
    }
  }).sort((a, b) => b.aggregateWeight - a.aggregateWeight)
  return { fundCount, funds, items }
}

function comparePortfolios(current, previous) {
  const currentByKey = new Map(current.items.map((row) => [row.key, row]))
  const previousByKey = new Map(previous.items.map((row) => [row.key, row]))
  return [...new Set([...currentByKey.keys(), ...previousByKey.keys()])].map((key) => {
    const currentRow = currentByKey.get(key)
    const previousRow = previousByKey.get(key)
    const currentWeight = currentRow?.aggregateWeight || 0
    const previousWeight = previousRow?.aggregateWeight || 0
    return {
      key,
      name: currentRow?.name || previousRow?.name || key,
      symbol: currentRow?.symbol || previousRow?.symbol || null,
      currentWeight,
      previousWeight,
      weightChange: currentWeight - previousWeight,
      currentHolderCount: currentRow?.holderCount || 0,
      previousHolderCount: previousRow?.holderCount || 0,
      holderChange: (currentRow?.holderCount || 0) - (previousRow?.holderCount || 0),
      changeStatus: !previousRow ? 'new' : !currentRow ? 'exited' : 'changed',
    }
  }).sort((a, b) => Math.abs(b.weightChange) - Math.abs(a.weightChange))
}

function DeltaBadge({ value, suffix = ' واحد درصد' }) {
  if (!Number.isFinite(value)) return <span className="text-text-muted">—</span>
  const color = value > 0 ? 'text-rose-300' : value < 0 ? 'text-cyan-300' : 'text-text-muted'
  return <span className={`tabular-nums ${color}`} style={{ fontWeight: 900 }}>{value > 0 ? '+' : ''}{faNum(value, 2)}{suffix}</span>
}

function MetricCard({ label, value, hint }) {
  return <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4"><p className="text-xs text-text-muted">{label}</p><strong className="mt-2 block text-2xl text-white tabular-nums" style={{ fontWeight: 950 }}>{value}</strong><p className="mt-1 text-[0.68rem] leading-5 text-text-muted/75">{hint}</p></div>
}

function RankedBars({ rows, max }) {
  return <div className="space-y-3">{rows.map((row, index) => <div key={row.key} className="grid grid-cols-[1fr_auto] items-center gap-3"><div><div className="mb-1.5 flex items-center justify-between gap-3 text-xs"><span className="truncate text-text-primary"><b className="ml-2 text-neon-pink">{faNum(index + 1)}</b>{row.name}</span><span className="shrink-0 tabular-nums text-white" style={{ fontWeight: 900 }}>{faNum(row.aggregateWeight, 2)}٪</span></div><div className="h-2 overflow-hidden rounded-full bg-white/[0.055]"><div className="h-full rounded-full bg-neon-pink" style={{ width: `${Math.max(2, row.aggregateWeight / max * 100)}%` }} /></div></div><span className="rounded-full border border-white/[0.08] bg-white/[0.035] px-2 py-1 text-[0.65rem] text-text-muted">{faNum(row.holderCount)} صندوق</span></div>)}</div>
}

function PortfolioHeatmap({ rows, funds }) {
  const max = Math.max(1, ...rows.flatMap((row) => row.byFund.map((item) => item.assetPct)))
  return <><div className="space-y-2 md:hidden">{rows.map((row) => <article key={row.key} className="rounded-xl border border-white/[0.07] bg-black/15 p-3"><div className="flex items-center justify-between gap-2"><strong className="min-w-0 truncate text-xs text-white">{row.name}</strong><span className="shrink-0 text-xs text-neon-pink">{faNum(row.aggregateWeight, 2)}٪</span></div><div className="mt-2 flex flex-wrap gap-1">{[...row.byFund].sort((a, b) => b.assetPct - a.assetPct).slice(0, 4).map((item) => <span key={item.fundId} className="rounded-md bg-white/[0.05] px-2 py-1 text-[0.58rem] text-text-muted"><b className="ml-1 text-neon-cyan">{item.fundSymbol}</b>{faNum(item.assetPct, 1)}٪</span>)}</div></article>)}</div><div className="hidden overflow-x-auto md:block"><div className="min-w-[820px]"><div className="grid items-end gap-1" style={{ gridTemplateColumns: `minmax(190px, 1fr) repeat(${funds.length}, minmax(55px, .36fr))` }}><span /><>{funds.map((fund) => <Link key={fund.id} to={`/fund/${encodeURIComponent(fund.symbol)}`} className="pb-2 text-center text-[0.62rem] text-text-muted hover:text-neon-cyan">{fund.symbol}</Link>)}</></div>{rows.map((row) => { const values = Object.fromEntries(row.byFund.map((item) => [item.fundId, item.assetPct])); return <div key={row.key} className="grid items-center gap-1 border-t border-white/[0.035] py-1" style={{ gridTemplateColumns: `minmax(190px, 1fr) repeat(${funds.length}, minmax(55px, .36fr))` }}><span className="truncate pl-3 text-xs text-text-primary">{row.name}</span>{funds.map((fund) => { const value = values[fund.id]; const alpha = Number.isFinite(value) ? .14 + (value / max * .76) : .025; return <span key={fund.id} title={`${fund.symbol}: ${Number.isFinite(value) ? `${faNum(value, 2)}٪` : 'ندارد'}`} className="grid h-8 place-items-center rounded-md text-[0.61rem] tabular-nums" style={{ background: Number.isFinite(value) ? `rgba(255,107,158,${alpha})` : 'rgba(255,255,255,.018)', color: Number.isFinite(value) ? '#fff' : 'rgba(148,163,184,.28)' }}>{Number.isFinite(value) ? faNum(value, 1) : '·'}</span>})}</div>})}</div></div></>
}

export default function LeveragedPortfolio() {
  const [payload, setPayload] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [minimumHolders, setMinimumHolders] = useState(2)
  const [sort, setSort] = useState('aggregateWeight')
  const [expanded, setExpanded] = useState(null)
  const [phoneModalOpen, setPhoneModalOpen] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/leveraged-portfolios/latest', { headers: { Accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error()))
      .then((data) => { if (!cancelled) setPayload(data) })
      .catch(() => { if (!cancelled) setError('دریافت داده پورتفوی صندوق‌های اهرمی موقتاً انجام نشد.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const model = useMemo(() => aggregatePortfolio(payload?.rows || []), [payload])
  const previousModel = useMemo(() => aggregatePortfolio(payload?.previousRows || []), [payload])
  const comparison = useMemo(() => comparePortfolios(model, previousModel), [model, previousModel])
  const meaningfulChanges = comparison.filter((row) => Math.abs(row.weightChange) >= 0.005 || row.changeStatus !== 'changed')
  const newPositions = comparison.filter((row) => row.changeStatus === 'new').length
  const exitedPositions = comparison.filter((row) => row.changeStatus === 'exited').length
  const shared = model.items.filter((row) => row.holderCount >= 2)
  const majority = model.items.filter((row) => row.holderCount >= Math.ceil(model.fundCount / 2))
  const topTenWeight = model.items.slice(0, 10).reduce((sum, row) => sum + row.aggregateWeight, 0)
  const topRows = model.items.slice(0, 12)
  const barMax = Math.max(1, ...topRows.map((row) => row.aggregateWeight))
  const filtered = useMemo(() => {
    const needle = normalize(query)
    return model.items.filter((row) => row.holderCount >= minimumHolders && (!needle || normalize(`${row.name} ${row.symbol || ''}`).includes(needle))).sort((a, b) => {
      if (sort === 'holderCount') return b.holderCount - a.holderCount || b.aggregateWeight - a.aggregateWeight
      if (sort === 'maxWeight') return b.maxWeight - a.maxWeight
      return b.aggregateWeight - a.aggregateWeight
    })
  }, [model.items, minimumHolders, query, sort])

  const exportExcel = (phone) => {
    setExportBusy(true)
    Promise.resolve(recordExportLead({
      phone,
      page: window.location.pathname,
      fileName: `leveraged-portfolio-${payload?.requestedReportEndDate || 'latest'}`,
    })).catch(() => {}).finally(() => {
      setExportBusy(false)
      setPhoneModalOpen(false)
      exportRowsToCsv({
    fileName: `leveraged-portfolio-${payload?.requestedReportEndDate || 'latest'}`,
    rows: filtered,
    columns: [
      { label: 'رتبه', exportValue: (_row, index) => index + 1 },
      { label: 'سهم', exportValue: (row) => row.name },
      { label: 'تعداد صندوق دارنده', exportValue: (row) => row.holderCount },
      { label: 'وزن در سبد تجمیعی (درصد)', exportValue: (row) => row.aggregateWeight },
      { label: 'میانگین وزن بین دارندگان (درصد)', exportValue: (row) => row.holderAverageWeight },
      { label: 'بیشترین وزن (درصد)', exportValue: (row) => row.maxWeight },
      { label: 'صندوق با بیشترین وزن', exportValue: (row) => row.maxFund },
      { label: 'صندوق‌های دارنده', exportValue: (row) => row.byFund.map((item) => `${item.fundSymbol}: ${item.assetPct.toFixed(2)}%`).join(' | ') },
    ],
      })
    })
  }

  const handleExcelExport = () => {
    if (!filtered.length || exportBusy) return
    const savedPhone = getSavedExportPhone()
    if (savedPhone) exportExcel(savedPhone)
    else setPhoneModalOpen(true)
  }

  return <main className="relative overflow-hidden px-3 pb-20 pt-20 sm:px-4 sm:pt-28 lg:pt-32"><div className="pointer-events-none absolute inset-0 opacity-40" style={{ background: 'radial-gradient(circle at 78% 10%, rgba(255,59,107,.17), transparent 30%), radial-gradient(circle at 15% 55%, rgba(124,58,237,.12), transparent 34%)' }} /><div className="relative z-10 mx-auto max-w-7xl">
    <PhoneCaptureModal open={phoneModalOpen} busy={exportBusy} onClose={() => setPhoneModalOpen(false)} onSubmit={(phone) => exportExcel(saveExportPhone(phone))} />
    <nav className="mb-5 text-xs text-text-muted"><Link to="/" className="hover:text-neon-cyan">رصد</Link><span className="mx-2">/</span><Link to="/funds/leveraged" className="hover:text-neon-cyan">صندوق‌های اهرمی</Link><span className="mx-2">/</span><span>پورتفوی صندوق‌های اهرمی</span></nav>
    <header className="mb-7"><span className="inline-flex rounded-full border border-neon-pink/25 bg-neon-pink/10 px-4 py-1.5 text-xs text-neon-pink" style={{ fontWeight: 850 }}>تحلیل صورت وضعیت پورتفو</span><h1 className="mt-4 text-3xl leading-tight text-white sm:text-5xl" style={{ fontWeight: 950 }}>پورتفوی <span className="text-neon-pink">صندوق‌های اهرمی</span></h1><p className="mt-4 max-w-3xl text-sm leading-8 text-text-muted">ببینید ۹ صندوق اهرمی روی چه سهم‌هایی توافق دارند، وزن هر سهم در سبد برابروزن همه صندوق‌ها چقدر است و هر صندوق چه وزنی به آن داده است.</p></header>

    <a href="/two-x-fund-portfolio/" className="mb-5 inline-flex items-center gap-2 rounded-xl border border-cyan-300/25 bg-cyan-300/10 px-4 py-2 text-sm font-bold text-cyan-100 hover:border-cyan-300/60">پورتفوی صندوق دو ایکس <ArrowLeft size={14} aria-hidden="true" /></a>
    {loading && <div className="rounded-3xl border border-white/[0.07] bg-surface/55 p-12 text-center text-neon-cyan">در حال ساخت نمای تجمیعی…</div>}
    {error && <div className="rounded-3xl border border-rose-400/20 bg-rose-400/[0.06] p-6 text-sm text-rose-200">{error}</div>}
    {!loading && !error && <>
      <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5"><MetricCard label="صندوق دارای داده" value={faNum(model.fundCount)} hint={`گزارش درخواستی ${faDate(payload?.requestedReportEndDate)}`} /><MetricCard label="سهم یکتا" value={faNum(model.items.length)} hint="پس از یکسان‌سازی نام سهم‌ها" /><MetricCard label="سهم مشترک" value={faNum(shared.length)} hint="حداقل در ۲ صندوق" /><MetricCard label="اجماع اکثریت" value={faNum(majority.length)} hint={`حداقل در ${faNum(Math.ceil(model.fundCount / 2))} صندوق`} /><MetricCard label="وزن ۱۰ سهم اول" value={`${faNum(topTenWeight, 2)}٪`} hint="از سبد تجمیعی برابروزن" /></section>

      <section className="mb-5 overflow-hidden rounded-3xl border border-neon-cyan/15 bg-surface/50">
        <div className="border-b border-white/[0.07] p-5"><p className="text-[0.68rem] text-neon-cyan">صندوق‌های تحت پوشش</p><h2 className="mt-1 text-2xl text-white" style={{ fontWeight: 950 }}>لیست صندوق‌های اهرمی</h2><p className="mt-2 text-xs text-text-muted">برای دیدن ترکیب دارایی هر صندوق، پورتفوی همان صندوق را باز کنید.</p></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-sm"><thead className="bg-black/20 text-xs text-text-muted"><tr><th className="w-16 px-4 py-3 text-center">ردیف</th><th className="px-4 py-3 text-right">نام صندوق</th><th className="px-4 py-3 text-center">نماد</th><th className="px-4 py-3 text-center">تاریخ گزارش</th><th className="px-4 py-3 text-center">تعداد دارایی</th><th className="px-4 py-3 text-left">پورتفو</th></tr></thead><tbody className="divide-y divide-white/[0.045]">{(payload?.rows || []).map((fund, index) => <tr key={fund.fundId || fund.symbol} className="transition hover:bg-white/[0.025]"><td className="px-4 py-3.5 text-center text-neon-cyan" style={{ fontWeight: 900 }}>{faNum(index + 1)}</td><td className="px-4 py-3.5 text-white" style={{ fontWeight: 850 }}>{fund.fundName || fund.name || fund.symbol}</td><td className="px-4 py-3.5 text-center text-text-primary">{fund.symbol || '—'}</td><td className="px-4 py-3.5 text-center text-text-muted">{faDate(fund.reportEndDate)}</td><td className="px-4 py-3.5 text-center text-text-muted">{faNum(fund.holdings?.length || 0)}</td><td className="px-4 py-3 text-left"><Link to={`/fund/${encodeURIComponent(fund.symbol)}/`} className="inline-flex items-center gap-2 rounded-xl border border-neon-pink/30 bg-neon-pink/10 px-3.5 py-2 text-xs text-neon-pink transition hover:border-neon-pink/60 hover:bg-neon-pink/15 hover:shadow-[0_0_18px_rgba(255,59,107,.14)]" style={{ fontWeight: 850 }}><Eye className="h-4 w-4" />مشاهده پورتفو</Link></td></tr>)}</tbody></table></div>
      </section>

      <section className="mb-5 overflow-hidden rounded-3xl border border-neon-pink/15 bg-surface/50"><div className="flex flex-col gap-4 border-b border-white/[0.07] p-5 lg:flex-row lg:items-end lg:justify-between"><div><p className="text-[0.68rem] text-neon-pink">مقایسه ماهانه</p><h2 className="mt-1 text-2xl text-white" style={{ fontWeight: 950 }}>تغییر پورتفوی تجمیعی نسبت به ماه قبل</h2><p className="mt-2 text-xs leading-6 text-text-muted">مقایسه snapshot {faDate(payload?.requestedReportEndDate)} با {faDate(payload?.previousRequestedReportEndDate)}؛ تغییر وزن بر حسب واحد درصد است.</p></div><div className="flex gap-2 text-xs"><span className="rounded-full border border-rose-300/20 bg-rose-300/[0.06] px-3 py-1.5 text-rose-200">موقعیت جدید: {faNum(newPositions)}</span><span className="rounded-full border border-cyan-300/20 bg-cyan-300/[0.06] px-3 py-1.5 text-cyan-200">خروج کامل: {faNum(exitedPositions)}</span></div></div>
        {previousModel.fundCount ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead className="bg-black/20 text-xs text-text-muted"><tr><th className="px-5 py-3 text-right">سهم</th><th className="px-4 py-3 text-left">وزن ماه قبل</th><th className="px-4 py-3 text-left">وزن فعلی</th><th className="px-4 py-3 text-left">تغییر وزن</th><th className="px-4 py-3 text-center">تعداد صندوق دارنده</th><th className="px-4 py-3 text-center">وضعیت</th></tr></thead><tbody className="divide-y divide-white/[0.045]">{meaningfulChanges.slice(0, 25).map((row) => <tr key={row.key} className="hover:bg-white/[0.025]"><td className="px-5 py-3.5 text-white" style={{ fontWeight: 850 }}>{row.name}{row.symbol && <small className="mr-2 text-neon-cyan">({row.symbol})</small>}</td><td className="px-4 py-3.5 text-left tabular-nums text-text-muted">{faNum(row.previousWeight, 2)}٪</td><td className="px-4 py-3.5 text-left tabular-nums text-white">{faNum(row.currentWeight, 2)}٪</td><td className="px-4 py-3.5 text-left"><DeltaBadge value={row.weightChange} /></td><td className="px-4 py-3.5 text-center text-text-muted">{faNum(row.previousHolderCount)} ← {faNum(row.currentHolderCount)} <DeltaBadge value={row.holderChange} suffix="" /></td><td className="px-4 py-3.5 text-center">{row.changeStatus === 'new' ? <span className="text-rose-300">خرید جدید</span> : row.changeStatus === 'exited' ? <span className="text-cyan-300">خروج کامل</span> : <span className="text-text-muted">تغییر وزن</span>}</td></tr>)}</tbody></table></div> : <p className="p-6 text-sm text-text-muted">snapshot ماه قبل برای مقایسه موجود نیست.</p>}
      </section>

      <section className="mb-5 grid gap-4 lg:grid-cols-5"><div className="rounded-3xl border border-white/[0.07] bg-surface/50 p-5 lg:col-span-2"><h2 className="text-xl text-white" style={{ fontWeight: 900 }}>بزرگ‌ترین وزن‌های سبد تجمیعی</h2><p className="mb-5 mt-1 text-xs leading-6 text-text-muted">میانگین وزن هر سهم در کل ۹ صندوق؛ نداشتن سهم با وزن صفر محاسبه شده است.</p><RankedBars rows={topRows} max={barMax} /></div><div className="rounded-3xl border border-white/[0.07] bg-surface/50 p-5 lg:col-span-3"><h2 className="text-xl text-white" style={{ fontWeight: 900 }}>نقشه سهم‌های مشترک</h2><p className="mb-4 mt-1 text-xs leading-6 text-text-muted">۱۵ سهم اول بر اساس تعداد صندوق دارنده و وزن تجمیعی؛ عدد هر خانه وزن سهم در همان صندوق است.</p><PortfolioHeatmap rows={[...model.items].sort((a, b) => b.holderCount - a.holderCount || b.aggregateWeight - a.aggregateWeight).slice(0, 15)} funds={model.funds} /></div></section>

      <section className="rounded-3xl border border-white/[0.07] bg-surface/50 p-5"><div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"><div><h2 className="text-xl text-white" style={{ fontWeight: 900 }}>جدول کامل پورتفوی تجمیعی</h2><p className="mt-1 text-xs text-text-muted">روی هر ردیف بزنید تا وزن آن سهم در تک‌تک صندوق‌ها باز شود.</p></div><div className="flex flex-wrap gap-2"><label className="relative"><Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="جستجوی سهم" className="w-44 rounded-xl border border-white/[0.08] bg-black/20 py-2.5 pl-3 pr-9 text-xs text-white outline-none focus:border-neon-pink/40" /></label><select value={minimumHolders} onChange={(event) => setMinimumHolders(Number(event.target.value))} className="rounded-xl border border-white/[0.08] bg-[#101522] px-3 py-2.5 text-xs text-white"><option value="1">همه سهم‌ها</option><option value="2">مشترک در ۲+ صندوق</option><option value="5">مشترک در ۵+ صندوق</option><option value="9">مشترک در هر ۹ صندوق</option></select><select value={sort} onChange={(event) => setSort(event.target.value)} className="rounded-xl border border-white/[0.08] bg-[#101522] px-3 py-2.5 text-xs text-white"><option value="aggregateWeight">مرتب‌سازی: وزن تجمیعی</option><option value="holderCount">مرتب‌سازی: تعداد صندوق</option><option value="maxWeight">مرتب‌سازی: بیشترین وزن</option></select><button type="button" onClick={handleExcelExport} disabled={!filtered.length || exportBusy} className="inline-flex items-center gap-2 rounded-xl border border-neon-green/30 bg-neon-green/10 px-3 py-2.5 text-xs text-neon-green transition hover:border-neon-green/60 hover:bg-neon-green/15 disabled:cursor-not-allowed disabled:opacity-50"><Download className="h-4 w-4" />{exportBusy ? 'در حال ثبت…' : 'خروجی اکسل'}</button></div></div>
        <div className="mt-5 overflow-x-auto rounded-2xl border border-white/[0.06]"><table className="w-full min-w-[850px] text-sm"><thead className="bg-white/[0.04] text-xs text-text-muted"><tr><th className="px-4 py-3 text-right">سهم</th><th className="px-4 py-3 text-center">صندوق دارنده</th><th className="px-4 py-3 text-left">وزن تجمیعی</th><th className="px-4 py-3 text-left">میانگین بین دارندگان</th><th className="px-4 py-3 text-left">بیشترین وزن</th><th className="w-10" /></tr></thead><tbody className="divide-y divide-white/[0.045]">{filtered.map((row) => <Fragment key={row.key}><tr onClick={() => setExpanded(expanded === row.key ? null : row.key)} className="cursor-pointer hover:bg-white/[0.025]"><td className="px-4 py-3.5 text-white" style={{ fontWeight: 800 }}>{row.name}{row.symbol && <span className="mr-2 text-[0.65rem] text-neon-cyan">({row.symbol})</span>}</td><td className="px-4 py-3.5 text-center"><span className="rounded-full border border-neon-pink/20 bg-neon-pink/[0.07] px-2.5 py-1 text-xs text-neon-pink">{faNum(row.holderCount)} از {faNum(model.fundCount)}</span></td><td className="px-4 py-3.5 text-left tabular-nums text-white" style={{ fontWeight: 900 }}>{faNum(row.aggregateWeight, 2)}٪</td><td className="px-4 py-3.5 text-left tabular-nums text-text-primary">{faNum(row.holderAverageWeight, 2)}٪</td><td className="px-4 py-3.5 text-left"><span className="tabular-nums text-text-primary">{faNum(row.maxWeight, 2)}٪</span><small className="mr-2 text-text-muted">{row.maxFund}</small></td><td className="pl-3 text-text-muted">{expanded === row.key ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</td></tr>{expanded === row.key && <tr><td colSpan="6" className="bg-black/15 px-4 py-4"><div className="flex flex-wrap gap-2">{[...row.byFund].sort((a, b) => b.assetPct - a.assetPct).map((item) => <Link key={item.fundId} to={`/fund/${encodeURIComponent(item.fundSymbol)}/`} className="rounded-xl border border-white/[0.07] bg-white/[0.035] px-3 py-2 text-xs text-text-muted hover:border-neon-cyan/20 hover:text-white"><b className="ml-2 text-neon-cyan">{item.fundSymbol}</b>{faNum(item.assetPct, 2)}٪</Link>)}</div></td></tr>}</Fragment>)}</tbody></table>{!filtered.length && <p className="p-8 text-center text-sm text-text-muted">سهمی با این فیلتر پیدا نشد.</p>}</div>
      </section>
      <section className="mt-5 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-5 text-xs leading-7 text-text-muted"><h2 className="text-sm text-white" style={{ fontWeight: 900 }}>روش محاسبه</h2><p className="mt-1">وزن تجمیعی هر سهم برابر جمع درصد آن سهم در همه صندوق‌ها تقسیم بر {faNum(model.fundCount)} است؛ بنابراین هر صندوق در سبد مجازی وزن یکسان دارد. مشتقات از جدول سهام حذف شده‌اند. تاریخ واقعی گزارش هر صندوق در صفحه داخلی آن نمایش داده می‌شود.</p></section>
    </>}
    <Link to="/funds/leveraged" className="mt-5 inline-flex items-center gap-2 text-xs text-neon-cyan">مقایسه بازدهی و حباب صندوق‌های اهرمی <ArrowLeft className="h-4 w-4" /></Link>
  </div></main>
}
