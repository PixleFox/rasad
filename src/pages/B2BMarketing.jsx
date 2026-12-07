import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FUND_TYPES, todayISO } from '../lib/fipiran'
import B2BWorkspace, { WorkspaceSidebar, titles } from '../components/B2BWorkspace'
import { PersianDateInput } from '../components/RangePicker'
import { isoDate } from '../lib/fundHolders'
import { CapacityReport, CrossPurchaseView, DailyReport, HolderDetail, HolderDirectory, WeeklyReport } from '../components/B2BIntelligence'
import { exportRowsToCsv } from '../lib/tableExport'
import { ArrowUpLeft, CalendarDays, Link2, Plus } from 'lucide-react'
import B2BAffiliationEditor, { useRelationChoices } from '../components/B2BAffiliationEditor'
import B2BContactSheet from '../components/B2BContactSheet'
import './b2b-workspace.css'

const api = '/api/b2b/'
const emptyWorkspace = { entities: [], connections: [], tasks: [] }
const stages = { new: 'جدید', contacted: 'تماس گرفته شد', proposal: 'پیشنهاد ارسال شد', negotiation: 'در مذاکره', won: 'تخصیص انجام شد', lost: 'منتفی', archived: 'بایگانی' }
const events = { up: 'خرید', down: 'فروش', enter: 'ورود', exit: 'خروج', percent: 'تغییر درصد' }
const errorLabels = { name_taken: 'این نام کاربری قبلاً ثبت شده است.', bad_credentials: 'نام کاربری یا گذرواژه درست نیست.', rate_limit: 'تعداد تلاش‌ها زیاد است. کمی بعد دوباره امتحان کنید.', login_required: 'برای ادامه دوباره وارد شوید.', invalid_request: 'اطلاعات واردشده را بررسی کنید.', duplicate_record: 'این پرونده یا رابطه قبلاً ثبت شده است.' }
const field = 'w-full rounded-xl border border-white/15 bg-[#101c30] px-3 py-2.5 text-sm text-white'
const panel = 'rounded-2xl border border-slate-700/65 bg-[#111e30] p-4 shadow-sm sm:p-6'
const eventTone = { up: 'bg-emerald-400/15 text-emerald-200', down: 'bg-rose-400/15 text-rose-200', enter: 'bg-cyan-400/15 text-cyan-200', exit: 'bg-amber-400/15 text-amber-200', percent: 'bg-violet-400/15 text-violet-200' }
const badge = 'inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold'
const button = 'rounded-xl border border-cyan-400/25 px-4 py-2 text-sm font-bold text-cyan-200 hover:bg-cyan-400/10 disabled:opacity-50'
const primary = 'rounded-xl bg-emerald-300 px-4 py-2.5 text-sm font-black text-emerald-950 transition hover:bg-emerald-200 disabled:opacity-50'
const number = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 })
const calendar = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'UTC' })
const money = (value) => value == null ? '—' : number.format(value)
const dateLabel = (date) => date ? calendar.format(new Date(typeof date === 'number' ? isoDate(date) : date)) : '—'

