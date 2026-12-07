import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, Download, FileText, Filter, Link2, Mail, MapPin, Phone, Plus, Search, Users } from 'lucide-react'
import { isoDate } from '../lib/fundHolders'
import { FUND_TYPES, todayISO } from '../lib/fipiran'
import { fundHolderIndex, holderAffiliation, holderProfile, identityName, realizedHoldingReturn, relationIndex, weeklyActivity } from '../lib/b2bIntelligence'
import { getFundCapacityStatus } from '../lib/fundCapacity'
import { dailyAmountTotals, dailyEvents, dailyHolderRows } from '../lib/b2bDailyReport'
import { companyProfiles } from '../data/b2bCompanyProfiles'
import { crossPurchaseObservations, matchCrossPurchases } from '../lib/b2bCrossPurchases'
import { exportHoldingsToXlsx, exportRowsToCsv } from '../lib/tableExport'
import declaredRateAudit from '../data/verifiedFixedIncomeDeclaredRates.json'

const num = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 })
const dates = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'UTC' })
const day = (value) => value ? dates.format(new Date(typeof value === 'number' ? isoDate(value) : value)) : '—'
const money = (value) => value == null ? '—' : num.format(value)
const field = 'b2b-input'
const action = 'b2b-button'
const link = 'b2b-text-button'
const tableBox = 'b2b-table'
const events = { up: 'خرید', down: 'فروش', enter: 'ورود', exit: 'خروج' }
const badge = 'inline-flex rounded-md px-2 py-1 text-xs font-bold'
const eventTone = { up: 'bg-emerald-400/15 text-emerald-200', down: 'bg-rose-400/15 text-rose-200', enter: 'bg-cyan-400/15 text-cyan-200', exit: 'bg-amber-400/15 text-amber-200' }
const affiliationLabels = { internal: 'درون‌گروهی', group: 'هم‌گروه مستند', related: 'مرتبط از مسیر سهامداری', keyword: 'مرتبط · کلیدواژه مشترک', unverified: 'وابستگی احراز نشده', unknown: 'هویت یا مدیر نامشخص' }
const affiliationLabel = (value) => value.sharedManager ? 'وابسته · مدیر مشترک' : affiliationLabels[value.status]
const isLinkedAffiliation = (value) => ['internal', 'group', 'related', 'keyword'].includes(value.status)
const dailyRelationOptions = { linked: 'مرتبط', unlinked: 'غیرمرتبط' }

function Affiliation({ value }) {
  const linked = isLinkedAffiliation(value)
  const label = affiliationLabel(value)
  const classes = `${badge} whitespace-nowrap ${linked ? 'bg-amber-400/15 text-amber-200' : 'bg-slate-500/20 text-slate-200'}`
  if (!value.chain?.length) return <span className={classes} title={value.relationship}>{label}</span>
  return <details className="min-w-32">
    <summary className={`${classes} cursor-pointer`}>{label}<ChevronDown size={13} className="ms-1" /></summary>
    <ul className="mt-2 min-w-52 space-y-2 text-xs leading-5 text-slate-300">
      {value.chain.map((edge, i) => <li key={i} className="border-s border-slate-600 ps-2">
        <p>{edge.from} ← {edge.to}</p><p>{edge.relationship}</p>
        {edge.url && <a className={link} href={edge.url} target="_blank" rel="noreferrer">{edge.source} {edge.date && `· ${day(edge.date)}`} ↗</a>}
        {edge.private && <p className="text-xs text-emerald-200">ثبت‌شده در دفتر تو</p>}
      </li>)}
    </ul>
  </details>
}

function sortedRows(rows, columns, sort) {
  const col = columns.find((column) => column.key === sort?.key)
  if (!col?.value) return rows
  return [...rows].sort((a, b) => {
    const left = col.value(a), right = col.value(b)
    if (left == null || right == null) return left == null ? Number(right != null) : -1
    return sort.direction * (typeof left === 'number' ? left - right : String(left).localeCompare(String(right), 'fa'))
  })
}

function Grid({ columns, rows, keyOf, order, onOrderChange, compact = false }) {
  const [localSort, setLocalSort] = useState(null)
  const sort = onOrderChange ? order : localSort
  const setSort = onOrderChange || setLocalSort
  const [count, setCount] = useState(60)
  const sorted = useMemo(() => sortedRows(rows, columns, sort), [rows, columns, sort])
  if (!rows.length) return <p className="b2b-empty">رکوردی با این فیلتر پیدا نشد.</p>
  return <>
    <div className={`${tableBox}${compact ? ' b2b-daily-table' : ''}`}><table className="w-full min-w-[660px] text-right text-sm">
      <thead className="text-xs"><tr>{columns.map((col) =>
        <th scope="col" key={col.key} data-pinned={col.pin || undefined} className="whitespace-nowrap px-3 py-3" aria-sort={sort?.key === col.key ? sort.direction === 1 ? 'ascending' : 'descending' : undefined}>
          {col.value ? <button type="button" className="flex items-center gap-1.5 hover:text-cyan-200" onClick={() => setSort({ key: col.key, direction: sort?.key === col.key ? -sort.direction : col.numeric ? -1 : 1 })}>{col.label}<ChevronDown size={12} className={sort?.key === col.key && sort.direction === 1 ? 'rotate-180' : ''} /></button> : col.label}
        </th>)}</tr></thead>
      <tbody>{sorted.slice(0, count).map((row, i) => <tr key={keyOf(row, i)} className="border-b border-slate-700/55 even:bg-white/[.025] hover:bg-cyan-400/[.055]">
        {columns.map((col) => <td key={col.key} data-pinned={col.pin || undefined} className="px-3 py-2.5 align-middle">{col.render ? col.render(row) : col.value(row) ?? '—'}</td>)}
      </tr>)}</tbody>
    </table></div>
    {rows.length > count && <button type="button" className={action} onClick={() => setCount(count + 60)}>نمایش ردیف‌های بیشتر · {money(count)} از {money(rows.length)}</button>}
  </>
}

