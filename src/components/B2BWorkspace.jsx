import { useState } from 'react'
import { Building2, CalendarClock, CheckSquare, Download, FileText, Gauge, Home, Link2, ListTodo, Menu, Plus, Sparkles, TrendingUp, Users, Wallet } from 'lucide-react'
import { todayISO } from '../lib/fipiran'
import { SheetHead, SheetRow } from './B2BSheet'

const nav = [
  ['بازار و فرصت‌ها', [['market', 'گزارش بازار', TrendingUp], ['daily', 'گزارش روزانه', FileText], ['capacity', 'سقف صندوق‌ها', Gauge], ['suggestions', 'فرصت‌های تماس', Sparkles], ['actors', 'پروفایل حقوقی‌ها', Building2], ['cross', 'خریدهای ضربدری', Link2]]],
  ['پیگیری', [['today', 'میز کار', Home], ['crm', 'لیست تماس', CheckSquare], ['tasks', 'کارها', ListTodo]]],
  ['دفتر ارتباطات', [['connections', 'وابستگی‌ها و روابط', Link2], ['people', 'اشخاص', Users], ['companies', 'سازمان‌ها', Building2], ['funds', 'صندوق‌ها', Wallet]]],
]
export const titles = Object.fromEntries(nav.flatMap(([, items]) => items.map(([key, name]) => [key, name])))
const kinds = { person: 'شخص', company: 'سازمان', fund: 'صندوق' }
const kindByPage = { people: 'person', companies: 'company', funds: 'fund' }
const states = { todo: 'برای انجام', doing: 'در حال انجام', done: 'انجام شد' }
const navAccent = { today: 'green', tasks: 'cyan', people: 'violet', companies: 'violet', funds: 'violet', connections: 'violet', crm: 'amber', market: 'cyan', daily: 'cyan', capacity: 'amber', actors: 'violet', cross: 'amber', suggestions: 'green' }
const button = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-400/25 px-3 py-2 text-sm font-bold text-cyan-200 hover:bg-cyan-400/10 disabled:opacity-50'
const fa = new Intl.NumberFormat('fa-IR')
const dates = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'UTC' })
const displayDate = (value) => value ? dates.format(new Date(value)) : 'بدون موعد'

export function WorkspaceSidebar({ active, onNavigate, user, onLogout }) {
  const [open, setOpen] = useState(false)
  return <aside className="b2b-sidebar">
    <div className="b2b-brand">
      <div className="flex items-center gap-2.5"><span className="b2b-mark"><Wallet size={19} /></span><div><p className="text-[11px] text-slate-400">رصد</p><p className="font-black">بازاریابی نهادی</p></div></div>
      <button className={`${button} lg:hidden`} aria-label="منوی فضای کاری" aria-expanded={open} onClick={() => setOpen(!open)}><Menu size={17} /><span>{titles[active]}</span></button>
    </div>
    <nav className={`b2b-nav ${open ? '' : 'hidden'} lg:block`} aria-label="سایدبار بازاریابی نهادی">
      {nav.map(([group, links]) => <div key={group} className="b2b-nav-group">
        <p>{group}</p>
        {links.map(([key, label, Icon]) => <button key={key} aria-current={active === key ? 'page' : undefined}
          onClick={() => { onNavigate(key); setOpen(false) }}
          className="b2b-nav-link">
          <Icon size={16} data-tone={navAccent[key]} />{label}
        </button>)}
      </div>)}
      <div className="b2b-sidebar-footer space-y-2">
        <a href="/api/b2b/export" className={`${button} w-full`}><Download size={15} /> خروجی اکسل</a>
        <div className="flex items-center justify-between gap-2 px-1 text-xs text-slate-400"><span dir="ltr" className="truncate">{user}</span><button onClick={onLogout} className="shrink-0 text-slate-300 hover:text-white">خروج از حساب</button></div>
      </div>
    </nav>
  </aside>
}

