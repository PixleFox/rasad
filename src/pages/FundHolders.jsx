import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import FundHolderFlowChart from '../components/FundHolderFlowChart'
import RangePicker from '../components/RangePicker'
import { dateToISO, FUND_TYPES, fundMarketingPath, todayISO } from '../lib/fipiran'
import { compareValues, holderChanges, inRange, isoDate, marketContext, sumHolderChanges } from '../lib/fundHolders'
import { excludeOwnMarketMakerRows, isOwnMarketMaker, ownMarketMakerNames } from '../lib/fundMarketMakers'

const integer = new Intl.NumberFormat('fa-IR')
const fraction = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 })
const calendar = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'UTC' })
const collator = new Intl.Collator('fa-IR', { numeric: true })
const field = 'w-full rounded-xl border border-white/15 bg-[#101c30] px-3 py-2.5 text-sm text-white'
const panel = 'mt-5 rounded-2xl border border-white/10 bg-[#0c1729] p-4 sm:p-5'
const events = { up: 'خرید', down: 'فروش', enter: 'ورود', exit: 'خروج', percent: 'تغییر درصد', holding: 'دارایی گزارش‌شده' }
const normalize = (value) => value.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').trim().toLowerCase()
const dateLabel = (day) => calendar.format(new Date(isoDate(day)))
const money = (value, signed = false) => value == null ? '—' : `${signed && value > 0 ? '+' : ''}${fraction.format(value)}`
const categoryKey = (fund) => FUND_TYPES[fund.category] ? String(fund.category) : 'other'
const categoryLabel = (key) => FUND_TYPES[key] || 'سایر'

const columns = [
  ['day', 'تاریخ گزارش', (r) => r.day, (r) => dateLabel(r.day)],
  ['fund', 'صندوق', (r) => r.fund.symbol],
  ['category', 'نوع صندوق', (r) => categoryLabel(categoryKey(r.fund))],
  ['name', 'دارنده', (r) => r.name],
  ['type', 'رویداد', (r) => events[r.type]],
  ['before', 'ارزش دارایی قبلی', (r) => r.beforeValue, (r) => money(r.beforeValue)],
  ['after', 'ارزش دارایی', (r) => r.afterValue, (r) => money(r.afterValue)],
  ['change', 'ارزش خرید یا فروش', (r) => r.changeValue, (r) => money(r.changeValue, true)],
  ['ownership', 'مالکیت', (r) => r.ownership, (r) => r.ownership == null ? '—' : `${money(r.ownership)}٪`],
  ['percent', 'تغییر مالکیت', (r) => r.percent, (r) => money(r.percent, true)],
]

async function getJson(url, signal) {
  const response = await fetch(url, { signal, cache: url.endsWith('/index.json') ? 'no-cache' : 'default' })
  if (!response.ok) throw new Error('holder data unavailable')
  return response.json()
}

const loadData = (file, signal) => getJson(`/fund-holders-data/${file}.json`, signal)

function sixMonthsAgo() {
  const date = new Date(todayISO() + 'T00:00:00')
  const day = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() - 6)
  date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()))
  return dateToISO(date)
}

function Stat({ label, value, signed = false }) {
  const tone = signed && value > 0 ? 'text-emerald-300' : signed && value < 0 ? 'text-rose-300' : ''
  return <div className="rounded-xl bg-white/5 p-3">
    <p className="text-xs text-slate-300">{label}</p>
    <p className={`mt-1 text-lg font-bold ${tone}`}>{money(value, signed)}</p>
  </div>
}

