import { Fragment, useState } from 'react'
import { MessageSquare, SlidersHorizontal, Trash2 } from 'lucide-react'
import { SheetHead, SheetRow } from './B2BSheet'
import { todayISO } from '../lib/fipiran'

const stages = { new: 'جدید', contacted: 'تماس گرفته شد', proposal: 'پیشنهاد ارسال شد', negotiation: 'در مذاکره', won: 'تخصیص انجام شد', lost: 'منتفی', archived: 'بایگانی' }
const channels = { phone: 'تلفن', email: 'ایمیل', meeting: 'جلسه', message: 'پیام', other: 'سایر' }
const numbers = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 })
const dates = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'UTC' })
const day = (value) => value ? dates.format(new Date(value)) : '—'
const relationFields = ['fund', 'holder', 'fund_name', 'holder_name', 'stage', 'contact', 'next_date', 'notes', 'amount', 'duration', 'rate', 'rebate']
const payload = (record) => Object.fromEntries(relationFields.map((key) => [key, record[key] ?? (key === 'stage' ? 'new' : '')]))

function ActivitySheet({ record, onActivity }) {
  const [revision, setRevision] = useState(0)
  const columns = [
    { key: 'event_date', label: 'تاریخ تماس', type: 'date', required: true },
    { key: 'channel', label: 'کانال تماس', options: channels },
    { key: 'contact', label: 'مخاطب و راه تماس', maxLength: 500, width: 230 },
    { key: 'outcome', label: 'نتیجه تماس', multiline: true, required: true, width: 270 },
  ]
  return <div className="b2b-sheet-detail">
    <div className="b2b-toolbar"><strong>تاریخچه تماس · {record.holder_name}</strong><span className="text-xs text-slate-400">تماس جدید را در ردیف اول ثبت کن.</span></div>
    <div className="b2b-table b2b-sheet"><table className="w-full text-sm"><SheetHead columns={columns} />
      <tbody><SheetRow key={revision} isNew label="تماس جدید" columns={columns} record={{ event_date: todayISO(), channel: 'phone', contact: record.contact || '', outcome: '' }}
        onSave={async (draft) => { await onActivity({ relation: record.id, ...draft }); setRevision((value) => value + 1) }} />
      {(record.activities || []).map((activity) => <tr key={activity.id}>
        <td>{day(activity.event_date)}</td><td>{channels[activity.channel]}</td><td>{activity.contact || '—'}</td><td className="whitespace-pre-wrap">{activity.outcome}</td><td>ثبت‌شده</td>
      </tr>)}</tbody>
    </table></div>
  </div>
}

function TermsSheet({ record, onSave }) {
  const columns = [
    { key: 'amount', label: 'مبلغ پیشنهادی (میلیارد تومان)', type: 'number' },
    { key: 'duration', label: 'مدت ماندگاری (روز)', type: 'number', step: '1' },
    { key: 'rate', label: 'نرخ بازاریابی سالانه (٪)', type: 'number' },
    { key: 'rebate', label: 'برگشت کارمزد (میلیارد تومان)', type: 'number' },
    { key: 'cost', label: 'هزینه برآوردی (میلیارد تومان)', readOnly: true, render: (draft) => {
      const valid = ['amount', 'duration', 'rate'].every((key) => draft[key] !== '' && draft[key] != null)
      return valid ? numbers.format(Number(draft.amount) * Number(draft.duration) * Number(draft.rate) / 36500 + Number(draft.rebate || 0)) : '—'
    } },
  ]
  return <div className="b2b-sheet-detail"><div className="b2b-toolbar"><strong>شرایط پیشنهادی · {record.holder_name}</strong>
    <span className="text-xs text-slate-400">هزینه برابر مبلغ × نرخ سالانه × مدت ÷ ۳۶۵۰۰، به‌علاوه برگشت کارمزد است.</span></div>
    <div className="b2b-table b2b-sheet"><table className="w-full text-sm"><SheetHead columns={columns} /><tbody>
      <SheetRow record={record} columns={columns} label={`شرایط ${record.holder_name}`} onSave={(draft) => onSave(payload(draft))} />
    </tbody></table></div>
  </div>
}

export default function B2BContactSheet({ records, editor, onSave, onActivity, onRemove, onClose, onProfile }) {
  const [expanded, setExpanded] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [removeError, setRemoveError] = useState('')
  async function remove(record) {
    setRemoving(record.id)
    setRemoveError('')
    try {
      await onRemove(record.id)
      setExpanded((current) => current?.id === record.id ? null : current)
    } catch (failure) { setRemoveError(failure.message) }
    finally { setRemoving(null) }
  }
  const list = editor && !records.some((r) => r.fund === editor.fund && r.holder === editor.holder) ? [editor, ...records] : records
  const columns = [
    { key: 'holder_name', label: 'سرمایه‌گذار', readOnly: true, width: 220, render: (r) => <button type="button" className="b2b-text-button" onClick={() => onProfile(r.holder)}>{r.holder_name}</button> },
    { key: 'fund_name', label: 'صندوق', readOnly: true },
    { key: 'stage', label: 'وضعیت', options: stages },
    { key: 'contact', label: 'مخاطب و راه تماس', maxLength: 500, width: 230 },
    { key: 'next_date', label: 'تماس بعدی', type: 'date' },
    { key: 'notes', label: 'یادداشت و اقدام بعدی', multiline: true, width: 250 },
  ]
  const toggle = (id, mode) => setExpanded((current) => current?.id === id && current.mode === mode ? null : { id, mode })
  return <div className="b2b-table b2b-sheet"><table className="w-full text-sm" aria-label="لیست تماس">
    <SheetHead columns={columns} />
    <tbody>{removeError && <tr><td colSpan={columns.length + 1}><p role="alert" className="p-2 text-sm text-rose-200">{removeError}</p></td></tr>}{list.map((saved) => {
      const record = editor?.holder === saved.holder && editor.fund === saved.fund ? editor : saved
      return <Fragment key={`${record.fund}:${record.holder}:${record.id || 'new'}`}>
        <SheetRow record={record} columns={columns} label={`تماس ${record.holder_name}`} isNew={!record.id}
          onSave={(draft) => onSave(payload(draft))} onCancel={record === editor ? onClose : undefined}
          actions={() => record.id && <>
            <button type="button" className="b2b-icon-button" title="ثبت تماس و تاریخچه" aria-label={`تاریخچه ${record.holder_name}`} onClick={() => toggle(record.id, 'activity')}><MessageSquare size={16} /></button>
            <button type="button" className="b2b-icon-button" title="شرایط پیشنهادی و هزینه جذب" aria-label={`شرایط ${record.holder_name}`} onClick={() => toggle(record.id, 'terms')}><SlidersHorizontal size={16} /></button>
            <button type="button" className="b2b-icon-button b2b-delete-contact" disabled={removing !== null} title="حذف از لیست تماس" aria-label={`حذف ${record.holder_name} از لیست تماس`} onClick={() => remove(record)}>{removing === record.id ? '…' : <><Trash2 size={17} /> حذف</>}</button>
          </>} />
        {expanded?.id === record.id && <tr><td colSpan={columns.length + 1}>
          {expanded.mode === 'activity' ? <ActivitySheet record={record} onActivity={onActivity} /> : <TermsSheet record={record} onSave={onSave} />}
        </td></tr>}
      </Fragment>
    })}</tbody>
  </table></div>
}
