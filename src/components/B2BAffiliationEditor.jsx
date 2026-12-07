import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Plus, Search, X } from 'lucide-react'
import { identityName } from '../lib/b2bIntelligence'

const types = {
  'وابستگی گروهی': ['company', 'company', 'هر دو سازمان در یک گروه‌اند.'],
  'کنترل مالکیتی': ['company', 'company', 'سازمان مبدأ، سازمان مقصد را کنترل می‌کند.'],
  'شرکت تابعه': ['company', 'company', 'سازمان مقصد، شرکت تابعه سازمان مبدأ است.'],
  'سهامداری': ['company', 'company', 'سازمان مبدأ، سهامدار سازمان مقصد است.'],
  'صندوق وابسته': ['company', 'fund', 'صندوق مقصد به سازمان مبدأ وابسته است.'],
  'مدیریت صندوق': ['company', 'fund', 'سازمان مبدأ، مدیر صندوق مقصد است.'],
  'اشتغال': ['person', 'company', 'شخص مبدأ در سازمان مقصد کار می‌کند.'],
  'تصمیم‌گیر سرمایه‌گذاری': ['person', 'company', 'شخص مبدأ در تصمیم سرمایه‌گذاری سازمان مقصد نقش دارد.'],
  'همکاری': ['', '', 'شرح همکاری را در یادداشت ثبت کن.'],
}
const kinds = { company: 'حقوقی / نهاد مالی', fund: 'صندوق', person: 'شخص' }

export function useRelationChoices(catalog, entities) {
  return useMemo(() => {
    const saved = new Map(entities.filter((e) => e.market_ref).map((e) => [`${e.kind}|${e.market_ref}`, e.id]))
    const options = new Map()
    const add = (kind, name, ref, note, id = saved.get(`${kind}|${ref}`)) => {
      const key = `${kind}|${ref || identityName(name)}`
      if (name && !options.has(key)) options.set(key, { key, kind, name, ref, id, note, search: identityName(name + (note || '')) })
    }
    for (const item of entities) add(item.kind, item.name, item.market_ref, 'دفتر من', item.id)
    for (const fund of catalog?.funds || []) {
      add('fund', fund.symbol, fund.code, [fund.name, fund.manager].filter(Boolean).join(' · '))
      add('company', fund.manager, null, 'مدیر صندوق')
    }
    for (const [key, holder] of Object.entries(catalog?.holders || {})) {
      if (holder.kind === 'legal') add('company', holder.name, key, 'دارنده بازار')
    }
    return [...options.values()]
  }, [catalog, entities])
}

