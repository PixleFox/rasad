import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownUp, Building2, ExternalLink, RefreshCw, Search } from 'lucide-react'
import { faNum, fundPagePath, todayISO, toJalali } from '../lib/fipiran'
import { normalizeFundWebsiteUrl } from '../lib/fundWebsite'
import { BANK_PAGE_TITLE, bankFundRows, sortBankFunds } from '../lib/bankFixedIncome'
import initialAudit from '../data/verifiedFixedIncomeDeclaredRates.json'

const percent = value => value == null || !Number.isFinite(value) ? '—' : `${faNum(value.toFixed(2))}٪`
const hemat = value => value > 0 ? faNum((value / 1e13).toLocaleString('en-US', { maximumFractionDigits: 2 })) : '—'
const clean = value => String(value || '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim()
const payment = f => f.dividendMonths === 1 ? 'پرداخت ماهانه' : f.dividendMonths === 0 ? 'بدون تقسیم سود' : f.dividendMonths ? `هر ${faNum(f.dividendMonths)} ماه` : 'نامشخص'

function Rate({ value, muted = false }) {
  return <span dir="ltr" className={`inline-block whitespace-nowrap tabular-nums ${muted ? 'text-slate-200' : 'text-emerald-200'}`} style={{ fontWeight: 850 }}>{percent(value)}</span>
}

export default function BankFixedIncome() {
  const [payload, setPayload] = useState(null)
  const [audit, setAudit] = useState(initialAudit)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const [query, setQuery] = useState('')
  const [bank, setBank] = useState('all')
  const [method, setMethod] = useState('all')
  const [monthlyOnly, setMonthlyOnly] = useState(false)
  const [sort, setSort] = useState({ key: 'compound', direction: 'desc' })
  const loaded = useRef(false)
  const today = todayISO()

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    let pending = false
    const load = async () => {
      if (pending) return
      pending = true
      setLoading(true)
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
        const response = await fetch(`/api/funds/compare?date=${todayISO()}`, { signal, cache: 'no-store' })
        if (!response.ok) throw new Error('دریافت اطلاعات صندوق‌ها ناموفق بود')
        const data = await response.json()
        if (!Array.isArray(data.items)) throw new Error('پاسخ اطلاعات صندوق‌ها معتبر نیست')
        if (active) { setPayload(data); loaded.current = true; setError('') }
        // Kept outside the JS bundle so a refreshed audit can be published
        // without rebuilding the page. Expired entries are never shown.
        try {
          const rates = await fetch('/data/fixed-income-declared-rates.json', { signal: controller.signal, cache: 'no-store' })
          if (rates.ok) {
            const next = await rates.json()
            if (active && next.checkedAt && next.rates) setAudit(next)
          }
        } catch { /* Keep dated, expiry-checked audit when its endpoint is unavailable. */ }
      } catch (err) {
        if (active && err.name !== 'AbortError') setError(loaded.current ? 'به‌روزرسانی انجام نشد؛ آخرین داده دریافت‌شده نمایش داده می‌شود.' : err.message)
      } finally { pending = false; if (active) setLoading(false) }
    }
    load()
    const tick = () => { if (document.visibilityState === 'visible') load() }
    const timer = window.setInterval(tick, 60000)
    document.addEventListener('visibilitychange', tick)
    return () => { active = false; controller.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [refresh])

  const allRows = useMemo(() => bankFundRows(payload?.items, audit, today), [payload, audit, today])
  const banks = useMemo(() => [...new Set(allRows.map(f => f.affiliation.bank))].sort((a, b) => a.localeCompare(b, 'fa')), [allRows])
  const rows = useMemo(() => sortBankFunds(allRows.filter(f =>
    (bank === 'all' || f.affiliation.bank === bank) &&
    (method === 'all' || (method === 'etf' ? f.isETF : !f.isETF)) &&
    (!monthlyOnly || f.dividendMonths === 1) &&
    clean(`${f.name} ${f.smallSymbolName || ''} ${f.manager} ${f.affiliation.bank}`).includes(clean(query))
  ), sort.key, sort.direction), [allRows, bank, method, monthlyOnly, query, sort])
  const best = [...allRows].filter(f => f.compound != null).sort((a, b) => b.compound - a.compound)[0]
  const sortBy = key => setSort(current => ({ key, direction: current.key === key && current.direction === 'desc' ? 'asc' : 'desc' }))
  const sortHeader = (label, key) => <button type="button" className="inline-flex items-center gap-1.5 text-right" onClick={() => sortBy(key)} aria-label={`مرتب‌سازی بر اساس ${label}`}>
    {label}<ArrowDownUp size={13} className={sort.key === key ? 'text-emerald-200' : 'opacity-40'} />
  </button>
  const declaration = f => f.announcement ? <a href={f.announcement.source} target="_blank" rel="noopener noreferrer" className="inline-flex flex-col gap-1 text-amber-200 underline decoration-amber-200/25 underline-offset-4" title={`${f.announcement.note}؛ بررسی ${toJalali(f.announcement.checkedAt)}`}>
    <span>{percent(f.announcement.rate)} <ExternalLink size={11} className="inline" /></span>
    <span className="text-[10px] text-slate-300">{f.announcement.forecast ? 'پیش‌بینی مدیر' : 'اعلام‌شده'}{f.announcement.effective ? ' · مؤثر' : ' · نوع نرخ در منبع'}</span>
  </a> : <span className="text-xs text-slate-400">تأیید به‌روز ندارد</span>
  const purchase = f => {
    const site = normalizeFundWebsiteUrl(f.websiteAddress)
    return <div className="space-y-1 text-xs"><span>{f.isETF ? 'از طریق کارگزاری' : 'از طریق سایت صندوق'}</span>{site && <a className="block text-cyan-200 hover:underline" href={site} target="_blank" rel="noopener noreferrer">سایت رسمی <ExternalLink size={11} className="inline" /></a>}</div>
  }

  return <main dir="rtl" className="min-h-screen px-3 pb-16 pt-24 sm:px-6 sm:pt-28">
    <div className="mx-auto max-w-[1500px]">
      <header className="relative overflow-hidden rounded-3xl border border-cyan-200/15 bg-gradient-to-bl from-cyan-300/[0.08] via-surface to-emerald-300/[0.04] p-5 sm:p-8">
        <div className="mb-3 flex items-center gap-2 text-xs text-cyan-200"><Building2 size={16} /> مقایسه زنده صندوق‌های درآمد ثابت بانکی</div>
        <h1 className="text-2xl leading-relaxed text-white sm:text-4xl" style={{ fontWeight: 950 }}>{BANK_PAGE_TITLE}</h1>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-slate-300">فقط صندوق‌های درآمد ثابت مرتبط با بانک‌ها و گروه‌های بانکی؛ مقایسه سود ساده و مرکب، نرخ اعلامی، اندازه صندوق و روش خرید در یک جدول.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-slate-300">
          <span className="inline-flex items-center gap-2"><i className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> به‌روزرسانی خودکار هر دقیقه</span>
          <span>دریافت: {payload?.fetchedAt ? toJalali(payload.fetchedAt.slice(0, 10)) : 'در حال دریافت'}</span>
          <button type="button" onClick={() => setRefresh(n => n + 1)} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 hover:bg-white/5 disabled:opacity-50"><RefreshCw size={13} className={loading ? 'animate-spin' : ''} />به‌روزرسانی</button>
        </div>
      </header>

      <section className="my-4 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="خلاصه صندوق‌ها">
        {[
          ['صندوق بانکی', payload ? faNum(allRows.length) : '—'],
          ['بانک / گروه مرتبط', payload ? faNum(banks.length) : '—'],
          ['دارای پرداخت ماهانه', payload ? faNum(allRows.filter(f => f.dividendMonths === 1).length) : '—'],
          ['بیشترین مرکب سالانه‌شده از ماه اخیر', percent(best?.compound)],
        ].map(([label, value]) => <div key={label} className="rounded-2xl border border-white/[0.07] bg-surface/60 p-4"><p className="text-[11px] leading-6 text-slate-400">{label}</p><p className="mt-1 text-xl text-white" style={{ fontWeight: 900 }}>{value}</p></div>)}
      </section>

      <section className="overflow-hidden rounded-2xl border border-white/10 bg-surface/60" aria-label="جدول مقایسه صندوق‌های بانکی">
        <div className="space-y-4 border-b border-white/10 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold text-white">جدول نرخ و بازده صندوق‌های بانکی</h2><span className="text-xs text-slate-400">{faNum(rows.length)} صندوق · مرتب‌شده بر اساس {({compound:'بازده مرکب',simple:'بازده ساده',annualReturn:'بازده یک‌ساله',aum:'اندازه صندوق',declared:'نرخ اعلامی'})[sort.key]} {sort.direction === 'desc' ? 'نزولی' : 'صعودی'}</span></div>
          <div className="flex flex-wrap items-center gap-2 lg:hidden"><label className="text-xs text-slate-300">مرتب‌سازی <select aria-label="مبنای مرتب‌سازی" value={sort.key} onChange={e=>setSort({key:e.target.value,direction:'desc'})} className="mr-2 rounded-lg border border-white/15 bg-space px-2 py-1.5 text-white"><option value="compound">مرکب سالانه</option><option value="simple">ساده سالانه</option><option value="annualReturn">بازده واقعی یک‌ساله</option><option value="declared">نرخ اعلامی / پیش‌بینی</option><option value="aum">اندازه صندوق</option></select></label><button type="button" onClick={()=>setSort(s=>({...s,direction:s.direction==='desc'?'asc':'desc'}))} className="rounded-lg border border-white/15 px-2 py-1.5 text-xs text-slate-200">{sort.direction==='desc'?'بیشترین به کمترین':'کمترین به بیشترین'}</button></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
            <label className="relative"><span className="sr-only">جست‌وجوی صندوق، بانک یا مدیر</span><Search size={16} className="absolute right-3 top-3 text-slate-400" /><input className="w-full rounded-xl border border-white/15 bg-space py-2.5 pl-3 pr-10 text-sm text-white outline-none focus:border-cyan-300/70" value={query} onChange={e => setQuery(e.target.value)} placeholder="جست‌وجوی صندوق، بانک یا مدیر" /></label>
            <label><span className="sr-only">بانک مرتبط</span><select className="w-full rounded-xl border border-white/15 bg-space p-2.5 text-sm text-white" value={bank} onChange={e => setBank(e.target.value)}><option value="all">همه بانک‌ها</option>{banks.map(b => <option key={b} value={b}>{b}</option>)}</select></label>
            <label><span className="sr-only">روش سرمایه‌گذاری</span><select className="w-full rounded-xl border border-white/15 bg-space p-2.5 text-sm text-white" value={method} onChange={e => setMethod(e.target.value)}><option value="all">همه روش‌های خرید</option><option value="etf">ETF · از کارگزاری</option><option value="website">صدور و ابطالی · سایت صندوق</option></select></label>
            <label className="flex items-center gap-2 text-xs text-slate-200"><input type="checkbox" checked={monthlyOnly} onChange={e => setMonthlyOnly(e.target.checked)} className="accent-emerald-300" />فقط پرداخت سود ماهانه</label>
          </div>
          <p className="text-xs leading-6 text-slate-300">مبنای پیش‌فرض: بازده یک‌ماهه ثبت‌شده، سالانه‌شده با فرض تکرار و سرمایه‌گذاری مجدد. ستون ساده فقط برای صندوق‌های دارای پرداخت ماهانه است. این نرخ‌ها پیش‌بینی یا تضمین سود آینده نیستند.</p>
          {error && <div role="alert" className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-200">{error}</div>}
        </div>
        {loading && !payload ? <div className="space-y-3 p-5" role="status" aria-label="دریافت اطلاعات">{Array.from({length:5},(_,i)=><div key={i} className="h-16 animate-pulse rounded-xl bg-white/5" />)}</div> : <>
          <div className="hidden overflow-x-auto lg:block"><table className="w-full min-w-[1320px] border-collapse text-right text-sm">
            <caption className="sr-only">صندوق‌های درآمد ثابت مرتبط با بانک‌ها، بازده ساده و مرکب سالانه‌شده از ماه اخیر و نرخ‌های اعلامی منبع‌دار</caption>
            <thead className="bg-white/[0.035] text-xs text-slate-300"><tr>
              <th className="p-3">رتبه</th><th className="p-3">صندوق / بانک مرتبط</th><th className="p-3">مدیر صندوق</th>
              <th className="p-3" aria-sort={sort.key==='simple'?(sort.direction==='desc'?'descending':'ascending'):undefined}>{sortHeader('ساده سالانه', 'simple')}</th>
              <th className="bg-emerald-300/[0.04] p-3" aria-sort={sort.key==='compound'?(sort.direction==='desc'?'descending':'ascending'):undefined}>{sortHeader('مرکب سالانه', 'compound')}</th>
              <th className="p-3">{sortHeader('نرخ اعلامی / پیش‌بینی', 'declared')}</th><th className="p-3">{sortHeader('بازده واقعی یک‌ساله', 'annualReturn')}</th>
              <th className="p-3">{sortHeader('AUM · همت', 'aum')}</th><th className="p-3">پرداخت / خرید</th><th className="p-3">تاریخ داده</th>
            </tr></thead><tbody>{rows.map((f,i)=><tr key={f.regNo} className="border-t border-white/[0.065] align-top transition hover:bg-white/[0.025]">
              <td className="p-3 text-slate-400">{faNum(i+1)}</td>
              <td className="max-w-[240px] p-3"><Link className="font-bold leading-7 text-white hover:text-cyan-200" to={fundPagePath(f)}>{f.name}</Link>{f.smallSymbolName && <span className="mr-1 text-xs text-cyan-200">({f.smallSymbolName})</span>}<a className="mt-1 block text-[11px] leading-6 text-slate-300 hover:underline" href={f.affiliation.source} target="_blank" rel="noopener noreferrer">{f.affiliation.bank} ↗</a></td>
              <td className="max-w-[150px] p-3 text-xs leading-6 text-slate-300">{f.manager || '—'}</td>
              <td className="p-3"><Rate value={f.simple} />{f.dividendMonths!==1 && <small className="mt-1 block text-[10px] text-slate-400">{payment(f)}</small>}</td>
              <td className="bg-emerald-300/[0.025] p-3"><Rate value={f.compound} /><small className="mt-1 block text-[10px] text-slate-400">ماه اخیر: {percent(f.monthlyReturn)}</small></td>
              <td className="max-w-[150px] p-3">{declaration(f)}</td><td className="p-3"><Rate value={f.annualReturn} muted /></td>
              <td className="p-3 tabular-nums text-slate-200">{hemat(f.aum)}<small className="mt-1 block text-[10px] text-slate-400">{f.aumDate ? toJalali(String(f.aumDate).slice(0,10)) : 'تاریخ نامشخص'}</small></td>
              <td className="p-3 text-xs text-slate-200"><p className="mb-2 text-slate-400">{payment(f)}</p>{purchase(f)}</td>
              <td className="whitespace-nowrap p-3 text-xs text-slate-300">{f.dataDate ? toJalali(f.dataDate) : '—'}{!f.fresh && <span className="mt-1 block text-amber-200">داده بازده قدیمی</span>}<details className="mt-2 whitespace-normal"><summary className="cursor-pointer text-cyan-200">اطلاعات بیشتر</summary><div className="mt-2 space-y-1 text-[10px] leading-6"><p>روزانه: {percent(f.dailyEfficiency)}</p><p>هفتگی: {percent(f.weeklyEfficiency)}</p><p>سه‌ماهه: {percent(f.quarterlyEfficiency)}</p><p>شش‌ماهه: {percent(f.sixMonthEfficiency)}</p><p>NAV ابطال · ریال: {f.cancelNav ? faNum(Number(f.cancelNav).toLocaleString('en-US')) : '—'}</p><p>تاریخ AUM: {f.aumDate ? toJalali(String(f.aumDate).slice(0,10)) : '—'}</p></div></details></td>
            </tr>)}</tbody></table></div>
          <div className="space-y-3 p-3 lg:hidden">{rows.map((f,i)=><article key={f.regNo} className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div className="flex justify-between gap-3"><Link to={fundPagePath(f)} className="font-bold leading-7 text-white">{f.name}{f.smallSymbolName ? ` (${f.smallSymbolName})` : ''}</Link><span className="text-xs text-slate-400">#{faNum(i+1)}</span></div>
            <a href={f.affiliation.source} target="_blank" rel="noopener noreferrer" className="mt-1 block text-xs leading-6 text-cyan-200">{f.affiliation.bank} ↗</a><p className="text-xs leading-6 text-slate-400">مدیر: {f.manager || '—'}</p>
            <div className="my-3 grid grid-cols-2 gap-2">{[['ساده سالانه',f.simple],['مرکب سالانه',f.compound],['بازده واقعی یک‌ساله',f.annualReturn],['بازده ماه اخیر',f.monthlyReturn]].map(([label,value])=><div key={label} className="rounded-lg bg-emerald-300/[0.04] p-2.5"><p className="mb-1 text-[10px] text-slate-400">{label}</p><Rate value={value} /></div>)}</div>
            <div className="flex flex-wrap justify-between gap-3 text-xs"><div><p className="mb-1 text-slate-400">نرخ اعلامی / پیش‌بینی</p>{declaration(f)}</div><div className="text-left"><p className="text-slate-400">AUM · همت</p><strong className="text-white">{hemat(f.aum)}</strong><small className="mt-1 block text-[10px] text-slate-400">{f.aumDate ? toJalali(String(f.aumDate).slice(0,10)) : 'تاریخ نامشخص'}</small></div></div>
            <div className="mt-3 flex justify-between gap-3 border-t border-white/10 pt-3 text-xs text-slate-300"><div><p className="mb-1">{payment(f)}</p>{purchase(f)}</div><span>{f.dataDate ? toJalali(f.dataDate) : 'تاریخ نامشخص'}{!f.fresh && <span className="block text-amber-200">داده بازده قدیمی</span>}</span></div>
          </article>)}</div>
          {!rows.length && <p className="p-10 text-center text-sm text-slate-300">{payload ? 'صندوقی مطابق فیلترهای انتخابی پیدا نشد.' : 'اطلاعات دریافت نشده است؛ دوباره تلاش کنید.'}</p>}
        </>}
      </section>

      <section className="mt-5 grid gap-4 text-xs leading-7 text-slate-300 md:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-surface/40 p-5"><h2 className="mb-2 text-sm font-bold text-white">تفاوت سود ساده و مرکب</h2><p>اگر بازده ماهانه ۲٫۵٪ باشد، نرخ ساده سالانه ۳۰٪ و نرخ مرکب سالانه با سرمایه‌گذاری مجدد ماهانه حدود ۳۴٫۴۹٪ می‌شود. مرکب جدول با فرمول ‎(۱ + بازده ماهانه)¹² − ۱ محاسبه می‌شود. در صندوق‌های بدون پرداخت ماهانه، ستون ساده کاربرد ندارد؛ سود در ارزش واحد انباشته می‌شود.</p><p className="mt-2">بازده یک‌ساله، عملکرد گذشته همان صندوق است و با نرخ سالانه‌شده از یک ماه متفاوت است. ستون نرخ اعلامی نیز مستقل است؛ منبع، نوع نرخ و تاریخ بررسی از لینک آن قابل مشاهده است.</p></div>
        <div className="rounded-2xl border border-white/10 bg-surface/40 p-5"><h2 className="mb-2 text-sm font-bold text-white">بانکی بودن به معنی تضمین بانک نیست</h2><p>بانک مرتبط بر اساس فهرست مستند ارتباط صندوق، مدیر یا شبکه عرضه بانکی نمایش داده می‌شود؛ این ارتباط الزاماً مالکیت کامل بانک یا ضمانت اصل سرمایه نیست. صندوق‌های سهامی، طلا، ارزی و نیکوکاری از این صفحه حذف شده‌اند. نرخ اعلامی بدون تأیید تازه یا با پایان ماه پیش‌بینی نمایش داده نمی‌شود.</p><div className="mt-3 flex flex-wrap gap-x-4 text-cyan-200"><Link to="/funds/fixed-income/">همه صندوق‌های درآمد ثابت ←</Link><Link to="/investment-fund-profit-calculator/">ماشین حساب سود ←</Link><Link to="/best-monthly-dividend-fixed-income-funds/">صندوق‌های سود ماهانه ←</Link></div></div>
      </section>
    </div>
  </main>
}
