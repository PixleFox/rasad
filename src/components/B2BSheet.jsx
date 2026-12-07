import { useEffect, useRef, useState } from 'react'
import { Check, Save, X } from 'lucide-react'
import { PersianDateInput } from './RangePicker'

export function SheetHead({ columns, actions = 'عملیات' }) {
  return <thead><tr>{columns.map((column) => <th scope="col" key={column.key}>{column.label}</th>)}<th scope="col" data-pinned>{actions}</th></tr></thead>
}

export function SheetRow({ record, columns, onSave, onCancel, actions, label = 'ردیف', isNew = false }) {
  const [draft, setDraft] = useState(record)
  const [dirty, setDirty] = useState(isNew)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const saving = useRef(false)
  const row = useRef(null)
  useEffect(() => {
    if (!dirty && !busy) setDraft(record)
  }, [record, dirty, busy])

  const change = (key, value) => {
    setDraft((current) => ({ ...current, [key]: value }))
    setDirty(true)
    setSaved(false)
    setError('')
  }
  const cancel = () => {
    setDraft(record)
    setDirty(isNew)
    setError('')
    setSaved(false)
    onCancel?.()
  }
  async function save() {
    if (saving.current) return
    const controls = row.current.querySelectorAll('input,textarea,select')
    for (const control of controls) {
      if (!control.reportValidity()) return
    }
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await onSave(draft)
      setDirty(false)
      setSaved(true)
    } catch (failure) { setError(failure.message) }
    finally { saving.current = false; setBusy(false) }
  }
  return <>
    <tr ref={row} className={dirty ? 'b2b-sheet-dirty' : ''} aria-label={label} onKeyDown={(event) => {
      if (event.target.closest('.rmdp-container,.rmdp-wrapper')) return
      if (event.key === 'Escape' && !busy) { event.preventDefault(); cancel() }
      if (event.key === 'Enter' && event.target.tagName === 'INPUT' && !event.target.closest('.rmdp-container')) {
        event.preventDefault()
        if (dirty) save()
      }
    }}>
      {columns.map((column) => {
        const value = draft[column.key] ?? ''
        let control
        if (column.readOnly) control = column.render ? column.render(draft) : value || '—'
        else if (column.render) control = column.render({ draft, value, change: (next) => change(column.key, next), busy })
        else if (column.type === 'date') control = <div role="group" aria-label={column.label} className={busy ? 'pointer-events-none opacity-60' : ''}><PersianDateInput value={value} onChange={(next) => change(column.key, next)} required={column.required} /></div>
        else if (column.options) control = <select aria-label={column.label} className="b2b-cell" value={value} disabled={busy} required={column.required} onChange={(event) => change(column.key, event.target.value)}>
          {Object.entries(column.options).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        else if (column.multiline) control = <textarea aria-label={column.label} className="b2b-cell" rows={1} value={value} disabled={busy} required={column.required} maxLength={column.maxLength || 4000} onChange={(event) => change(column.key, event.target.value)} />
        else control = <input aria-label={column.label} className="b2b-cell" type={column.type || 'text'} value={value} disabled={busy}
          min={column.type === 'number' ? 0 : undefined} step={column.step || 'any'} required={column.required} maxLength={column.maxLength || 300}
          onChange={(event) => change(column.key, event.target.value)} />
        return <td key={column.key} style={{ minWidth: column.width || (column.readOnly ? 110 : 145) }}>{control}</td>
      })}
      <td data-pinned><div className="b2b-sheet-actions">
        <button type="button" className="b2b-icon-button" disabled={!dirty || busy} aria-label={`ذخیره ${label}`} title="ذخیره ردیف · Enter" onClick={save}>{busy ? '…' : saved && !dirty ? <Check size={16} /> : <Save size={16} />}</button>
        {(dirty || onCancel) && <button type="button" className="b2b-icon-button" disabled={busy} aria-label={`انصراف ${label}`} title="انصراف · Esc" onClick={cancel}><X size={16} /></button>}
        {actions?.(draft)}
      </div></td>
    </tr>
    {error && <tr><td colSpan={columns.length + 1}><p role="alert" className="text-sm text-rose-200">{error}</p></td></tr>}
  </>
}