function MarketComparison({ fund, current, start, end, catalog, onHolder }) {
  const [market, setMarket] = useState(null)
  const key = `${fund.code}|${start}|${end}`

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ id: `ins:${fund.code}`, start, end })
    Promise.allSettled([
      getJson(`/api/tsetmc/ClientType/GetClientTypeHistory/${fund.code}`, controller.signal),
      getJson(`/api/funds/marketing-flow-history?${params}`, controller.signal),
    ]).then(([board, flow]) => {
      if (!controller.signal.aborted) {
        setMarket({ key, clientType: board.value?.clientType, flowPoints: flow.value?.points })
      }
    })
    return () => controller.abort()
  }, [fund.code, start, end, key])

  const context = useMemo(() => {
    if (!current || market?.key !== key) return null
    const dates = new Set(current.comparableDays.filter((day) => inRange(day, start, end)))
    const comparison = marketContext(market.clientType, market.flowPoints, dates)
    const named = new Map()
    for (const row of current.rows) {
      if (isOwnMarketMaker(fund, row)) continue
      if (catalog.holders[row.key]?.kind !== 'legal' || !comparison.matchedDates.has(isoDate(row.day)) || row.changeValue == null) continue
      named.set(row.key, (named.get(row.key) || 0) + row.changeValue)
    }
    const leading = [...named].filter(([, value]) => value !== 0).sort((a, b) => a[1] - b[1])
    const namedNet = named.size ? [...named.values()].reduce((sum, value) => sum + value, 0) : null
    return { ...comparison, leading, namedNet }
  }, [current, market, key, start, end, catalog])

  return <section className={panel}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">مقایسه با جریان پول مارکتینگ {fund.symbol} · میلیارد تومان</h2>
      <Link className="text-sm text-cyan-300" to={fundMarketingPath({ ...fund, insCode: fund.code })}>داشبورد مارکتینگ صندوق</Link>
    </div>
    {!context ? <p role="status" className="text-sm text-slate-300">در حال دریافت داده‌های مارکتینگ…</p> : <>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <Stat label="خرید کل حقوقی‌ها در تابلو" value={context.buys} />
        <Stat label="فروش کل حقوقی‌ها در تابلو" value={context.sells} />
        <Stat label="خالص کل حقوقی‌ها در تابلو (با بازارگردان)" value={context.net} signed />
        <Stat label={ownMarketMakerNames(fund).length ? 'خالص خرید عمده حقوقی بدون بازارگردان خود صندوق' : 'خالص تغییر دارندگان عمده حقوقی'} value={context.namedNet} signed />
        <Stat label="خالص صدور و ابطال صندوق" value={context.fundFlow} signed />
      </div>
      <p className="mt-3 text-xs leading-6 text-slate-300">تابلو {integer.format(context.days)} روز و صدور و ابطال {integer.format(context.flowDays)} روز داده مشترک با گزارش دارندگان و قیمت پایانی دارند. مبالغ دارندگان از تغییر موجودی گزارش‌شده برآورد شده‌اند. سهم قطعی او از خالص خروج صندوق از این مقایسه قابل تعیین نیست.</p>
      <p className="mt-2 text-xs leading-6 text-amber-200">{ownMarketMakerNames(fund).length
        ? `بازارگردان اختصاصی (${ownMarketMakerNames(fund).join('، ')}) از خالص خرید دارندگان عمده و فهرست بیشترین خرید و فروش کنار گذاشته شده است. آمار کل تابلو خام است؛ خالص خرید بدون بازارگردان، برآورد دارندگان عمده است نه کل معاملات بازار.`
        : 'بازارگردان اختصاصی این صندوق هنوز تطبیق قطعی نشده؛ آمار این بخش بدون ادعای حذف بازارگردان نمایش داده می‌شود.'}</p>
      {!!context.leading.length && <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {[
          ['بیشترین فروش خالص برآوردی', context.leading.filter(([, value]) => value < 0).slice(0, 5)],
          ['بیشترین خرید خالص برآوردی', context.leading.filter(([, value]) => value > 0).reverse().slice(0, 5)],
        ].map(([label, items]) => <div key={label} className="rounded-xl bg-white/5 p-3">
          <h3 className="mb-2 text-sm font-bold">{label}</h3>
          {items.length ? items.map(([id, value]) => <div key={id} className="flex justify-between gap-3 py-1 text-sm">
            <button className="text-right text-cyan-200 hover:underline" onClick={() => onHolder(id)}>{catalog.holders[id].name}</button>
            <span dir="ltr">{money(value, true)}</span>
          </div>) : <p className="text-xs text-slate-400">در روزهای مشترک مورد قابل محاسبه‌ای وجود ندارد.</p>}
        </div>)}
      </div>}
    </>}
  </section>
}