export default function B2BWorkspace({ active, workspace, onSave, onNavigate, relations, onFollowUp, onAffiliation }) {
  const [search, setSearch] = useState('')
  const [newTask, setNewTask] = useState(null)
  const [newEntity, setNewEntity] = useState(false)
  const { entities, connections, tasks } = workspace
  const byId = new Map(entities.map((item) => [item.id, item]))
  const kind = kindByPage[active]
  const today = todayISO()
  const pending = tasks.filter((task) => task.status !== 'done')
  const dueTasks = pending.filter((task) => task.due && task.due <= today)
  const dueRelations = relations.filter((item) => item.next_date && item.next_date <= today && !['won', 'lost', 'archived'].includes(item.stage))
  const newTaskRecord = { title: '', entity: '', due: '', status: 'todo', notes: '', ...(newTask || {}) }
  const taskColumns = [
    { key: 'title', label: 'عنوان کار', required: true, maxLength: 200, width: 240 },
    { key: 'entity', label: 'پرونده مرتبط', options: { '': 'بدون پرونده', ...Object.fromEntries(entities.map((e) => [e.id, e.name])) }, width: 200 },
    { key: 'due', label: 'موعد', type: 'date' },
    { key: 'status', label: 'وضعیت', options: states },
    { key: 'notes', label: 'یادداشت', multiline: true, width: 250 },
  ]
  const taskTable = (rows) => <div className="b2b-table b2b-sheet"><table className="w-full text-sm" aria-label="جدول کارها">
    <SheetHead columns={taskColumns} /><tbody>
      {newTask && <SheetRow isNew label="کار جدید" record={newTaskRecord} columns={taskColumns} onCancel={() => setNewTask(null)}
        onSave={async (draft) => { await saveTask(draft); setNewTask(null) }} />}
      {rows.map((record) => <SheetRow key={record.id} record={record} columns={taskColumns} label={record.title} onSave={saveTask} />)}
    </tbody>
    <tfoot><tr><td colSpan={taskColumns.length + 1}><button type="button" className="b2b-text-button" onClick={() => setNewTask({})}><Plus size={15} /> ردیف کار جدید</button></td></tr></tfoot>
  </table></div>
  async function saveTask(draft) {
    await onSave('tasks', { id: draft.id, title: draft.title, entity: draft.entity ? Number(draft.entity) : null, due: draft.due || '', status: draft.status, notes: draft.notes || '' })
  }

  if (active === 'today') return <div className="space-y-4">
    <div className="b2b-toolbar"><span className="b2b-date-chip"><CalendarClock size={15} />{displayDate(today)}</span>
      <button className="b2b-button" onClick={() => setNewTask({})}><Plus size={15} /> کار جدید</button>
      <button className="b2b-button" onClick={() => onNavigate('suggestions')}><Sparkles size={15} /> فرصت‌های تماس</button>
    </div>
    <div className="b2b-table"><table className="w-full text-sm"><thead><tr><th>برنامه کاری</th><th>تعداد</th><th>اقدام</th></tr></thead>
      <tbody>{[[pending.length, 'کار باز', 'tasks'], [dueTasks.length, 'کار موعدرسیده', 'tasks'], [dueRelations.length, 'تماس موعدرسیده', 'crm']].map(([count, name, view]) =>
        <tr key={name}><td>{name}</td><td>{fa.format(count)}</td><td><button className="b2b-text-button" onClick={() => onNavigate(view)}>مشاهده</button></td></tr>)}
      </tbody></table></div>
    <div className="b2b-section-heading"><h2 className="font-bold">کارهای امروز و عقب‌افتاده</h2></div>
    {taskTable(dueTasks)}
    <div className="b2b-section-heading"><h2 className="font-bold">تماس‌های موعدرسیده</h2></div>
    <div className="b2b-table"><table className="w-full text-sm"><thead><tr><th>سرمایه‌گذار</th><th>صندوق</th><th>موعد</th><th>اقدام</th></tr></thead>
      <tbody>{dueRelations.length ? dueRelations.map((item) => <tr key={item.id}><td>{item.holder_name}</td><td>{item.fund_name}</td><td>{displayDate(item.next_date)}</td><td><button className="b2b-button" onClick={() => onFollowUp(item)}>باز کردن ردیف تماس</button></td></tr>) :
        <tr><td colSpan={4} className="text-slate-400">تماس موعدرسیده‌ای ثبت نشده است.</td></tr>}</tbody>
    </table></div>
  </div>

  if (active === 'tasks') return <div className="space-y-3">
    <div className="b2b-toolbar"><input className="b2b-input" aria-label="جست‌وجوی کارها" placeholder="عنوان کار…" value={search} onChange={(event) => setSearch(event.target.value)} />
      <span className="text-xs text-slate-400">داخل خانه ویرایش کن · Enter برای ذخیره ردیف</span></div>
    {taskTable(tasks.filter((task) => task.title.includes(search.trim())))}
  </div>

  if (kind) {
    const rows = entities.filter((entity) => entity.kind === kind && entity.name.includes(search.trim()))
    const columns = [
      { key: 'name', label: kind === 'person' ? 'نام و نام خانوادگی' : 'نام', required: true, width: 260 },
      { key: 'contact', label: 'راه تماس', maxLength: 500, width: 240 },
      { key: 'notes', label: 'یادداشت', multiline: true, width: 280 },
    ]
    const saveEntity = (draft) => onSave('entities', { id: draft.id, kind, name: draft.name, contact: draft.contact || '', notes: draft.notes || '' })
    return <div className="space-y-3">
      {newTask && taskTable([])}
      <div className="b2b-toolbar"><input className="b2b-input" aria-label="جست‌وجوی پرونده" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="جست‌وجوی نام…" />
        <span className="text-xs text-slate-400">{fa.format(rows.length)} ردیف · داخل خانه ویرایش کن.</span></div>
      <div className="b2b-table b2b-sheet"><table className="w-full text-sm" aria-label={`جدول ${kinds[kind]}`}><SheetHead columns={columns} />
        <tbody>
          {newEntity && <SheetRow isNew record={{ name: '', contact: '', notes: '' }} columns={columns} label={`${kinds[kind]} جدید`} onCancel={() => setNewEntity(false)}
            onSave={async (draft) => { await saveEntity(draft); setNewEntity(false) }} />}
          {rows.map((record) => <SheetRow key={record.id} record={record} columns={columns} label={record.name} onSave={saveEntity}
            actions={() => <>
              <button className="b2b-icon-button" aria-label={`رابطه ${record.name}`} title="افزودن رابطه" onClick={() => onAffiliation({ label: kind === 'person' ? 'اشتغال' : 'صندوق وابسته', [kind === 'fund' ? 'target' : 'source']: record })}><Link2 size={16} /></button>
              <button className="b2b-icon-button" aria-label={`کار برای ${record.name}`} title="کار جدید" onClick={() => setNewTask({ entity: record.id })}><Plus size={15} /></button>
            </>} />)}
        </tbody><tfoot><tr><td colSpan={columns.length + 1}><button className="b2b-text-button" onClick={() => setNewEntity(true)}><Plus size={15} /> ردیف {kinds[kind]} جدید</button></td></tr></tfoot>
      </table></div>
    </div>
  }

  const matches = connections.filter((edge) => [byId.get(edge.source)?.name, byId.get(edge.target)?.name, edge.label].some((value) => value?.includes(search.trim())))
  return <div className="space-y-3">
    <div className="b2b-toolbar"><input className="b2b-input" aria-label="جست‌وجوی روابط" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="نام طرف رابطه یا نوع وابستگی…" />
      <span className="text-sm text-slate-400">{fa.format(matches.length)} رابطه</span></div>
    <div className="b2b-table b2b-sheet"><table className="w-full min-w-[720px] text-sm"><thead><tr>{['مبدأ', 'نوع رابطه', 'مقصد', 'سمت یا نقش', 'یادداشت', 'عملیات'].map((name) => <th key={name}>{name}</th>)}</tr></thead>
      <tbody>{matches.map((edge) => <tr key={edge.id}><td>{byId.get(edge.source)?.name}</td><td>{edge.label}</td><td>{byId.get(edge.target)?.name}</td><td>{edge.role || '—'}</td><td className="max-w-xs whitespace-pre-wrap">{edge.notes || '—'}</td><td>
        <button className="b2b-button" onClick={() => onAffiliation({ ...edge, source: byId.get(edge.source), target: byId.get(edge.target) })}>ویرایش ردیف</button>
      </td></tr>)}</tbody>
      <tfoot><tr><td colSpan={6}><button className="b2b-text-button" onClick={() => onAffiliation()}><Plus size={15} /> ردیف رابطه جدید</button></td></tr></tfoot>
    </table></div>
  </div>
}