function EntityPicker({ label, kind, choices, selected, setSelected }) {
  const [query, setQuery] = useState('')
  const [custom, setCustom] = useState(false)
  const [customKind, setCustomKind] = useState('company')
  const q = identityName(query)
  const results = q ? choices.filter((item) => (!kind || item.kind === kind) && item.search.includes(q)).slice(0, 7) : []
  const eligible = selected && (!kind || selected.kind === kind)
  return <div className="b2b-endpoint">
    <label className="b2b-label">{label} {kind && <small>{kinds[kind]}</small>}
      {eligible ? <span className="b2b-selection">{selected.name}<button type="button" aria-label={`تغییر ${label}`} onClick={() => { setSelected(null); setQuery('') }}><X size={17} /></button></span> :
        <span className="b2b-search"><Search size={16} /><input value={query} onChange={(event) => { setQuery(event.target.value); setCustom(false) }} placeholder="نام را جست‌وجو کن" /></span>}
    </label>
    {!eligible && q && <div className="b2b-picker-results">
      {results.map((item) => <button type="button" key={item.key} onClick={() => { setSelected(item); setQuery(''); setCustom(false) }}>
        <span>{item.name}</span><small>{kinds[item.kind]} {item.note && `· ${item.note}`}</small>
      </button>)}
      {!custom && <button type="button" className="b2b-text-button" onClick={() => setCustom(true)}><Plus size={14} /> افزودن «{query.trim()}» به دفتر</button>}
      {custom && <div className="b2b-custom-entry">
        {!kind && <select aria-label={`نوع ${label}`} className="b2b-input" value={customKind} onChange={(e) => setCustomKind(e.target.value)}>{Object.entries(kinds).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select>}
        <button type="button" className="b2b-button" onClick={() => { setSelected({ kind: kind || customKind, name: query.trim() }); setQuery(''); setCustom(false) }}>استفاده از این نام</button>
      </div>}
    </div>}
  </div>
}

export default function B2BAffiliationEditor({ record, choices, onSave, onClose, popup = false }) {
  const sheet = useRef(null)
  const dialog = useRef(null)
  const titleId = useId()
  const [label, setLabel] = useState(record.label || 'صندوق وابسته')
  const [source, setSource] = useState(record.source || null)
  const [target, setTarget] = useState(record.target || null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [sourceKind, targetKind, hint] = types[label] || ['', '', '']
  const endpoint = (item) => item.id || { name: item.name, kind: item.kind, ref: item.ref || '', contact: item.contact || '' }
  const ready = source && target && (!sourceKind || source.kind === sourceKind) && (!targetKind || target.kind === targetKind)
  useEffect(() => {
    if (!popup) {
      sheet.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      return
    }
    const modal = dialog.current
    modal.showModal()
    return () => modal.close()
  }, [popup])
  async function commit(payload) {
    setError('')
    setBusy(true)
    try { await onSave(payload); onClose() }
    catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  function submit(event) {
    event.preventDefault()
    if (!ready || busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    commit({ id: record.id, label, source: endpoint(source), target: endpoint(target), ...fields })
  }
  const inputClass = popup ? 'b2b-input' : 'b2b-cell'
  const relationType = <select aria-label="نوع رابطه" className={inputClass} value={label} disabled={busy} autoFocus={!popup} onChange={(e) => setLabel(e.target.value)}>
    {!types[label] && <option>{label}</option>}{Object.keys(types).map((type) => <option key={type}>{type}</option>)}
  </select>
  const sourcePicker = <EntityPicker label="مبدأ" kind={sourceKind} choices={choices} selected={source} setSelected={setSource} />
  const targetPicker = <EntityPicker label="مقصد" kind={targetKind} choices={choices} selected={target} setSelected={setTarget} />
  const roleInput = <input aria-label="سمت یا نقش" name="role" className={inputClass} maxLength={150} defaultValue={record.role} disabled={busy} />
  const notesInput = <textarea aria-label="یادداشت و منبع" name="notes" className={inputClass} maxLength={4000} rows={popup ? 3 : 1} defaultValue={record.notes} disabled={busy} />

  if (popup) return <dialog ref={dialog} className="b2b-affiliation-dialog" aria-labelledby={titleId} onCancel={(event) => {
    event.preventDefault()
    if (!busy) onClose()
  }}>
    <header className="flex items-center justify-between gap-3">
      <h2 id={titleId} className="text-lg font-black">ثبت ارتباط</h2>
      <button type="button" className="b2b-icon-button" aria-label="بستن پنجره ثبت ارتباط" disabled={busy} onClick={onClose}><X size={18} /></button>
    </header>
    <form onSubmit={submit}>
      <fieldset className="b2b-affiliation-fields" disabled={busy}>
        {sourcePicker}{targetPicker}
        <label className="b2b-label">نوع رابطه{relationType}</label>
        <label className="b2b-label">سمت یا نقش{roleInput}</label>
        <label className="b2b-label b2b-affiliation-wide">یادداشت و منبع{notesInput}</label>
      </fieldset>
      {hint && <p className="mt-2 text-xs text-slate-400">{hint}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-rose-200">{error}</p>}
      <footer className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <button type="button" className="b2b-button" disabled={busy} onClick={onClose}>انصراف</button>
        <button type="submit" className="b2b-primary" disabled={!ready || busy}>{busy ? 'در حال ذخیره…' : 'ذخیره ارتباط'}</button>
      </footer>
    </form>
  </dialog>

  return <section ref={sheet} className="space-y-2" aria-label={record.id ? 'ویرایش ردیف رابطه' : 'ردیف رابطه جدید'}>
    <div className="b2b-toolbar"><strong>{record.id ? 'ویرایش ردیف رابطه' : 'ردیف رابطه جدید'}</strong><span className="text-xs text-slate-400">{hint}</span></div>
    <form onSubmit={submit} className="b2b-table b2b-sheet"><fieldset disabled={busy}>
      <table className="w-full min-w-[1000px] text-sm"><thead><tr>
        {['نوع رابطه', 'مبدأ', 'مقصد', 'سمت یا نقش', 'یادداشت و منبع', 'عملیات'].map((name) => <th key={name}>{name}</th>)}
      </tr></thead><tbody><tr>
        <td>{relationType}</td>
        <td className="min-w-56">{sourcePicker}</td>
        <td className="min-w-56">{targetPicker}</td>
        <td>{roleInput}</td>
        <td>{notesInput}</td>
        <td><div className="b2b-sheet-actions">
          <button className="b2b-button" disabled={!ready || busy}>{busy ? '…' : 'ذخیره ردیف'}</button>
          <button type="button" className="b2b-icon-button" aria-label="انصراف رابطه" disabled={busy} onClick={onClose}><X size={16} /></button>
          {record.id && <button type="button" className="b2b-remove" disabled={busy} onClick={() => confirm ? commit({ id: record.id, remove: true }) : setConfirm(true)}>{confirm ? 'تأیید حذف رابطه' : 'حذف'}</button>}
        </div></td>
      </tr>{error && <tr><td colSpan={6}><p role="alert" className="text-sm text-rose-200">{error}</p></td></tr>}</tbody></table>
    </fieldset></form>
  </section>
}