async function request(url, data, signal) {
  const response = await fetch(url, data === undefined ? { signal } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(errorLabels[result.error] || 'دریافت یا ذخیره اطلاعات انجام نشد.')
  return result
}

function Field({ label, children }) {
  return <label className="grid gap-1.5 text-sm text-slate-200">{label}{children}</label>
}

function FundFlow({ fund, market }) {
  const [data, setData] = useState(null)
  const id = `${fund.code}:${market.since}:${market.newest}`
  useEffect(() => {
    const controller = new AbortController()
    const start = isoDate(market.since), end = isoDate(market.newest)
    const params = new URLSearchParams({ id: `ins:${fund.code}`, start, end })
    Promise.allSettled([
      request(`/api/funds/marketing-flow-history?${params}`, undefined, controller.signal),
      request(`/api/tsetmc/ClientType/GetClientTypeHistory/${fund.code}`, undefined, controller.signal),
    ]).then(([flow, board]) => {
      if (controller.signal.aborted) return
      const flows = (flow.value?.points || []).filter((point) => point.date === point.sourceDate && Number.isFinite(point.flowBT))
      const days = (board.value?.clientType || []).filter((row) => row.recDate >= market.since && row.recDate <= market.newest && Number.isFinite(row.buy_N_Value) && Number.isFinite(row.sell_N_Value))
      setData({ id, fund: flows.length ? flows.reduce((total, point) => total + point.flowBT, 0) : null,
        legal: days.length ? days.reduce((total, row) => total + (row.buy_N_Value - row.sell_N_Value) / 1e10, 0) : null,
        fundDays: flows.length, legalDays: days.length })
    })
    return () => controller.abort()
  }, [id, fund.code, market.since, market.newest])
  if (data?.id !== id) return <p className="mb-3 text-sm text-slate-300" role="status">در حال دریافت جریان پول صندوق…</p>
  return <div className="b2b-table mb-4"><table className="w-full text-sm"><thead><tr><th>جریان پول</th><th>مبلغ (میلیارد تومان)</th><th>روز دارای داده</th></tr></thead><tbody>
    {[['خالص صدور و ابطال صندوق', data.fund, data.fundDays], ['خالص خرید حقوقی‌ها در تابلو', data.legal, data.legalDays]].map(([label, value, days]) =>
      <tr key={label}><td>{label}</td><td>{money(value)}</td><td>{number.format(days)}</td></tr>)}
  </tbody></table></div>
}

function Login({ onLogin, initialMode }) {
  const [register, setRegister] = useState(initialMode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    setBusy(true)
    try {
      const result = await request(api + (register ? 'register' : 'login'), values)
      onLogin(result.user)
    } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  return <section className={`${panel} mx-auto max-w-lg`}>
    <h2 className="mb-2 text-xl font-bold">{register ? 'ساخت حساب بازاریاب' : 'ورود بازاریاب'}</h2>
    <p className="mb-5 text-sm leading-7 text-slate-300">روابط، یادداشت‌ها و پیگیری‌های هر حساب در فضای خصوصی همان حساب ذخیره می‌شوند.</p>
    <form className="grid gap-4" onSubmit={submit}>
      <Field label="نام کاربری لاتین"><input className={field} name="username" autoComplete="username" dir="ltr" pattern="[a-zA-Z0-9_.\x2D]{4,64}" required /></Field>
      <Field label="گذرواژه · حداقل ۱۲ نویسه"><input className={field} type="password" name="password" dir="ltr" autoComplete={register ? 'new-password' : 'current-password'} minLength={12} maxLength={128} required /></Field>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      <button className={primary} disabled={busy}>{busy ? 'در حال بررسی…' : register ? 'ساخت حساب و ورود' : 'ورود'}</button>
    </form>
    <button type="button" className={`${button} mt-4`} onClick={() => { setRegister(!register); setError('') }}>{register ? 'حساب دارم' : 'ساخت حساب جدید'}</button>
  </section>
}

export default function B2BMarketing() {
  const [user, setUser] = useState(undefined)
  const [authError, setAuthError] = useState('')
  const [market, setMarket] = useState(null)
  const [marketError, setMarketError] = useState('')
  const [relations, setRelations] = useState([])
  const [crmError, setCrmError] = useState('')
  const [selected, setSelected] = useState('')
  const [params, setParams] = useSearchParams()
  const tab = Object.hasOwn(titles, params.get('view')) ? params.get('view') : 'market'
  const actorKey = params.get('holder')
  const openProfile = (key) => {
    setSavedMessage('')
    const next = new URLSearchParams(tab === 'capacity' ? params : { view: tab })
    if (key) next.set('holder', key)
    else next.delete('holder')
    setParams(next)
  }
  const navigate = (page) => { setSavedMessage(''); setParams({ view: page }) }
  const [workspace, setWorkspace] = useState(emptyWorkspace)
  const [contactData, setContactData] = useState(null)
  const [affiliation, setAffiliation] = useState(null)
  const [savedMessage, setSavedMessage] = useState('')
  const [stage, setStage] = useState('')
  const [event, setEvent] = useState('')
  const [editor, setEditor] = useState(null)
  const [notice, setNotice] = useState('')
  const [holderSearch, setHolderSearch] = useState('')
  const [addingContact, setAddingContact] = useState('')
  const contactRequest = useRef(false)
  const relationQueue = useRef(Promise.resolve())
  const workspaceQueue = useRef(Promise.resolve())
  const choices = useRelationChoices(market?.catalog, workspace.entities)

  useEffect(() => {
    const controller = new AbortController()
    request(api + 'session', undefined, controller.signal).then((result) => setUser(result.user))
      .catch(() => { if (!controller.signal.aborted) setAuthError('سرویس ورود در دسترس نیست. صفحه را دوباره بارگذاری کنید.') })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    Promise.all([request(api + 'relations', undefined, controller.signal), request(api + 'workspace', undefined, controller.signal)])
      .then(([result, graph]) => { setRelations(result.relations); setWorkspace(graph); setCrmError('') })
      .catch((failure) => { if (!controller.signal.aborted) setCrmError(failure.message) })
    return () => controller.abort()
  }, [user])
  useEffect(() => {
    if (!user || market) return
    const controller = new AbortController()
    async function load() {
      const read = (key) => request(`/fund-holders-data/${key}.json`, undefined, controller.signal)
      const catalog = await read('index')
      const newest = Math.max(...catalog.funds.map((fund) => fund.latest))
      const cutoff = new Date(isoDate(newest))
      cutoff.setUTCDate(cutoff.getUTCDate() - 29)
      const since = Number(cutoff.toISOString().slice(0, 10).replaceAll('-', ''))
      const months = catalog.marketMonths.filter((month) => month >= String(since).slice(0, 6) && month <= String(newest).slice(0, 6))
      const today = encodeURIComponent(todayISO())
      const [holdings, metadata, marketReturns, makerDirectory, ...reports] = await Promise.all([
        read('market-holdings'),
        request(`/api/funds/list?date=${today}&capacity=1`, undefined, controller.signal).catch(() => null),
        request(`/api/funds/fixed-income/market-returns?date=${today}`, undefined, controller.signal).catch(() => null),
        read('market-makers').catch(() => []),
        ...months.map((month) => read(`market-${month}`)),
      ])
      const details = new Map((metadata?.items || []).map((item) => [String(item.insCode), item]))
      catalog.funds = catalog.funds.map((fund) => {
        const detail = details.get(fund.code)
        return { ...detail, ...fund, marketRealizedReturns: marketReturns?.rates?.[detail?.id] }
      })
      catalog.marketMakers = (metadata?.items || []).filter((item) => Number(item.type) === 11 && item.name)
      catalog.marketMakerDirectory = Array.isArray(makerDirectory) ? makerDirectory : []
      if (controller.signal.aborted) return
      setSelected(catalog.funds.find((fund) => fund.symbol === 'آفاق')?.code || catalog.funds[0]?.code || '')
      setMarket({ catalog, holdings, capacityFunds: metadata?.items, rows: reports.flat().filter((row) => row[0] >= since), since, newest })
    }
    load().catch(() => { if (!controller.signal.aborted) setMarketError('داده بازار در دسترس نیست. پرونده‌های ذخیره‌شده همچنان در دسترس‌اند.') })
    return () => controller.abort()
  }, [user, market])
  useEffect(() => {
    if (!user || !market || (!actorKey && tab !== 'actors') || contactData) return
    const controller = new AbortController()
    Promise.allSettled(['contacts', 'issuers'].map((file) => request(`/b2b-data/${file}.json`, undefined, controller.signal)))
      .then(([contacts, issuers]) => {
        if (controller.signal.aborted) return
        setContactData({ ...(contacts.value || { profiles: [], unavailable: true }), issuers: issuers.value?.profiles || {} })
      })
    return () => controller.abort()
  }, [actorKey, user, market, contactData, tab])

  const target = market?.catalog.funds.find((item) => item.code === selected)
  const targetRows = useMemo(() => target ? market.rows.filter((row) => row[1] === target.code).sort((a, b) => b[0] - a[0] || Math.abs(b[6] || 0) - Math.abs(a[6] || 0)) : [], [market, target])
  const visibleRows = targetRows.filter((row) => !event || row[3] === event)
  const summary = targetRows.reduce((counts, row) => {
    counts[row[3]] = (counts[row[3]] || 0) + 1
    if (row[3] === 'up' && row[6] != null) counts.buy += row[6]
    if (row[3] === 'down' && row[6] != null) counts.sell -= row[6]
    return counts
  }, { buy: 0, sell: 0 })
  const nameKey = (name) => name.trim().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
  const searchResults = holderSearch.trim() && market ? Object.entries(market.catalog.holders)
    .filter(([, item]) => item.kind === 'legal' && nameKey(item.name).includes(nameKey(holderSearch))).slice(0, 8) : []
  const filteredRelations = relations.filter((item) => (!selected || item.fund === selected) && (!stage || item.stage === stage))

  const openRelation = (holder, name, contact) => {
    if (!target) return
    const existing = relations.find((item) => item.fund === target.code && item.holder === holder)
    const record = existing || { fund: target.code, holder, holder_name: name, fund_name: target.symbol }
    setEditor(contact ? { ...record, contact } : record)
    navigate('crm')
    setNotice('')
    setHolderSearch('')
  }
  const addContact = async (holder, name) => {
    if (!target || contactRequest.current) return
    contactRequest.current = true
    setAddingContact(holder)
    setCrmError('')
    try {
      await commitRelations('contact-list', { fund: target.code, fund_name: target.symbol, holder, holder_name: name })
      setNotice(`${name} به لیست تماس اضافه شد.`)
      saveWorkspace('workspace').catch((failure) => setCrmError(failure.message))
    } catch (failure) { setCrmError(failure.message) }
    finally { contactRequest.current = false; setAddingContact('') }
  }
  const saveWorkspace = (route, data) => {
    const next = workspaceQueue.current.catch(() => {}).then(async () => setWorkspace(await request(api + route, data)))
    workspaceQueue.current = next
    return next
  }
  const commitRelations = (route, data) => {
    const next = relationQueue.current.catch(() => {}).then(async () => {
      const result = await request(api + route, data)
      setRelations(result.relations)
      return result
    })
    relationQueue.current = next
    return next
  }
  const openAffiliation = (record = {}) => {
    setSavedMessage('')
    setAffiliation(record)
  }
  const affiliateHolder = (key, fund, popup = false) => {
    const actor = market?.catalog.holders[key]
    if (!actor) return openAffiliation()
    openAffiliation({
      popup,
      source: { kind: 'company', name: actor.name, ref: key },
      target: fund && { kind: 'fund', name: fund.symbol, ref: fund.code },
    })
  }
  const linkContact = (actor, person) => openAffiliation({
    label: 'اشتغال', source: { kind: 'person', name: person.name, contact: [person.phone, person.email].filter(Boolean).join(' · ') },
    target: { kind: 'company', name: actor.name, ref: actorKey }, role: person.role, notes: person.url,
  })
  const update = async (route, data) => {
    const result = await commitRelations(route, data)
    setEditor((current) => current ? result.relations.find((item) => item.fund === current.fund && item.holder === current.holder) || current : null)
    setNotice(route === 'activities' ? 'پیگیری ثبت شد.' : 'ردیف تماس ذخیره شد.')
    if (route === 'relations') {
      saveWorkspace('workspace').catch((failure) => setCrmError(failure.message))
    }
  }
  const removeContact = async (relation) => {
    await commitRelations('contact-list/remove', { relation })
    setEditor((current) => current?.id === relation ? null : current)
    setNotice('از لیست تماس حذف شد.')
  }
  const logout = async () => {
    try {
      await request(api + 'logout', {})
      setUser(null); setRelations([]); setWorkspace(emptyWorkspace); setEditor(null); setAffiliation(null); setNotice(''); navigate('market')
    } catch (failure) { setCrmError(failure.message) }
  }

  const marketPage = tab === 'suggestions' || tab === 'market'
  const workspacePage = !actorKey && !marketPage && tab !== 'crm' && !['actors', 'cross', 'daily', 'capacity'].includes(tab)

  return <main dir="rtl" className="b2b-shell min-h-screen font-dana text-white">
    {!user && <div className="mx-auto max-w-lg space-y-4">
      <header className={`${panel} border-cyan-400/20`}>
        <Link to="/marketing/" className="text-sm text-cyan-300">مارکتینگ رصد</Link>
        <h1 className="mt-2 text-2xl font-black">داشبورد بازاریابی نهادی</h1>
        <p className="mt-2 text-sm text-slate-300">فضای کاری بازار، ارتباطات و پیگیری‌های صندوق‌ها</p>
      </header>
      {authError && <p role="alert" className="text-rose-300">{authError}</p>}
      {user === undefined && !authError && <p role="status">در حال بررسی حساب…</p>}
      {user === null && <Login onLogin={setUser} initialMode={false} />}
    </div>}
    {user && <div className="b2b-app">
      <WorkspaceSidebar active={tab} onNavigate={navigate} user={user} onLogout={logout} />
      <div className="b2b-main">
      <header className="b2b-page-heading">
        <div><Link to="/marketing/" className="b2b-breadcrumb">رصد <ArrowUpLeft size={12} /> بازاریابی نهادی</Link><h1>{actorKey ? 'پرونده حقوقی' : titles[tab]}</h1></div>
        <div className="flex flex-wrap items-center gap-2">
          {!actorKey && marketPage && market && <span className="b2b-date-chip"><CalendarDays size={15} /> آخرین داده {dateLabel(market.newest)}</span>}
          <button type="button" className="b2b-primary" onClick={() => actorKey && market ? affiliateHolder(actorKey) : openAffiliation()}><Plus size={17} /> ثبت وابستگی</button>
        </div>
      </header>
      {savedMessage && <p className={`b2b-success${tab === 'daily' && !actorKey ? ' b2b-daily-success' : ''}`} role="status"><Link2 size={16} />{savedMessage}</p>}
      {affiliation && <B2BAffiliationEditor key={affiliation.id || `${affiliation.source?.name || ''}:${affiliation.target?.name || ''}:${affiliation.label || ''}`} record={affiliation} choices={choices} onClose={() => setAffiliation(null)}
        popup={affiliation.popup}
        onSave={async (data) => { await saveWorkspace('connections', data); setSavedMessage(data.remove ? 'رابطه حذف شد.' : 'رابطه در فضای کاری ذخیره شد.') }} />}
      {workspacePage && <B2BWorkspace key={tab} active={tab} workspace={workspace} onSave={saveWorkspace} onNavigate={navigate} relations={relations}
        onAffiliation={openAffiliation} onFollowUp={(item) => { setEditor(item); setSelected(item.fund); navigate('crm'); setNotice('') }} />}
      {!actorKey && !workspacePage && !['actors', 'cross', 'daily', 'capacity'].includes(tab) && <section className="b2b-toolbar">
            <label className="flex flex-wrap items-center gap-2 text-sm">صندوق هدف بازاریابی<select className="b2b-input w-64" value={selected} onChange={(e) => { setSelected(e.target.value); setEditor(null); setNotice(''); setEvent('') }}>
              <option value="">{marketPage ? 'صندوق هدف را انتخاب کنید' : 'همه پرونده‌های من'}</option>
              {market?.catalog.funds.map((fund) => <option key={fund.code} value={fund.code}>{fund.symbol} · {FUND_TYPES[fund.category] || 'سایر'}</option>)}
              {!market && [...new Map(relations.map((item) => [item.fund, item.fund_name])).entries()].map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select></label>
          {marketPage && <Link className="b2b-button" to="/marketing/holders/">نمای کامل بازار <ArrowUpLeft size={14} /></Link>}
        {marketError && <p role="alert" className="mt-3 text-sm text-rose-300">{marketError}</p>}
        {!market && !marketError && <p role="status" className="mt-3 text-sm">در حال دریافت داده بازار…</p>}
      </section>}
      {crmError && <p role="alert" className="text-rose-300">{crmError}</p>}
      {!actorKey && marketPage && !target && <p className={panel}>برای مشاهده داده صندوق یا پیشنهاد تماس، صندوق هدف را انتخاب کنید.</p>}
      {!actorKey && tab === 'daily' && (market ? <DailyReport market={market} workspace={workspace} onProfile={openProfile} onAffiliation={(key, fund) => affiliateHolder(key, fund, true)} /> :
        <p className={panel} role="status">{marketError || 'در حال دریافت گزارش روزانه…'}</p>)}
      {!actorKey && tab === 'cross' && (market ? <CrossPurchaseView market={market} workspace={workspace} onProfile={openProfile} /> :
        <p className={panel}>{marketError || 'در حال دریافت فهرست صندوق‌ها…'}</p>)}
      {tab === 'capacity' && (market ? <div hidden={Boolean(actorKey)}>
        <CapacityReport market={market} workspace={workspace} selectedCode={params.get('fund')} onProfile={openProfile}
          onFund={(code) => setParams({ view: 'capacity', ...(code ? { fund: code } : {}) })} />
      </div> : !actorKey && <p className={panel} role="status">{marketError || 'در حال دریافت ظرفیت صندوق‌ها…'}</p>)}
      {!actorKey && tab === 'actors' && (market ? <HolderDirectory market={market} contactData={contactData} onProfile={openProfile} /> :
        <p className={panel}>{marketError || 'در حال دریافت فهرست حقوقی‌ها…'}</p>)}
      {actorKey && market && <HolderDetail key={actorKey} market={market} actorKey={actorKey} workspace={workspace} contactData={contactData}
        target={target} onTargetChange={setSelected}
        onBack={() => openProfile(null)} onFollow={target ? openRelation : null} onRelationships={() => affiliateHolder(actorKey)} onContact={linkContact} />}
      {actorKey && !market && <p className={panel}>{marketError || 'در حال دریافت پروفایل…'}</p>}
      {!actorKey && marketPage && target && <WeeklyReport key={tab} market={market} target={target} workspace={workspace} onProfile={openProfile}
        contacts={relations} addingContact={addingContact} onAddContact={addContact}
        onFollow={openRelation} onAffiliation={affiliateHolder} leadsOnly={tab === 'suggestions'} />}
      {!actorKey && tab === 'market' && target && <details className="space-y-3 border-t border-slate-700 pt-3">
        <summary className="mb-4 cursor-pointer font-bold text-cyan-200">جزئیات صندوق هدف · {target.symbol}</summary>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl font-bold">خرید، فروش، ورود و خروج در {target.symbol}</h2>
          <select aria-label="نوع رویداد" className={`${field} max-w-40`} value={event} onChange={(e) => setEvent(e.target.value)}><option value="">همه رویدادها</option>{Object.entries(events).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
          <button className={button} disabled={!visibleRows.length} onClick={() => exportRowsToCsv({ fileName: `rasad-${target.symbol}`, rows: visibleRows, columns: [
            { label: 'تاریخ', exportValue: (row) => isoDate(row[0]) },
            { label: 'دارنده', exportValue: (row) => market.catalog.holders[row[2]]?.name },
            { label: 'رویداد', exportValue: (row) => events[row[3]] },
            { label: 'مبلغ برآوردی (میلیارد تومان)', exportValue: (row) => row[6] },
          ] })}>خروجی CSV بازار</button>
        </div>
        <div className="b2b-report-strip mb-3">
          <span>خرید برآوردی {summary.up ? money(summary.buy) : '—'} میلیارد تومان</span>
          <span>فروش برآوردی {summary.down ? money(summary.sell) : '—'} میلیارد تومان</span>
          <span>ورود به فهرست {number.format(summary.enter || 0)}</span>
          <span>خروج از فهرست {number.format(summary.exit || 0)}</span>
        </div>
        <FundFlow fund={target} market={market} />
        <p className="mb-3 text-sm text-slate-300">ارزش به میلیارد تومان است. ورود و خروج به فهرست دارندگان عمده مربوط است و مبلغ معامله را مشخص نمی‌کند.</p>
        {!visibleRows.length ? <p className="text-sm">در این بازه رکوردی برای فیلتر انتخابی وجود ندارد.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[580px] text-right text-sm">
          <thead className="bg-white/5"><tr>{['تاریخ', 'دارنده', 'رویداد', 'مبلغ', 'پرونده'].map((label) => <th scope="col" className="p-2" key={label}>{label}</th>)}</tr></thead>
          <tbody>{visibleRows.map((row) => {
            const name = market.catalog.holders[row[2]]?.name || row[2]
            return <tr className="border-b border-white/10" key={`${row[0]}:${row[2]}`}><td className="p-2">{dateLabel(row[0])}</td><td>{name}</td><td><span className={`${badge} ${eventTone[row[3]]}`}>{events[row[3]]}</span></td><td className={row[6] > 0 ? 'text-emerald-200' : row[6] < 0 ? 'text-rose-200' : 'text-slate-300'}>{money(row[6])}</td><td><button className={button} onClick={() => openRelation(row[2], name)}>پرونده</button></td></tr>
          })}</tbody>
        </table></div>}
      </details>}
      {!actorKey && tab === 'crm' && <section className="space-y-3">
        <div className="b2b-toolbar">
          <select aria-label="فیلتر مرحله" className="b2b-input" value={stage} onChange={(e) => setStage(e.target.value)}><option value="">همه مرحله‌ها</option>{Object.entries(stages).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
          <span className="text-sm text-slate-400">{number.format(filteredRelations.length)} مخاطب · داخل خانه‌های جدول ویرایش کن و دکمه ذخیره ردیف را بزن.</span>
        </div>
        {target && <div>
          <input aria-label="افزودن حقوقی به لیست تماس" className="b2b-input w-full max-w-md" value={holderSearch} onChange={(e) => setHolderSearch(e.target.value)} placeholder="+ نام حقوقی را برای افزودن جست‌وجو کن" />
          {!!searchResults.length && <div className="b2b-table mt-2"><table className="w-full text-sm"><tbody>{searchResults.map(([key, item]) =>
            <tr key={key}><td>{item.name}</td><td><button type="button" className="b2b-button" disabled={Boolean(addingContact) || relations.some((r) => r.fund === target.code && r.holder === key)} onClick={() => addContact(key, item.name)}><Plus size={15} />{relations.some((r) => r.fund === target.code && r.holder === key) ? 'در لیست تماس' : 'افزودن'}</button></td></tr>)}</tbody></table></div>}
        </div>}
        {notice && <p role="status" className="text-sm text-emerald-200">{notice}</p>}
        {(filteredRelations.length > 0 || editor) ? <B2BContactSheet records={filteredRelations} editor={editor} onSave={(data) => update('relations', data)} onActivity={(data) => update('activities', data)} onRemove={removeContact} onClose={() => setEditor(null)} onProfile={openProfile} /> :
          <p className="b2b-empty">از کنار پیشنهاد تماس، دکمه + را بزن تا حقوقی به این لیست اضافه شود.</p>}
      </section>}
      </div>
    </div>}
  </main>
}