function CapacityHolders({ market, workspace, fund, onProfile }) {
  const catalogFund = market.catalog.funds.find((row) => row.code === fund.insCode)
  const index = relationIndex(workspace)
  const managed = fundHolderIndex(market.catalog, index)
  const rows = market.holdings.flatMap(([date, code, key, , , value, , ownership]) => {
    const actor = market.catalog.holders[key]
    if (code !== fund.insCode || actor?.kind !== 'legal') return []
    return [{ date, key, name: actor.name, value, ownership,
      affiliation: holderAffiliation(actor.name, managed.get(key), catalogFund || fund, index) }]
  }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
  return <>
    <h2 className="text-lg font-black">دارندگان عمده حقوقی {fund.symbol || fund.name}</h2>
    {rows.length ? <Grid rows={rows} keyOf={(row) => row.key} columns={[
      { key: 'holder', label: 'حقوقی', value: (row) => row.name,
        render: (row) => <button type="button" className={link} onClick={() => onProfile(row.key)}>{row.name}</button> },
      { key: 'value', label: 'ارزش دارایی (میلیارد تومان)', numeric: true, value: (row) => row.value, render: (row) => money(row.value) },
      { key: 'ownership', label: 'درصد مالکیت', numeric: true, value: (row) => row.ownership, render: (row) => row.ownership == null ? '—' : `${money(row.ownership)}٪` },
      { key: 'relation', label: 'وابستگی به صندوق', value: (row) => affiliationLabel(row.affiliation), render: (row) => <Affiliation value={row.affiliation} /> },
      { key: 'date', label: 'تاریخ فهرست', numeric: true, value: (row) => row.date, render: (row) => day(row.date) },
    ]} /> : <p className="b2b-empty">دارنده حقوقی در آخرین فهرست عمده موجود در رصد دیده نشد.</p>}
  </>
}

export function CapacityReport({ market, workspace, selectedCode, onFund, onProfile }) {
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('priority')
  const [threshold, setThreshold] = useState(95)
  const [search, setSearch] = useState('')
  const etfs = (market.capacityFunds || []).filter((fund) => fund.isETF && fund.insCode)
  const today = Date.parse(todayISO())
  const funds = etfs.flatMap((fund) => {
    const date = fund.capacity?.date
    const age = (today - Date.parse(date)) / 86400000
    if (!(age >= 0 && age <= 7)) return []
    const capacity = getFundCapacityStatus({ ...fund.capacity, dataDate: date.replaceAll('-', '') })
    if (!capacity.valid) return []
    const filled = capacity.issuedUnits / capacity.maxUnits * 100
    const remainingValue = capacity.isAtCapacity ? 0
      : fund.nav > 0 && fund.fieldObservations?.nav?.eligible ? capacity.remainingUnits * fund.nav / 1e10 : null
    return [{ ...fund, ...capacity, date, filled, remainingValue,
      status: capacity.isAtCapacity ? 'full' : filled >= threshold ? 'near' : 'open' }]
  }).sort((a, b) => b.filled - a.filled || (b.aum ?? 0) - (a.aum ?? 0))
  const types = [...new Set(funds.map((fund) => String(fund.type)))].sort((a, b) => Number(a) - Number(b))
  const needle = identityName(search)
  const scoped = funds.filter((fund) => (!category || String(fund.type) === category) &&
    (!needle || [fund.symbol, fund.name, fund.manager].some((name) => identityName(name || '').includes(needle))))
  const filtered = scoped.filter((fund) => status === 'all' || fund.status === status || (status === 'priority' && fund.status !== 'open'))
  const selected = funds.find((fund) => fund.insCode === selectedCode)
  const stateLabel = { full: 'پر', near: 'نزدیک سقف', open: 'ظرفیت آزاد' }
  const stateTone = { full: 'bg-rose-400/15 text-rose-200', near: 'bg-amber-400/15 text-amber-200', open: 'bg-emerald-400/15 text-emerald-200' }
  const columns = [
    { key: 'symbol', label: 'صندوق', value: (fund) => fund.symbol || fund.name,
      render: (fund) => <button type="button" className={link} onClick={() => onFund(fund.insCode)}>{fund.symbol || fund.name}</button> },
    { key: 'type', label: 'نوع صندوق', value: (fund) => FUND_TYPES[fund.type] || 'سایر' },
    { key: 'manager', label: 'مدیر', value: (fund) => fund.manager || null },
    { key: 'status', label: 'وضعیت صدور', value: (fund) => stateLabel[fund.status],
      render: (fund) => <span className={`${badge} whitespace-nowrap ${stateTone[fund.status]}`}>{stateLabel[fund.status]}</span> },
    { key: 'filled', label: 'درصد پرشدگی', numeric: true, value: (fund) => fund.filled,
      render: (fund) => <span className="whitespace-nowrap" title={`${money(fund.issuedUnits)} از ${money(fund.maxUnits)} واحد`}>
        {!fund.isAtCapacity && fund.filled > 99.99 ? 'بیش از ۹۹٫۹۹٪' : `${money(fund.filled)}٪`}
      </span> },
    { key: 'remaining', label: 'ظرفیت مانده (میلیارد تومان)', numeric: true, value: (fund) => fund.remainingValue,
      render: (fund) => <span className="whitespace-nowrap" title={`${money(fund.remainingUnits)} واحد باقی‌مانده`}>
        {fund.remainingValue > 0 && fund.remainingValue < 0.01 ? 'کمتر از ۰٫۰۱' : money(fund.remainingValue)}
      </span> },
    { key: 'aum', label: 'AUM (میلیارد تومان)', numeric: true, value: (fund) => fund.aum > 0 ? fund.aum / 1e10 : null,
      render: (fund) => money(fund.aum > 0 ? fund.aum / 1e10 : null) },
    { key: 'date', label: 'تاریخ داده سقف', value: (fund) => fund.date,
      render: (fund) => <a className={link} href={`https://www.tsetmc.com/instInfo/${fund.insCode}`} target="_blank" rel="noreferrer">{day(fund.date)} ↗</a> },
    { key: 'holders', label: 'دارندگان', render: (fund) => <button type="button" className={action} onClick={() => onFund(fund.insCode)}><Users size={14} /> مشاهده حقوقی‌ها</button> },
  ]
  return <section className="space-y-4">
    {selectedCode && <button type="button" className={link} onClick={() => onFund(null)}><ArrowLeft size={15} /> بازگشت به سقف صندوق‌ها</button>}
    {selected ? <>
      <Grid rows={[selected]} columns={columns.slice(0, -1)} keyOf={(fund) => fund.insCode} />
      <CapacityHolders market={market} workspace={workspace} fund={selected} onProfile={onProfile} />
    </> : <>
      <div className="b2b-toolbar">
        <label className="flex items-center gap-2 text-sm">نوع صندوق<select className={field} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">همه انواع</option>
          {types.map((type) => <option key={type} value={type}>{FUND_TYPES[type] || 'سایر'}</option>)}
        </select></label>
        <label className="flex items-center gap-2 text-sm">وضعیت<select className={field} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="priority">پر و نزدیک سقف</option>
          <option value="full">فقط پر</option>
          <option value="near">فقط نزدیک سقف</option>
          <option value="all">همه وضعیت‌ها</option>
        </select></label>
        <label className="flex items-center gap-2 text-sm">آستانه نزدیکی<select className={field} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>
          {[90, 95, 98, 99].map((value) => <option key={value} value={value}>{money(value)}٪ و بالاتر</option>)}
        </select></label>
        <input aria-label="جستجوی صندوق یا مدیر" className={field} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="جستجوی صندوق یا مدیر" />
      </div>
      <div className="b2b-report-strip" aria-live="polite">
        <span><strong className="text-white">{money(scoped.filter((fund) => fund.isAtCapacity).length)}</strong> پر</span>
        <span><strong className="text-white">{money(scoped.filter((fund) => fund.status === 'near').length)}</strong> نزدیک سقف</span>
        <span><strong className="text-white">{money(filtered.length)}</strong> در جدول</span>
        <span>داده سقف ۷ روز اخیر برای <strong className="text-white">{money(funds.length)} از {money(etfs.length)}</strong> صندوق بورسی</span>
      </div>
      {!market.capacityFunds ? <p className="b2b-empty">داده سقف صندوق‌ها دریافت نشد. صفحه را دوباره بارگذاری کنید.</p>
        : <Grid rows={filtered} columns={columns} keyOf={(fund) => fund.insCode} />}
    </>}
    <p className="text-xs leading-6 text-slate-400">پرشدگی از نسبت واحدهای صادرشده به سقف ثبت‌شده در تابلو به دست می‌آید. مبلغ ظرفیت مانده با آخرین NAV معتبر برآورد می‌شود. سقف صدور و امکان معامله واحدهای موجود در بازار دو موضوع جدا هستند.</p>
  </section>
}

function Rate({ rate }) {
  return rate ? <span className="whitespace-nowrap" title={`بازده ۳۰روزه سالانه‌شده · ${day(rate.date)}`}>{money(rate.value)}٪</span> : '—'
}

function declaredRateFor(fund) {
  const record = declaredRateAudit.rates[String(fund?.regNo ?? '')]
  return Number.isFinite(record?.[0]) && record[1] ? record : null
}

function DeclaredFundRate({ fund }) {
  const record = declaredRateFor(fund)
  if (!record) return '—'
  const [rate, source, note] = record
  return <a href={source} target="_blank" rel="noopener noreferrer" className={`${link} whitespace-nowrap`}
    title={`${note} · بررسی: ${day(declaredRateAudit.checkedAt)}`}>
    {note?.startsWith('حداکثر') ? 'تا ' : ''}{money(rate)}٪
    {note?.startsWith('پیش‌بینی مؤثر سالانه آبان') && <span className="block text-xs text-slate-400">پیش‌بینی آبان</span>}
  </a>
}

const realizedHoldingColumns = [['monthly', 'یک‌ماهه'], ['quarterly', 'سه‌ماهه']].map(([period, name]) => {
  const label = `بازدهی محقق‌شده ${name}`
  const value = (row) => realizedHoldingReturn(row.fund, period)
  return {
    key: period, label, numeric: true, value,
    exportLabel: `${label} (٪؛ درآمد ثابت سالانه، سایر ساده)`,
    render: (row) => {
      const rate = value(row)
      const market = row.fund.marketRealizedReturns?.[period]
      const source = market
        ? `قیمت پایانی تعدیل‌شده · ${day(market.startDate)} تا ${day(market.endDate)} · بازده دوره ${money(market.periodReturn)}٪`
        : 'بازده دوره‌ای گزارش‌شده در فیپیران'
      return rate == null ? '—' : <span className="whitespace-nowrap" title={source}>{money(rate)}٪</span>
    },
  }
})

const dailyMethod = 'منبع: فهرست دارندگان عمده TSETMC. تاریخ، روز ثبت تغییر در فهرست است. مبالغ خرید و فروش از تغییر واحدها و قیمت پایانی برآورد شده‌اند.'
const dailyLimits = 'مبلغ ورود و خروج از فهرست، ارزش دارایی در اولین و آخرین مشاهده است. جمع‌ها بر اساس علامت مبلغ ردیف‌های فیلترشده‌اند. نرخ صندوق بر اساس آخرین داده موجود است.'
const dailyRateText = (rate) => rate ? `${rate.note?.startsWith('حداکثر') ? 'تا ' : ''}${money(rate.value)}٪` : '—'
const dailyCategory = (fund) => Object.hasOwn(FUND_TYPES, fund.category) ? String(fund.category) : 'other'
const signedNum = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const amountTone = (value) => value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral'
const dailyAmount = (row) => row.signedAmount == null ? '—' : signedNum.format(row.signedAmount)
const holdingValueLabel = { enter: 'ارزش دارایی در ورود', exit: 'ارزش دارایی پیش از خروج' }
const largeAmountLabel = 'بالای ۵۰ میلیارد تومان'

export function DailyReport({ market, workspace, onProfile, onAffiliation }) {
  const [selectedDate, setDate] = useState(null)
  const [category, setCategory] = useState('all')
  const [event, setEvent] = useState('all')
  const [relation, setRelation] = useState('all')
  const [largeAmountOnly, setLargeAmountOnly] = useState(false)
  const [sort, setSort] = useState({ key: 'amount', direction: -1 })
  const [audit, setAudit] = useState(declaredRateAudit)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const availableDays = useMemo(() => [...new Set([market.newest, ...market.rows.map((row) => row[0])])].sort((a, b) => b - a), [market])
  const date = selectedDate ?? availableDays[0]
  const today = todayISO()
  useEffect(() => {
    const controller = new AbortController()
    fetch('/data/fixed-income-declared-rates.json', { signal: controller.signal, cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .then((next) => { if (!controller.signal.aborted && next?.rates && next.checkedAt >= declaredRateAudit.checkedAt) setAudit(next) })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  const dailyRows = useMemo(() => dailyHolderRows(market, workspace, date, audit, today), [market, workspace, date, audit, today])
  const types = Object.fromEntries([...new Set(market.catalog.funds.map(dailyCategory))].map((key) => [key, FUND_TYPES[key] || 'سایر']))
  const rows = dailyRows.filter((r) => (category === 'all' || dailyCategory(r.fund) === category) &&
    (event === 'all' || r.event === event) && (relation === 'all' || isLinkedAffiliation(r.affiliation) === (relation === 'linked')) &&
    (!largeAmountOnly || Math.abs(r.signedAmount ?? 0) > 50))
  const totals = dailyAmountTotals(rows)
  const summary = [
    { label: 'جمع مبالغ مثبت', value: signedNum.format(totals.positive), tone: 'positive' },
    { label: 'جمع مبالغ منفی', value: signedNum.format(totals.negative), tone: 'negative' },
    { label: 'خالص مبالغ', value: signedNum.format(totals.net), tone: amountTone(totals.net) },
  ]
  const columns = [
    { key: 'date', label: 'تاریخ تراکنش', numeric: true, value: (r) => r.date, render: (r) => <span className="whitespace-nowrap">{day(r.date)}</span>, pdfWidth: 88, pdfText: (r) => day(r.date) },
    { key: 'fund', label: 'نماد صندوق', value: (r) => r.fund.symbol, pdfWidth: 78 },
    { key: 'category', label: 'نوع صندوق', value: (r) => FUND_TYPES[r.fund.category] || 'سایر', pdfWidth: 89 },
    { key: 'manager', label: 'مدیر صندوق', value: (r) => r.fund.manager || null, pdfWidth: 148 },
    { key: 'event', label: 'نوع تراکنش', value: (r) => dailyEvents[r.event], render: (r) => <span className={`${badge} ${eventTone[r.event]} whitespace-nowrap`}>{dailyEvents[r.event]}</span>, pdfWidth: 95 },
    { key: 'rate', label: 'نرخ بازدهی سالانه صندوق', numeric: true, value: (r) => r.rate?.value,
      render: (r) => r.rate ? <div className="whitespace-nowrap" title={`${r.rate.note || 'بازده ماهانه سالانه‌شده با توان ۳۶۵÷۳۰'} · ${day(r.rate.date)}`}>
        {r.rate.kind === 'اعلامی' ? <a className={link} href={r.rate.source} target="_blank" rel="noreferrer">{dailyRateText(r.rate)}</a> : <span>{dailyRateText(r.rate)}</span>}
        <span className="block text-xs text-slate-400">{r.rate.kind}</span>
      </div> : '—', pdfWidth: 129, pdfText: (r) => r.rate ? `${dailyRateText(r.rate)} · ${r.rate.kind}\n${day(r.rate.date)}` : '—', pdfLink: (r) => r.rate?.kind === 'اعلامی' ? r.rate.source : null },
    { key: 'holder', label: 'نام خریدار/فروشنده', value: (r) => r.name, render: (r) => <button type="button" className={`${link} min-w-40`} onClick={() => onProfile(r.key)}>{r.name}</button>, pdfWidth: 221 },
    { key: 'amount', label: 'مبلغ (میلیارد تومان)', numeric: true, value: (r) => r.signedAmount,
      render: (r) => <>
        <bdi className="whitespace-nowrap tabular-nums" data-amount-tone={amountTone(r.signedAmount)}>{dailyAmount(r)}</bdi>
        {r.holdingValue != null && <span className="block text-xs text-slate-400">{holdingValueLabel[r.event]}</span>}
      </>,
      pdfWidth: 115, pdfText: (r) => r.holdingValue == null ? dailyAmount(r) : `${dailyAmount(r)}\n${holdingValueLabel[r.event]}` },
    { key: 'affiliation', label: 'نوع ارتباط', value: (r) => affiliationLabel(r.affiliation), render: (r) => <div className="flex flex-col items-start gap-1">
      <Affiliation value={r.affiliation} />
      <button type="button" className="b2b-text-button whitespace-nowrap" aria-label={`ثبت ارتباط ${r.name} و ${r.fund.symbol}`} onClick={() => onAffiliation(r.key, r.fund)}>
        <Link2 size={13} /> ثبت ارتباط
      </button>
    </div>, pdfWidth: 137 },
  ]
  const filters = [types[category] || 'همه صندوق‌ها', dailyEvents[event] || 'همه تراکنش‌ها', dailyRelationOptions[relation] || 'همه رابطه‌ها']
  if (largeAmountOnly) filters.push(largeAmountLabel)
  const filterSelect = (label, value, setValue, options) => <label className="flex items-center gap-2 text-sm">{label}
    <select className={field} aria-label={label} value={value} onChange={(e) => setValue(e.target.value)}>
      <option value="all">همه</option>{Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  </label>
  async function download() {
    if (exporting || !rows.length) return
    setExporting(true)
    setExportError('')
    try {
      const { exportDailyReport } = await import('../lib/b2bDailyPdf')
      await exportDailyReport({ date: isoDate(date), displayDate: day(date), filters, summary,
        rows: sortedRows(rows, columns, sort), columns, notes: [dailyMethod, dailyLimits] })
    } catch {
      setExportError('ساخت PDF انجام نشد. دوباره امتحان کنید.')
    } finally { setExporting(false) }
  }
  return <section className="space-y-3" aria-label="گزارش تغییرات روزانه صندوق‌ها">
    <div className="b2b-toolbar">
      <label className="flex items-center gap-2 text-sm">روز گزارش<select className={field} aria-label="روز گزارش" value={date} onChange={(e) => setDate(Number(e.target.value))}>
        {availableDays.map((value) => <option key={value} value={value}>{day(value)}</option>)}
      </select></label>
      {filterSelect('نوع صندوق', category, setCategory, types)}
      {filterSelect('نوع تراکنش', event, setEvent, dailyEvents)}
      {filterSelect('نوع رابطه', relation, setRelation, dailyRelationOptions)}
      <label className="b2b-button cursor-pointer whitespace-nowrap">
        <input type="checkbox" className="accent-emerald-300" checked={largeAmountOnly} onChange={(e) => setLargeAmountOnly(e.target.checked)} />
        {largeAmountLabel}
      </label>
      <button type="button" className={`${action} ms-auto`} disabled={exporting || !rows.length} onClick={download}><FileText size={16} />{exporting ? 'در حال ساخت PDF…' : 'خروجی PDF'}</button>
    </div>
    {exportError && <p role="alert" className="text-sm text-rose-300">{exportError}</p>}
    <div className="b2b-report-strip" aria-live="polite"><span>نمایش <strong className="text-white">{money(rows.length)}</strong> از {money(dailyRows.length)} تغییر ثبت‌شده</span><span>آخرین روز گزارش: {day(market.newest)}</span></div>
    <dl className="b2b-daily-totals" aria-label="جمع مبالغ ردیف‌های فیلترشده به میلیارد تومان">
      {summary.map(({ label, value, tone }) => <div key={label}>
        <dt>{label}</dt><dd><bdi data-amount-tone={tone}>{value}</bdi> <small>میلیارد تومان</small></dd>
      </div>)}
    </dl>
    <Grid columns={columns} rows={rows} keyOf={(r) => `${r.date}:${r.fund.code}:${r.key}:${r.event}`} order={sort} onOrderChange={setSort} compact />
    <p className="text-xs leading-6 text-slate-400">{dailyMethod} {dailyLimits}</p>
  </section>
}

export function WeeklyReport({ market, target, workspace, onProfile, onFollow, onAffiliation, contacts, addingContact, onAddContact, leadsOnly = false }) {
  const [days, setDays] = useState(7)
  const [scope, setScope] = useState(leadsOnly ? 'leads' : 'all')
  const [query, setQuery] = useState('')
  const [event, setEvent] = useState('all')
  const result = useMemo(() => weeklyActivity(market, target, workspace, days), [market, target, workspace, days])
  const queryKey = identityName(query)
  const rows = result.rows.filter((row) => (!queryKey || [row.name, row.fund.symbol, row.fund.manager].some((value) => identityName(value).includes(queryKey))) &&
    (scope === 'all' || (scope === 'leads' && row.candidate) || row.affiliation.status === scope) &&
    (event === 'all' || (event === 'buy' && row.buyDays) || (event === 'sell' && row.sellDays) || (event === 'entry' && (row.enter || row.exit))))
  if (scope === 'leads') rows.sort((a, b) => b.breadth - a.breadth || b.net - a.net || b.latest - a.latest)
  const saved = new Set(contacts.filter((contact) => contact.fund === target.code).map((contact) => contact.holder))
  const columns = [
    { key: 'add', label: 'لیست تماس', render: (r) => <button type="button" className={saved.has(r.key) ? 'b2b-icon-button text-emerald-200' : 'b2b-add-contact'}
      disabled={Boolean(addingContact)} aria-label={saved.has(r.key) ? `مشاهده ${r.name} در لیست تماس` : `افزودن ${r.name} به لیست تماس`}
      title={saved.has(r.key) ? 'در لیست تماس · باز کردن ردیف' : 'افزودن به لیست تماس'}
      onClick={() => saved.has(r.key) ? onFollow(r.key, r.name) : onAddContact(r.key, r.name)}>
      {addingContact === r.key ? '…' : saved.has(r.key) ? <Check size={17} /> : <Plus size={18} />}
    </button> },
    { key: 'holder', label: 'حقوقی', value: (r) => r.name, render: (r) => <button type="button" className={link} onClick={() => onProfile(r.key)}>{r.name}</button> },
    { key: 'targetHolding', label: `دارایی در ${target.symbol}`, numeric: true, value: (r) => r.targetHolding?.ownership,
      exportValue: (r) => r.targetHolding ? 'ما را دارد' : 'در فهرست دارندگان عمده نیست',
      render: (r) => r.targetHolding ? <div className="min-w-36 space-y-1">
        <span className="b2b-tag whitespace-nowrap">ما را دارد{r.targetHolding.ownership != null && ` · ${percent.format(r.targetHolding.ownership)}٪`}</span>
        <p className="text-xs text-slate-300">{r.targetHolding.value == null ? 'ارزش نامشخص' : `${money(r.targetHolding.value)} میلیارد تومان`}</p>
        <p className="text-xs text-slate-400">{day(r.targetHolding.date)}</p>
      </div> : <span className="whitespace-nowrap text-xs text-slate-400" title="در آخرین فهرست دارندگان عمده صندوق هدف مشاهده نشده است.">در فهرست نیست</span> },
    { key: 'fund', label: 'صندوق مقصد', value: (r) => r.fund.symbol },
    { key: 'manager', label: 'مدیر صندوق', value: (r) => r.fund.manager || null },
    { key: 'buy', label: 'خرید', numeric: true, value: (r) => r.buyDays ? r.buy : null, render: (r) => <span className="text-emerald-200">{money(r.buyDays ? r.buy : null)}</span> },
    { key: 'sell', label: 'فروش', numeric: true, value: (r) => r.sellDays ? r.sell : null, render: (r) => <span className="text-rose-200">{money(r.sellDays ? r.sell : null)}</span> },
    { key: 'crossing', label: 'ورود / خروج', numeric: true, value: (r) => r.enter + r.exit, render: (r) => r.enter || r.exit ? `${money(r.enter)} / ${money(r.exit)}` : '—' },
    { key: 'scope', label: 'وابستگی به صندوق مقصد', value: (r) => affiliationLabel(r.affiliation), render: (r) => <Affiliation value={r.affiliation} /> },
    { key: 'rate', label: 'بازده ۳۰روزه سالانه‌شده', numeric: true, value: (r) => r.rate?.value, render: (r) => <Rate rate={r.rate} /> },
    { key: 'gap', label: 'فاصله تا هدف', numeric: true, value: (r) => r.gap, render: (r) => <span className={r.gap > 0 ? 'text-emerald-200' : r.gap < 0 ? 'text-rose-200' : ''} dir="ltr">{r.gap == null ? '—' : `${r.gap > 0 ? '+' : ''}${money(r.gap)}`}</span> },
    { key: 'breadth', label: 'صندوق‌های دارنده', numeric: true, value: (r) => r.breadth, render: (r) => money(r.breadth) },
    { key: 'action', label: 'اقدام', pin: true, render: (r) => <div className="min-w-28">
      {r.candidate ? <><button type="button" className={link} onClick={() => onFollow(r.key, r.name)}>پیگیری</button><p className="mt-1 text-xs text-slate-300">{r.gap == null ? 'بررسی نرخ و وابستگی' : r.gap > 0 ? 'مزیت نرخ · بررسی وابستگی' : r.gap < 0 ? 'پیشنهاد قوی‌تر · بررسی وابستگی' : 'نرخ برابر · بررسی وابستگی'}</p></> :
        <span className="text-xs text-slate-400">{[r.affiliation.status, r.targetAffiliation.status].some((status) => ['internal', 'group', 'related', 'keyword'].includes(status)) ? 'وابستگی به مقصد یا هدف' : r.fund.code === target.code ? 'خود صندوق هدف' : r.enter || r.exit ? `ورود ${money(r.enter)} · خروج ${money(r.exit)}` : 'بدون خرید خالص یا داده کافی'}</span>}
      <button type="button" className="b2b-text-button mt-1" aria-label={`ثبت وابستگی ${r.name} و ${r.fund.symbol}`} onClick={() => onAffiliation(r.key, r.fund)}><Link2 size={13} /> ثبت وابستگی</button>
    </div> },
  ]
  const leads = new Set(result.rows.filter((row) => row.candidate).map((row) => row.key)).size
  return <section className="space-y-3">
    <div className="b2b-toolbar">
      <div className="b2b-search"><Search size={16} /><input aria-label="جست‌وجوی حقوقی یا صندوق" placeholder="حقوقی، صندوق یا مدیر…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <select className={field} aria-label="بازه گزارش" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>۷ روز اخیر</option><option value={14}>۱۴ روز اخیر</option><option value={30}>۳۰ روز اخیر</option></select>
      <select className={field} aria-label="وابستگی و فرصت" value={scope} onChange={(e) => setScope(e.target.value)}><option value="all">همه وابستگی‌ها</option><option value="leads">فقط فرصت‌های احتمالی</option>{Object.entries(affiliationLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
      <select className={field} aria-label="نوع تغییر" value={event} onChange={(e) => setEvent(e.target.value)}><option value="all">خرید و فروش و ورود و خروج</option><option value="buy">خرید</option><option value="sell">فروش</option><option value="entry">ورود و خروج فهرست</option></select>
      <button type="button" className={action} onClick={() => exportRowsToCsv({ fileName: `rasad-weekly-${target.symbol}`, rows, columns: [
        ...columns.filter((c) => c.value).map((c) => ({ label: c.label, exportValue: c.exportValue || c.value })),
        { label: `درصد مالکیت در ${target.symbol}`, exportValue: (r) => r.targetHolding?.ownership },
        { label: `ارزش دارایی در ${target.symbol} (میلیارد تومان)`, exportValue: (r) => r.targetHolding?.value },
        { label: `تاریخ گزارش دارایی در ${target.symbol}`, exportValue: (r) => r.targetHolding ? day(r.targetHolding.date) : '' },
      ] })}><Download size={15} /> CSV جدول</button>
    </div>
    <div className="b2b-report-strip">
      <span><strong className="text-white">{target.symbol}</strong> · مدیر {target.manager || 'نامشخص'} · <Rate rate={result.targetRate} /></span>
      <span>{day(result.since)} تا {day(market.newest)}</span>
      <span className="text-emerald-200">{money(leads)} حقوقی با فرصت احتمالی</span><span>{money(rows.length)} ردیف</span>
    </div>
    <Grid columns={columns} rows={rows} keyOf={(r) => `${r.key}:${r.fund.code}`} />
    <p className="text-xs text-slate-400">دارایی در صندوق هدف بر اساس آخرین فهرست دارندگان عمده است. «در فهرست نیست» می‌تواند شامل دارایی‌های پایین‌تر از حد نمایش فهرست باشد.</p>
    <p className="text-xs leading-6 text-slate-400"><Filter size={13} className="me-1 inline" /> ارقام خرید و فروش میلیارد تومان و برآورد از تغییر دارندگان عمده‌اند. فاصله برابر بازده سالانه‌شده صندوق هدف منهای مقصد، به واحد درصد و بر مبنای داده هم‌تاریخ و هم‌منبع است. روی برچسب وابستگی مستند کلیک کن تا زنجیره و منابع باز شوند.</p>
  </section>
}

const contactsFor = (data, name) => data?.profiles.find((entry) => [entry.name, ...entry.aliases].some((alias) => identityName(alias) === identityName(name)))

function ContactLinks({ record }) {
  return <span className="b2b-contact-links">
    {record.phone && <a href={`tel:${record.phone}`} className={action}><Phone size={14} /><bdi>{record.phone}</bdi></a>}
    {record.email && <a href={`mailto:${record.email}`} className={action}><Mail size={14} /><bdi>{record.email}</bdi></a>}
    {!record.phone && !record.email && <span className="text-slate-400">—</span>}
  </span>
}

function ContactSource({ record }) {
  return <div className="min-w-24"><a className={link} href={record.url} target="_blank" rel="noreferrer">{record.source || 'مشاهده منبع'} ↗</a>
    {record.status === 'review' ? <p className="text-xs text-amber-200">نیازمند بازبینی</p> :
      record.status === 'unavailable' ? <p className="text-xs text-amber-200">منبع در آخرین بررسی در دسترس نبود</p> :
      record.checkedAt && <p className="text-xs text-slate-400">بازبینی {day(record.checkedAt)}</p>}
    {record.date && <p className="text-xs text-slate-400">{record.date}</p>}
  </div>
}

function HolderContacts({ data, actorKey, actor, publicCompany, connections, onContact, onFollow }) {
  const found = contactsFor(data, actor.name)
  const issuer = data?.issuers?.[actorKey]
  const latest = issuer?.latestReport || issuer?.report
  const people = [...(found?.people || []), ...(issuer?.people || []), ...(publicCompany?.people || [])]
  const publicPeople = people.filter((person, index) => people.findIndex((r) => identityName(r.name) === identityName(person.name)) === index)
  const followAction = (r) => onFollow && (r.phone || r.email) ? <button className={action} onClick={() => onFollow([r.name || r.label, r.phone, r.email].filter(Boolean).join(' · '))}>پیگیری با این مسیر</button> : null
  return <div className="b2b-contact-section">
    <div className="b2b-section-heading"><h3><Users size={18} /> افراد و سمت‌های کاری</h3>
      {issuer && <div className="flex flex-wrap gap-2">
        <a href={issuer.url} className={action} target="_blank" rel="noreferrer">پرونده کدال · {issuer.symbol} ↗</a>
        {latest && <a href={latest.url} className={action} target="_blank" rel="noreferrer">افشای ترکیب هیئت‌مدیره · {latest.date} ↗</a>}
      </div>}
    </div>
    <Grid columns={[
      { key: 'name', label: 'نام', value: (r) => r.name },
      { key: 'role', label: 'سمت در منبع', value: (r) => r.role },
      { key: 'contact', label: 'تماس کاری', render: (r) => <ContactLinks record={r} /> },
      { key: 'source', label: 'منبع', render: (r) => <ContactSource record={r} /> },
      { key: 'save', label: 'اقدام', render: (r) => <div className="flex flex-wrap gap-2">{followAction(r)}<button className={action} onClick={() => onContact(actor, r)}><Plus size={14} /> افزودن رابطه</button></div> },
    ]} rows={publicPeople} keyOf={(r) => r.name} />
    <p className="text-xs text-slate-400">برای اختیار تصمیم‌گیری درباره خرید صندوق، سمت و حدود اختیار را هنگام پیگیری بررسی کن.</p>
    {connections.length > 0 && <Grid columns={[
      { key: 'name', label: 'مخاطب دفتر من', value: (r) => r.other.name },
      { key: 'role', label: 'سمت ثبت‌شده', value: (r) => r.role },
      { key: 'contact', label: 'راه تماس ذخیره‌شده', value: (r) => r.other.contact },
    ]} rows={connections} keyOf={(r) => r.id} />}
    <div className="b2b-section-heading"><h3><Phone size={17} /> راه‌های ارتباط با سازمان</h3><span>{data?.reviewedAt ? `گردآوری منابع · ${day(data.reviewedAt)}` : 'دفتر، واحد سازمانی و نشانی'}</span></div>
    {!data || data.unavailable ? <p className="b2b-empty">{data?.unavailable ? 'فهرست تماس‌های عمومی در دسترس نیست.' : 'در حال دریافت اطلاعات تماس…'}</p> :
      <Grid columns={[
        { key: 'label', label: 'واحد یا مسیر تماس', value: (r) => r.label },
        { key: 'contact', label: 'تلفن و ایمیل', render: (r) => <ContactLinks record={r} /> },
        { key: 'address', label: 'نشانی', value: (r) => r.address, render: (r) => r.address ? <span className="b2b-address"><MapPin size={15} />{r.address}</span> : '—' },
        { key: 'source', label: 'منبع', render: (r) => <ContactSource record={r} /> },
        { key: 'follow', label: 'اقدام', render: followAction },
      ]} rows={found?.contacts || []} keyOf={(r) => r.label} />}
    {publicCompany && <div className="flex flex-wrap gap-2">{publicCompany.links.map((source) =>
      <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className={action}>{source.label} ↗</a>)}</div>}
  </div>
}

export function HolderDetail({ market, actorKey, workspace, contactData, target, onTargetChange, onBack, onFollow, onRelationships, onContact }) {
  const [tab, setTab] = useState('contacts')
  const [category, setCategory] = useState('all')
  const [holdingsSort, setHoldingsSort] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const profile = useMemo(() => holderProfile(market, actorKey, workspace), [market, actorKey, workspace])
  if (!profile) return <p>دارنده پیدا نشد.</p>
  const publicCompany = companyProfiles.find((item) => item.names.some((name) => identityName(name) === identityName(profile.actor.name)))
  const office = contactsFor(contactData, profile.actor.name)?.contacts.find((r) => (r.phone || r.email) && !['review', 'unavailable'].includes(r.status))
  const holdingTotal = profile.holdings.filter((row) => row.value != null).reduce((total, row) => total + row.value, 0)
  const categories = [...new Set(profile.holdings.map((row) => String(row.fund.category ?? 'other')))]
  const filteredHoldings = profile.holdings.filter((row) => category === 'all' || String(row.fund.category ?? 'other') === category)
  const targetRate = declaredRateFor(target)?.[0]
  const rateDifference = (fund) => {
    const rate = declaredRateFor(fund)?.[0]
    return Number.isFinite(rate) && Number.isFinite(targetRate) ? Math.round((rate - targetRate) * 100) / 100 : null
  }
  const holdingsColumns = [
    { key: 'fund', label: 'صندوق', value: (r) => r.fund.symbol },
    { key: 'manager', label: 'مدیر', value: (r) => r.fund.manager || null },
    { key: 'affiliation', label: 'وابستگی به صندوق', value: (r) => affiliationLabel(r.affiliation), render: (r) => <Affiliation value={r.affiliation} /> },
    { key: 'date', label: 'تاریخ آخرین گزارش', numeric: true, value: (r) => r.date, render: (r) => day(r.date), exportValue: (r) => r.date ? day(r.date) : null },
    { key: 'amount', label: 'ارزش (میلیارد تومان)', numeric: true, value: (r) => r.value, render: (r) => money(r.value) },
    { key: 'percent', label: 'درصد مالکیت', numeric: true, value: (r) => r.ownership, render: (r) => r.ownership == null ? '—' : `${money(r.ownership)}٪` },
    { key: 'aum', label: 'AUM صندوق (میلیارد تومان)', numeric: true, value: (r) => Number.isFinite(r.fund.aum) && r.fund.aum > 0 ? r.fund.aum / 1e10 : null,
      render: (r) => <span className="whitespace-nowrap" title={`دارایی کل صندوق · ${day(r.fund.fieldObservations?.aum?.date || r.fund.dataDate)}`}>{money(Number.isFinite(r.fund.aum) && r.fund.aum > 0 ? r.fund.aum / 1e10 : null)}</span> },
    { key: 'declaredRate', label: 'نرخ سود اعلامی YTM', exportLabel: 'نرخ سود اعلامی YTM (درصد)', numeric: true, value: (r) => declaredRateFor(r.fund)?.[0] ?? null,
      render: (r) => <DeclaredFundRate fund={r.fund} /> },
    ...realizedHoldingColumns,
    ...(target ? [{ key: 'rateDifference', label: `اختلاف با ${target.symbol} (واحد درصد)`, numeric: true, value: (r) => rateDifference(r.fund),
      render: (r) => {
        const difference = rateDifference(r.fund)
        return difference == null ? '—' : <span className={`whitespace-nowrap font-bold ${difference > 0 ? 'text-rose-200' : difference < 0 ? 'text-emerald-200' : 'text-slate-300'}`}
          title={`نرخ ${r.fund.symbol} منهای نرخ ${target.symbol}؛ مثبت یعنی نرخ این صندوق بالاتر است.`}>
          <bdi dir="ltr">{difference > 0 ? '+' : difference < 0 ? '−' : ''}{money(Math.abs(difference))}</bdi>
        </span>
      } }] : []),
  ]
  const downloadHoldings = async () => {
    const columns = [...holdingsColumns, { label: 'توضیح نرخ اعلامی', value: (r) => declaredRateFor(r.fund)?.[2] }]
    setExportError('')
    setExporting(true)
    try {
      await exportHoldingsToXlsx({
        columns: columns.map((col) => col.exportLabel ?? col.label),
        rows: sortedRows(filteredHoldings, holdingsColumns, holdingsSort)
          .map((row) => columns.map((col) => (col.exportValue ?? col.value)(row))),
        fileName: `رصد-دارایی‌ها-${profile.actor.name}`,
      })
    } catch {
      setExportError('دریافت فایل اکسل انجام نشد. دوباره تلاش کنید.')
    } finally {
      setExporting(false)
    }
  }
  const activityColumns = [holdingsColumns[0], holdingsColumns[1], { ...holdingsColumns[3], label: 'تاریخ' }, {
    key: 'type', label: 'رویداد', value: (r) => events[r.event], render: (r) => <span className={`${badge} ${eventTone[r.event]}`}>{events[r.event]}</span>,
  }, holdingsColumns[4]]
  return <section className="space-y-4">
    <div className="b2b-profile-head">
      <div><button type="button" onClick={onBack} className={link}><ArrowLeft size={15} /> بازگشت</button><h2 className="mt-2 text-2xl font-black">{profile.actor.name}</h2></div>
      <div className="flex flex-wrap items-center gap-2">
        {office && <ContactLinks record={office} />}
        {onFollow && <button type="button" className="b2b-primary" onClick={() => onFollow(actorKey, profile.actor.name)}><Plus size={15} /> ثبت پیگیری صندوق هدف</button>}
      </div>
    </div>
    <div className="b2b-report-strip">
      <span><strong className="text-white">{money(profile.holdings.length)}</strong> صندوق در آخرین فهرست‌های منتشرشده</span>
      <span><strong className="text-white">{profile.holdings.some((r) => r.value != null) ? money(holdingTotal) : '—'}</strong> میلیارد تومان ارزش مشاهده‌شده</span>
      <span><strong className="text-white">{money(new Set(profile.activity.filter((r) => r.event === 'up' && r.value != null).map((r) => r.fund.code)).size)}</strong> صندوق با خرید مشاهده‌شده در ۳۰ روز</span>
    </div>
    <nav className="b2b-tabs" aria-label="بخش‌های پروفایل حقوقی">
      {[['contacts', 'تماس و افراد'], ['holdings', 'دارایی‌ها'], ['activity', 'خرید و فروش ۳۰ روز'], ['links', 'وابستگی‌ها']].map(([id, label]) =>
        <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </nav>
    {tab === 'contacts' && <HolderContacts data={contactData} actorKey={actorKey} actor={profile.actor} publicCompany={publicCompany} connections={profile.connections.filter((r) => r.other.kind === 'person')}
      onContact={onContact} onFollow={onFollow && ((contact) => onFollow(actorKey, profile.actor.name, contact))} />}
    {tab === 'holdings' && <>
      <div className="b2b-toolbar">
        <label className="flex flex-wrap items-center gap-2 text-sm">نوع صندوق<select className={field} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">همه انواع صندوق</option>
          {categories.map((id) => <option key={id} value={id}>{FUND_TYPES[id] || 'سایر'}</option>)}
        </select></label>
        <label className="flex flex-wrap items-center gap-2 text-sm">صندوق من برای مقایسه<select className={`${field} max-w-64`} value={target?.code || ''} onChange={(e) => onTargetChange(e.target.value)}>
          <option value="">بدون مقایسه</option>
          {market.catalog.funds.map((fund) => <option key={fund.code} value={fund.code}>{fund.symbol} · {FUND_TYPES[fund.category] || 'سایر'}</option>)}
        </select></label>
        {target && <span className="text-sm text-slate-300">نرخ {target.symbol}: <DeclaredFundRate fund={target} /></span>}
        <span className="text-xs text-slate-400">نمایش {money(filteredHoldings.length)} از {money(profile.holdings.length)} صندوق</span>
        <button type="button" className={action} disabled={exporting || !filteredHoldings.length} onClick={downloadHoldings}>
          <Download size={15} /> {exporting ? 'در حال آماده‌سازی…' : 'خروجی اکسل'}
        </button>
      </div>
      {exportError && <p role="alert" className="text-sm text-rose-200">{exportError}</p>}
      {target && <p className="text-xs text-slate-400">اختلاف = نرخ صندوق − نرخ {target.symbol}؛ عدد مثبت یعنی نرخ بالاتر از صندوق شما. {targetRate == null ? `نرخ اعلامی ${target.symbol} موجود نیست.` : 'نرخ‌های پیش‌بینی‌شده با برچسب مشخص‌اند.'}</p>}
      <p className="text-xs text-slate-400">بازده محقق‌شده صندوق‌های درآمد ثابت بورسی از قیمت پایانی تعدیل‌شده و به‌صورت مرکب سالانه محاسبه می‌شود. برای سایر انواع صندوق، بازده ساده همان دوره نمایش داده می‌شود.</p>
      <Grid columns={holdingsColumns} rows={filteredHoldings} keyOf={(r) => r.fund.code} order={holdingsSort} onOrderChange={setHoldingsSort} />
      <p className="text-xs text-slate-400">تاریخ آخرین گزارش می‌تواند بین صندوق‌ها فرق کند. عددها فقط دارایی‌های مشاهده‌شده در فهرست دارندگان عمده را پوشش می‌دهند.</p>
    </>}
    {tab === 'activity' && <Grid columns={activityColumns} rows={profile.activity} keyOf={(r) => `${r.date}:${r.fund.code}:${r.event}`} />}
    {tab === 'links' && <>
      <div className="b2b-section-heading"><h3><Link2 size={17} /> سازمان‌ها و صندوق‌های مرتبط</h3><button type="button" className={action} onClick={onRelationships}>افزودن وابستگی</button></div>
      <Grid columns={[
        { key: 'name', label: 'شخص، شرکت یا صندوق', value: (r) => r.name },
        { key: 'relation', label: 'رابطه و سمت', value: (r) => r.relationship },
        { key: 'source', label: 'مدرک', render: (r) => r.url ? <a className={link} href={r.url} target="_blank" rel="noreferrer">{r.source || 'مشاهده منبع'} {r.date && `· ${day(r.date)}`} ↗</a> : 'ثبت‌شده در فضای کاری شما' },
      ]} rows={[
        ...(publicCompany?.companies || []),
        ...profile.publicLinks.map((r) => ({ ...r, name: identityName(r.from) === identityName(profile.actor.name) ? r.to : r.from })),
        ...profile.connections.filter((r) => r.other.kind !== 'person').map((r) => ({ name: r.other.name, relationship: [r.label, r.role].filter(Boolean).join(' · ') })),
      ]} keyOf={(r, i) => `${r.name}:${i}`} />
    </>}
  </section>
}

export function HolderDirectory({ market, contactData, onProfile }) {
  const [query, setQuery] = useState('')
  const [withContact, setWithContact] = useState(false)
  const key = identityName(query)
  const rows = useMemo(() => {
    const counts = new Map()
    const assets = new Map()
    for (const row of market.holdings) {
      counts.set(row[2], (counts.get(row[2]) || 0) + 1)
      if (Number.isFinite(row[5])) assets.set(row[2], (assets.get(row[2]) || 0) + row[5])
    }
    return Object.entries(market.catalog.holders).filter(([, item]) => item.kind === 'legal').map(([id, item]) => ({
      id, name: item.name, current: counts.get(id) || 0, history: item.codes.length, assets: assets.get(id) ?? null,
      hasContact: Boolean(contactsFor(contactData, item.name)?.contacts.some((r) => r.phone || r.email)),
      hasIssuer: Boolean(contactData?.issuers?.[id]),
    })).sort((a, b) => b.current - a.current || a.name.localeCompare(b.name, 'fa'))
  }, [market, contactData])
  const visible = rows.filter((row) => (!key || identityName(row.name).includes(key)) && (!withContact || row.hasContact))
  return <section className="space-y-3">
    <div className="b2b-toolbar"><div className="b2b-search">
      <Search size={16} /><input aria-label="جست‌وجوی پروفایل حقوقی" placeholder="نام حقوقی را جست‌وجو کن…" value={query} onChange={(event) => setQuery(event.target.value)} />
    </div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={withContact} onChange={(e) => setWithContact(e.target.checked)} /> فقط دارای تلفن یا ایمیل</label>
      <span className="text-sm text-slate-300">{money(visible.length)} حقوقی</span></div>
    <Grid key={key} columns={[
      { key: 'name', label: 'حقوقی', value: (r) => r.name, render: (r) => <button className={link} onClick={() => onProfile(r.id)}>{r.name}</button> },
      { key: 'current', label: 'صندوق در آخرین فهرست‌ها', numeric: true, value: (r) => r.current, render: (r) => money(r.current) },
      { key: 'assets', label: 'جمع دارایی مشاهده‌شده (میلیارد تومان)', numeric: true, value: (r) => r.assets, render: (r) => money(r.assets) },
      { key: 'history', label: 'صندوق در تاریخچه رصد', numeric: true, value: (r) => r.history, render: (r) => money(r.history) },
      { key: 'contact', label: 'تماس و اسناد', value: (r) => Number(r.hasContact) * 2 + Number(r.hasIssuer), render: (r) => <div className="flex flex-wrap gap-1">
        {r.hasContact && <span className="b2b-tag"><Phone size={13} /> تماس</span>}
        {r.hasIssuer && <span className="b2b-tag">کدال</span>}
        {!r.hasContact && !r.hasIssuer && '—'}
      </div> },
    ]} rows={visible} keyOf={(r) => r.id} />
    <p className="text-xs text-slate-400">جمع ارزش موقعیت‌های قابل ارزش‌گذاری در آخرین فهرست دارندگان هر صندوق. تاریخ گزارش‌ها ممکن است متفاوت باشد.</p>
  </section>
}

export function CrossPurchaseView({ market, workspace, onProfile }) {
  const [history, setHistory] = useState(null)
  const [error, setError] = useState('')
  const [days, setDays] = useState(14)
  const [minimum, setMinimum] = useState(1)
  const [tab, setTab] = useState('pairs')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const monthKey = market.catalog.marketMonths.slice(-7).join(',')
  useEffect(() => {
    const controller = new AbortController()
    Promise.all(monthKey.split(',').filter(Boolean).map(async (month) => {
      const response = await fetch(`/fund-holders-data/market-${month}.json`, { signal: controller.signal })
      if (!response.ok) throw new Error('history')
      return response.json()
    })).then((files) => {
      if (!controller.signal.aborted) setHistory(files.flat())
    }).catch(() => { if (!controller.signal.aborted) setError('تاریخچه کامل بارگیری نشد. جدول خریدها فعلاً ۳۰ روز اخیر را نشان می‌دهد.') })
    return () => controller.abort()
  }, [monthKey])
  const report = useMemo(() => crossPurchaseObservations({ ...market, rows: history || market.rows }, workspace), [history, market, workspace])
  const groups = useMemo(() => {
    const options = new Map()
    for (const { manager } of market.catalog.funds) {
      if (!manager) continue
      const id = report.group(manager)
      if (!options.has(id)) options.set(id, new Set())
      options.get(id).add(manager)
    }
    return [...options.entries()].map(([id, names]) => [id, [...names].sort((x, y) => x.localeCompare(y, 'fa')).join(' / ')])
      .sort((x, y) => x[1].localeCompare(y[1], 'fa'))
  }, [report, market])
  const includes = ({ from, to }) => (!a || [from, to].includes(a)) && (!b || [from, to].includes(b))
  const observed = report.observed.filter(includes)
  const pairs = useMemo(() => matchCrossPurchases(report.observed, days, minimum), [report, days, minimum]).filter((row) => includes(row.first))
  const mutual = report.mutualHoldings.filter((row) => includes(row.first[0]))
  const disclosures = report.disclosures.filter(includes)
  const owner = (leg) => <button type="button" className={link} onClick={() => onProfile(leg.holder)}>{leg.buyer.actor}</button>
  const board = (leg) => <a className={link} href={`https://www.tsetmc.com/instInfo/${leg.fund.code}`} target="_blank" rel="noreferrer" aria-label={`تابلوی ${leg.fund.symbol}`}>{leg.fund.symbol} ↗</a>
  const snapshot = (leg) => <a className="text-cyan-200 hover:underline" href={`https://cdn.tsetmc.com/api/Shareholder/${leg.fund.code}/${leg.date}`} target="_blank" rel="noreferrer" title="فهرست دارندگان عمده در تاریخ مشاهده">{day(leg.date)} ↗</a>
  const amount = (leg) => leg.amount == null ? 'مبلغ نامشخص' : `${money(leg.amount)} میلیارد تومان`
  const legText = (leg) => <div className="min-w-44">
    <div>{owner(leg)} <span aria-hidden="true">←</span> {board(leg)}</div>
    <p className="text-xs text-slate-300">مدیر مقصد · {leg.fund.manager}</p>
    <p className="text-xs">{snapshot(leg)} · {amount(leg)}</p>
  </div>
  const manyLegs = (legs) => <div className="space-y-2">
    {legText(legs[0])}
    {legs.length > 1 && <details><summary className="cursor-pointer text-xs text-cyan-200">{money(legs.length - 1)} دارایی دیگر</summary>
      <div className="mt-2 space-y-2">{legs.slice(1).map((leg) => <div key={`${leg.holder}:${leg.fund.code}`}>{legText(leg)}</div>)}</div>
    </details>}
  </div>
  const selectExample = () => {
    const groupOf = (symbol) => report.group(market.catalog.funds.find((fund) => fund.symbol === symbol)?.manager)
    setA(groupOf('آفاق') || '')
    setB(groupOf('زرگر') || '')
    setTab('observed')
  }
  const legColumns = [
    { key: 'date', label: 'تاریخ و منبع مشاهده', numeric: true, value: (r) => r.date, render: snapshot },
    { key: 'owner', label: 'خریدار یا دارنده', value: (r) => r.buyer.actor, render: owner },
    { key: 'buyer', label: 'نهاد خریدار یا مدیر صندوق خریدار', value: (r) => r.buyer.name },
    { key: 'fund', label: 'صندوق مقصد', value: (r) => r.fund.symbol, render: board },
    { key: 'manager', label: 'مدیر مقصد', value: (r) => r.fund.manager },
    { key: 'event', label: 'رویداد', value: (r) => r.event === 'enter' ? 'ورود به فهرست' : 'افزایش تعداد واحد' },
    { key: 'amount', label: 'برآورد افزایش (میلیارد تومان)', numeric: true, value: (r) => r.amount, render: (r) => money(r.amount) },
  ]
  return <section className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      {[['نهاد اول', a, setA], ['نهاد دوم', b, setB]].map(([label, value, setter]) => <label key={label} className="grid gap-1 text-sm">
        {label}<select className={`${field} max-w-[18rem]`} value={value} onChange={(e) => setter(e.target.value)}>
          <option value="">همه نهادها</option>{groups.map(([id, name]) => <option key={id} value={id} disabled={id === (label === 'نهاد اول' ? b : a)}>{name}</option>)}
        </select>
      </label>)}
      <button type="button" className={action} onClick={selectExample}>آرمان آتی و کارآمد</button>
      {(a || b) && <button type="button" className={action} onClick={() => { setA(''); setB('') }}>پاک کردن فیلتر نهاد</button>}
    </div>
    <nav className="flex flex-wrap gap-2 border-b border-slate-700 pb-2" aria-label="نوع شاهد خرید متقابل">
      {[['pairs', 'خریدهای نزدیک به هم', pairs.length], ['holdings', 'دارایی متقابل', mutual.length], ['observed', 'مشاهدات تابلو', observed.length], ['codal', 'افشای پرتفوی کدال', disclosures.length]].map(([id, label, count]) =>
        <button key={id} type="button" className={`${action} ${tab === id ? 'bg-cyan-400/15' : ''}`} aria-pressed={tab === id} onClick={() => setTab(id)}>{label} · {money(count)}</button>)}
    </nav>
    <p className="text-xs leading-6 text-slate-400" role="status">
      {error || (history ? 'تاریخچه هفت ماه تقویمی آخر' : 'در حال بارگیری تاریخچه کامل · فعلاً ۳۰ روز اخیر')} تا {day(market.newest)} · {money(report.sponsors)} دارنده با نهاد قابل‌تطبیق · {money(report.managers)} مدیر صندوق.
      {' '}تاریخ‌های تابلو، زمان مشاهده در فهرست دارندگان عمده TSETMC هستند. برای احراز توافق تجاری به مدرک مستقل نیاز است.
    </p>
    {tab === 'pairs' && <>
      <div className="flex flex-wrap gap-3">
        <label className="text-sm">حداکثر فاصله <select className={field} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[3, 7, 14, 30].map((n) => <option key={n} value={n}>{money(n)} روز</option>)}
        </select></label>
        <label className="text-sm">حداقل مبلغ هر سمت <select className={field} value={minimum} onChange={(e) => setMinimum(Number(e.target.value))}>
          {[0, 1, 10, 50].map((n) => <option key={n} value={n}>{money(n)} میلیارد تومان</option>)}
        </select></label>
      </div>
      <p className="text-sm text-slate-300">افزایش تعداد واحد با مبلغ قابل برآورد در هر دو جهت، به‌ترتیب کمترین فاصله گزارش.</p>
      <Grid columns={[
        { key: 'one', label: 'سمت اول', value: (r) => r.first.buyer.actor, render: (r) => legText(r.first) },
        { key: 'two', label: 'سمت دوم', value: (r) => r.second.buyer.actor, render: (r) => legText(r.second) },
        { key: 'gap', label: 'فاصله (روز)', numeric: true, value: (r) => r.gap, render: (r) => money(r.gap) },
      ]} rows={pairs} keyOf={(r) => `${r.first.holder}:${r.first.fund.code}:${r.first.date}:${r.second.holder}:${r.second.fund.code}:${r.second.date}`} />
    </>}
    {tab === 'holdings' && <>
      <p className="text-sm text-slate-300">هر سمت در آخرین گزارش صندوق طرف مقابل دارایی دارد. مبلغ هر ردیف، ارزش دارایی در تاریخ گزارش است.</p>
      <Grid columns={[
        { key: 'one', label: 'دارایی سمت اول', value: (r) => r.first[0].buyer.actor, render: (r) => manyLegs(r.first) },
        { key: 'two', label: 'دارایی سمت دوم', value: (r) => r.second[0].buyer.actor, render: (r) => manyLegs(r.second) },
      ]} rows={mutual} keyOf={(r) => `${r.first[0].from}:${r.first[0].to}`} />
    </>}
    {tab === 'observed' && <>
      <p className="text-sm text-slate-300">افزایش دارایی یا ورود به فهرست در هر جهت، حتی وقتی برای سمت مقابل شاهدی پیدا نشده است.</p>
      {a && b && <p className="text-sm text-cyan-200">{money(observed.filter((leg) => leg.from === a).length)} مشاهده تابلو از نهاد اول به دوم · {money(observed.filter((leg) => leg.from === b).length)} مشاهده تابلو از نهاد دوم به اول
        {disclosures.length > 0 && <button type="button" className={`${link} ms-3`} onClick={() => setTab('codal')}>مشاهده سمت دیگر در کدال</button>}
      </p>}
      <Grid columns={legColumns} rows={observed} keyOf={(r) => `${r.holder}:${r.fund.code}:${r.date}:${r.event}`} />
    </>}
    {tab === 'codal' && <>
      <p className="text-sm text-slate-300">نمونه بررسی‌شده از گزارش ماهانه آفاق. مبلغ خرید، بهای تمام‌شده طی دوره است. ارزش پایان ماه، خالص ارزش فروش گزارش‌شده است.</p>
      <Grid columns={[
        { key: 'end', label: 'پایان دوره', value: (r) => r.end },
        { key: 'buyer', label: 'صندوق خریدار', value: (r) => r.buyer.symbol, render: (r) => <button type="button" className={link} onClick={() => onProfile(r.buyerHolder)}>{r.buyer.symbol}</button> },
        { key: 'fund', label: 'صندوق مقصد', value: (r) => r.fund.symbol, render: board },
        { key: 'manager', label: 'مدیر مقصد', value: (r) => r.fund.manager },
        { key: 'purchase', label: 'خرید طی دوره (میلیارد تومان)', numeric: true, value: (r) => r.purchaseRial / 1e10, render: (r) => money(r.purchaseRial / 1e10) },
        { key: 'value', label: 'ارزش پایان ماه (میلیارد تومان)', numeric: true, value: (r) => r.closingRial / 1e10, render: (r) => money(r.closingRial / 1e10) },
        { key: 'source', label: 'منبع', render: (r) => <a className={link} href={r.url} target="_blank" rel="noreferrer" title={r.publishedName}>کدال · ردیف {money(r.row)} ↗</a> },
      ]} rows={disclosures} keyOf={(r) => `${r.buyerCode}:${r.fundCode}:${r.end}`} />
    </>}
  </section>
}