export default function FundHolders() {
  const [catalog, setCatalog] = useState(null)
  const [catalogError, setCatalogError] = useState(false)
  const [fund, setFund] = useState('')
  const [query, setQuery] = useState('')
  const [holder, setHolder] = useState('')
  const [category, setCategory] = useState('')
  const [scope, setScope] = useState('legal')
  const [event, setEvent] = useState('')
  const [mode, setMode] = useState('changes')
  const [start, setStart] = useState(sixMonthsAgo)
  const [end, setEnd] = useState(todayISO)
  const [sort, setSort] = useState({ id: 'day', direction: -1 })
  const [result, setResult] = useState(null)
  const [limit, setLimit] = useState(100)

  useEffect(() => {
    const controller = new AbortController()
    loadData('index', controller.signal).then((data) => {
      setCatalog(data)
    }).catch(() => { if (!controller.signal.aborted) setCatalogError(true) })
    return () => controller.abort()
  }, [])

  const holderFunds = useMemo(() => (catalog?.funds || []).filter((item) =>
    !holder || catalog.holders[holder].codes.includes(item.code),
  ), [catalog, holder])
  const availableFunds = holderFunds.filter((item) => !category || categoryKey(item) === category)
  const categories = [...new Set(holderFunds.map(categoryKey))].sort((a, b) => collator.compare(categoryLabel(a), categoryLabel(b)))
  const selectedFund = availableFunds.find((item) => item.code === fund)
  const queryText = normalize(query)
  const holderMatches = useMemo(() => catalog && queryText ? Object.entries(catalog.holders).filter(([id, item]) =>
    (scope === 'all' || item.kind === scope) &&
    (normalize(item.name).includes(queryText) || id === `id:${queryText}`),
  ).slice(0, 12) : [], [catalog, queryText, scope])

  const startMonth = start.slice(0, 7).replace('-', '')
  const endMonth = end.slice(0, 7).replace('-', '')
  const allFunds = !fund && !holder
  const requestKey = allFunds ? `market|${mode}|${startMonth}|${endMonth}` : `${fund}|${holder}|${mode}`
  useEffect(() => {
    if (!catalog) return
    const controller = new AbortController()
    const { signal } = controller
    const requests = allFunds
      ? (mode === 'holdings' ? ['holdings'] : (catalog.marketMonths || []).filter((month) => month >= startMonth && month <= endMonth))
        .map(async (bucket) => ({ market: await loadData(`market-${bucket}`, signal) }))
      : holderFunds.filter((item) => !fund || item.code === fund).map(async (item) =>
        holderChanges(item, await loadData(item.code, signal), holder, mode),
      )
    Promise.allSettled(requests).then((items) => {
      if (signal.aborted) return
      const values = items.filter((item) => item.status === 'fulfilled').map((item) => item.value)
      const fundsByCode = new Map(catalog.funds.map((item) => [item.code, item]))
      const rows = values.flatMap((item) => item.rows || item.market.map(([day, code, key, type, beforeValue, afterValue, changeValue, ownership, percent]) => ({
        day, fund: fundsByCode.get(code), key, type, beforeValue, afterValue, changeValue, ownership, percent, name: catalog.holders[key]?.name,
      })).filter((row) => row.fund && row.name))
      setResult({
        key: requestKey, rows,
        comparableDays: values.flatMap((item) => item.comparableDays || []),
        missingDays: values.flatMap((item) => item.missingDays || []),
        failed: requests.length - values.length,
      })
    })
    return () => controller.abort()
  }, [catalog, allFunds, holderFunds, fund, holder, mode, requestKey, startMonth, endMonth])

  const current = result?.key === requestKey ? result : null
  const periodRows = useMemo(() => (current?.rows || []).filter((row) =>
    (!category || categoryKey(row.fund) === category) &&
    (holder || scope === 'all' || catalog.holders[row.key]?.kind === scope) &&
    (mode === 'holdings' || inRange(isoDate(row.day), start, end)),
  ), [current, catalog, holder, category, scope, mode, start, end])
  const visibleColumns = mode === 'holdings' ? columns.filter(([id]) => !['before', 'change', 'percent'].includes(id)) : columns
  const sortColumn = visibleColumns.find(([id]) => id === sort.id) || columns[0]
  const rows = useMemo(() => periodRows.filter((row) => mode === 'holdings' || !event || event === row.type).sort((a, b) =>
    compareValues(sortColumn[2](a), sortColumn[2](b), sort.direction, collator) || b.day - a.day ||
    Math.abs(b.changeValue ?? b.afterValue ?? 0) - Math.abs(a.changeValue ?? a.afterValue ?? 0),
  ), [periodRows, mode, event, sortColumn, sort.direction])
  const summary = holder && mode === 'changes' && current ? sumHolderChanges(excludeOwnMarketMakerRows(periodRows)) : null
  const missing = current?.missingDays.filter((day) => inRange(day, start, end)).length
  const selectHolder = (id, keepFund = false) => {
    setHolder(id)
    if (!keepFund) setFund('')
    if (category && !catalog.funds.some((item) => categoryKey(item) === category && catalog.holders[id].codes.includes(item.code))) setCategory('')
    setQuery('')
    setLimit(100)
  }

  return <main dir="rtl" className="mx-auto max-w-7xl px-4 pb-20 pt-28 text-white sm:px-7">
    <header className="mb-6 rounded-3xl border border-cyan-400/20 bg-[#0c1729] p-6 sm:p-8">
      <Link to="/marketing/" className="text-sm text-cyan-300">مارکتینگ رصد</Link>
      <Link to="/marketing/b2b/" className="ms-4 text-sm text-cyan-300">داشبورد بازاریابی نهادی</Link>
      <h1 className="mt-3 text-3xl font-black sm:text-4xl">دارندگان عمده صندوق‌ها</h1>
      <p className="mt-3 text-sm leading-7 text-slate-300">خرید، فروش، ورود و خروج دارندگان عمده، به تفکیک صندوق و سرمایه‌گذار</p>
      {catalog && <p className="mt-2 text-sm text-cyan-200">{integer.format(catalog.funds.length)} صندوق با داده منتشرشده از TSETMC</p>}
    </header>

    {catalogError && <p role="alert">فهرست صندوق‌ها در دسترس نیست. صفحه را دوباره بارگذاری کنید.</p>}
    {!catalog && !catalogError && <p role="status">در حال دریافت فهرست صندوق‌ها…</p>}
    {catalog && <section className={panel}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <label className="grid gap-2 text-sm">نوع صندوق
          <select className={field} value={category} onChange={(e) => {
            setCategory(e.target.value)
            if (e.target.value && selectedFund && categoryKey(selectedFund) !== e.target.value) setFund('')
            setLimit(100)
          }}>
            <option value="">همه انواع</option>
            {categories.map((item) => <option key={item} value={item}>{categoryLabel(item)}</option>)}
          </select>
        </label>
        <label className="grid gap-2 text-sm">صندوق
          <select className={field} value={fund} onChange={(e) => { setFund(e.target.value); setLimit(100) }}>
            <option value="">{holder ? 'همه صندوق‌های این دارنده' : 'همه صندوق‌ها'}</option>
            {availableFunds.map((item) => <option key={item.code} value={item.code}>{item.symbol} · {item.name}</option>)}
          </select>
        </label>
        <label className="grid gap-2 text-sm">نوع دارنده
          <select className={field} value={scope} onChange={(e) => { setScope(e.target.value); setLimit(100) }}>
            <option value="legal">حقوقی بر اساس نام</option>
            <option value="all">همه دارندگان منتشرشده</option>
            <option value="special">کد رزرو و کد سبد</option>
            <option value="unknown">نوع نامشخص</option>
          </select>
        </label>
        <label className="grid gap-2 text-sm">جست‌وجوی دارنده
          <input className={field} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="مثلاً گروه مالی ملت" />
        </label>
        <label className="grid gap-2 text-sm">نمایش
          <select className={field} value={mode} onChange={(e) => { setMode(e.target.value); setSort({ id: 'day', direction: -1 }); setLimit(100) }}>
            <option value="changes">تغییرات تاریخی</option>
            <option value="holdings">آخرین فهرست دارندگان</option>
          </select>
        </label>
      </div>
      {!!holderMatches.length && <div className="mt-3 flex flex-wrap gap-2">
        {holderMatches.map(([id, item]) => <button key={id} type="button" className="rounded-lg border border-cyan-400/25 px-3 py-2 text-sm hover:bg-cyan-400/10" onClick={() => selectHolder(id)}>{item.name} · {integer.format(item.codes.length)} صندوق</button>)}
      </div>}
      {queryText && !holderMatches.length && <p className="mt-3 text-sm text-slate-400">در فهرست و نوع دارنده انتخاب‌شده، موردی پیدا نشد.</p>}
      {holder && <button type="button" onClick={() => { setHolder(''); setLimit(100) }} className="mt-3 rounded-lg bg-cyan-400/10 px-3 py-2 text-sm text-cyan-200">حذف فیلتر {catalog.holders[holder].name} ×</button>}
      {mode === 'changes' && <div className="mt-4 flex flex-wrap items-end gap-4">
        <RangePicker startISO={start} endISO={end} onStart={(value) => { setStart(value); setLimit(100) }} onEnd={(value) => { setEnd(value); setLimit(100) }} />
        <label className="grid gap-2 text-sm">نوع تغییر
          <select className={field} value={event} onChange={(e) => { setEvent(e.target.value); setLimit(100) }}>
            <option value="">همه تغییرات</option>
            {Object.entries(events).filter(([value]) => value !== 'holding').map(([value, title]) => <option key={value} value={value}>{title}</option>)}
          </select>
        </label>
      </div>}
    </section>}

    {summary && <section className={panel}>
      <h2 className="mb-3 font-bold">جمع تغییرات {catalog.holders[holder].name} · میلیارد تومان</h2>
      <div className="grid gap-2 sm:grid-cols-3">
        <Stat label="جمع خرید" value={summary.valued ? summary.increases : null} />
        <Stat label="جمع فروش" value={summary.valued ? summary.decreases : null} />
        <Stat label="خالص جبری" value={summary.net} signed />
      </div>
      <p className="mt-3 text-xs leading-6 text-slate-300">جمع برای بازه و صندوق‌های انتخاب‌شده است. نقش بازارگردان اختصاصیِ تطبیق‌داده‌شده از جمع و نمودار حذف شده؛ سوابق خام در جدول باقی است. فیلتر نوع رویداد فقط جدول را تغییر می‌دهد. {integer.format(summary.unknown)} رویداد بدون مبلغ قابل محاسبه در جمع لحاظ نشده است.</p>
      <FundHolderFlowChart rows={excludeOwnMarketMakerRows(periodRows)} start={start} end={end} />
    </section>}

    {selectedFund && mode === 'changes' && !holder &&
      <MarketComparison fund={selectedFund} current={current} start={start} end={end} catalog={catalog} onHolder={(id) => selectHolder(id, true)} />}

    {catalog && <section className={panel}>
      <div className="mb-4 text-sm leading-7 text-slate-300">
        {selectedFund && <p>آخرین گزارش {selectedFund.symbol} در {dateLabel(selectedFund.latest)} · {integer.format(selectedFund.count)} گزارش{selectedFund.earliest && <> از {dateLabel(selectedFund.earliest)}</>}</p>}
        <p>همه ارزش‌ها به میلیارد تومان‌اند. خرید و فروش از افزایش یا کاهش تعداد واحدهای گزارش‌شده و قیمت پایانی برآورد می‌شود. ورود و خروج به فهرست دارندگان عمده مربوط است و مبلغ معامله در آن مشخص نیست. تغییر مالکیت بر حسب واحد درصد است.</p>
        <p>در نبود شناسه منتشرشده، گزارش‌ها با نام یکسان تطبیق داده می‌شوند. نوع حقوقی بر اساس نام تشخیص داده شده است.</p>
        {!!missing && mode === 'changes' && <p className="text-amber-300">{integer.format(missing)} گزارش مورد انتظار در بازه موجود نیست.</p>}
        {!!current?.failed && <p className="text-amber-300">{integer.format(current.failed)} بخش داده بارگیری نشد.</p>}
      </div>
      {!current && <p role="status">در حال دریافت داده دارندگان…</p>}
      {current && !rows.length && <p role="status">در بازه و نوع صندوق انتخاب‌شده رکوردی پیدا نشد.</p>}
      {!!rows.length && <>
        <p className="mb-2 text-sm text-cyan-200">{integer.format(rows.length)} ردیف</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-right text-sm">
            <thead className="bg-white/5 text-slate-300"><tr>
              {visibleColumns.map(([id, title]) => <th key={id} scope="col" aria-sort={sort.id === id ? (sort.direction === 1 ? 'ascending' : 'descending') : 'none'} className="px-3 py-3">
                <button type="button" className="text-right hover:text-cyan-200" onClick={() => {
                  setSort((previous) => ({ id, direction: previous.id === id ? -previous.direction : ['fund', 'category', 'name', 'type'].includes(id) ? 1 : -1 }))
                  setLimit(100)
                }}>{title} <span aria-hidden="true">{sort.id === id ? (sort.direction === 1 ? '↑' : '↓') : '↕'}</span></button>
              </th>)}
            </tr></thead>
            <tbody>{rows.slice(0, limit).map((row) => <tr key={`${row.fund.code}:${row.day}:${row.key}`} className="border-b border-white/8">
              {visibleColumns.map(([id, , value, display = value]) => <td key={id} className={`px-3 py-3 ${id === 'change' ? row.changeValue > 0 ? 'text-emerald-300' : row.changeValue < 0 ? 'text-rose-300' : '' : ''}`} dir={['change', 'percent'].includes(id) ? 'ltr' : undefined}>
                {id === 'name' ? <>
                  <button className="text-right text-cyan-200 hover:underline" onClick={() => selectHolder(row.key)}>{row.name}</button>
                  {row.key.startsWith('id:') && <small className="block text-slate-400">{row.key.slice(3)}</small>}
                </> : display(row)}
              </td>)}
            </tr>)}</tbody>
          </table>
        </div>
        {rows.length > limit && <button type="button" className="mt-4 rounded-xl border border-cyan-400/25 px-4 py-2 text-sm text-cyan-200" onClick={() => setLimit(limit + 100)}>نمایش ردیف‌های بیشتر</button>}
      </>}
    </section>}
  </main>
}
