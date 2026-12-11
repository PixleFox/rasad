import { Fragment, useMemo, useState } from 'react'
import ArticleCommentModeration from '../components/ArticleCommentModeration'
import { ClipboardCheck, Download, LockKeyhole, LogIn, Phone } from 'lucide-react'

const PAGE_LABELS = {
  '/': 'صفحه اصلی',
  '/ranking/': 'رتبه‌بندی صندوق‌ها',
  '/funds/fixed-income/': 'صندوق‌های درآمد ثابت',
  '/funds/equity/': 'صندوق‌های سهامی',
  '/funds/mixed/': 'صندوق‌های مختلط',
  '/funds/leveraged/': 'صندوق‌های اهرمی',
  '/funds/sector/': 'صندوق‌های بخشی',
  '/funds/market-maker/': 'صندوق‌های بازارگردانی',
  '/gold-fund-bubble/': 'حباب صندوق‌های طلا',
  '/managers/': 'مدیران صندوق‌ها',
}

const normalizePath = (value) => {
  const path = String(value || '/')
  return path === '/' ? path : `/${path.replace(/^\/+|\/+$/g, '')}/`
}

const sourceLabel = (page) => PAGE_LABELS[normalizePath(page)] || page || 'نامشخص'

export default function AdminLeads() {
  const [credentials, setCredentials] = useState({ username: 'admin', password: '' })
  const [rows, setRows] = useState([])
  const [exportEvents, setExportEvents] = useState([])
  const [assessments, setAssessments] = useState([])
  const [expandedPhone, setExpandedPhone] = useState('')
  const [tab, setTab] = useState('phones')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [loggedIn, setLoggedIn] = useState(false)
  const [authorization, setAuthorization] = useState('')

  const login = async (event) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      const token = btoa(`${credentials.username}:${credentials.password}`)
      const headers = { Authorization: `Basic ${token}` }
      const [leadResponse, riskResponse] = await Promise.all([
        fetch('/api/export-leads/admin', { headers }),
        fetch('/api/risk-assessments/admin', { headers }),
      ])
      if (!leadResponse.ok || !riskResponse.ok) throw new Error('نام کاربری یا رمز اشتباه است.')
      const leadPayload = await leadResponse.json()
      setRows(leadPayload.rows || [])
      setExportEvents(leadPayload.events || [])
      setAssessments((await riskResponse.json()).rows || [])
      setAuthorization(headers.Authorization)
      setCredentials((current) => ({ ...current, password: '' }))
      setLoggedIn(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const eventsByPhone = useMemo(() => exportEvents.reduce((groups, event) => {
    if (!groups[event.phone]) groups[event.phone] = []
    groups[event.phone].push(event)
    return groups
  }, {}), [exportEvents])

  const exportCsv = () => {
    const lines = tab === 'phones'
      ? [['شماره موبایل', 'تعداد خروجی', 'آخرین صفحه', 'آخرین فایل', 'تاریخ ثبت', 'آخرین خروجی'], ...rows.map((row) => {
          const latest = eventsByPhone[row.phone]?.[0]
          return [row.phone, row.export_count, latest?.page, latest?.file_name, row.created_at, row.last_export_at]
        })]
      : [['نام', 'شماره موبایل', 'سن', 'جنسیت', 'امتیاز', 'کد تیپ', 'عنوان تیپ', 'تاریخ'], ...assessments.map((row) => [row.name, row.phone, row.age, row.gender, row.score, row.profile_code, row.profile_title, row.created_at])]
    const csv = lines.map((line) => line.map((cell) => `"${String(cell || '').replace(/"/g, '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = tab === 'phones' ? 'rasad-phone-leads.csv' : 'rasad-risk-assessments.csv'; link.click(); URL.revokeObjectURL(url)
  }

  return (
    <main className="min-h-screen px-4 pb-20 pt-24">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-lg bg-neon-cyan/10 text-neon-cyan">{tab === 'phones' ? <Phone size={21} /> : <ClipboardCheck size={21} />}</span><div><h1 className="text-2xl text-white" style={{ fontWeight: 900 }}>داده‌های کاربران</h1><p className="text-xs text-text-muted">خروجی‌ها، آزمون‌های ریسک‌پذیری و دیدگاه‌ها</p></div></div>
        {!loggedIn ? (
          <form onSubmit={login} className="max-w-sm rounded-xl border border-neon-cyan/10 bg-surface/50 p-5">
            <div className="mb-4 flex items-center gap-2 text-sm text-text-muted"><LockKeyhole size={17} />ورود مدیر</div>
            <input value={credentials.username} onChange={(e) => setCredentials({ ...credentials, username: e.target.value })} placeholder="نام کاربری" className="mb-3 h-11 w-full rounded-lg border border-neon-cyan/15 bg-space px-3 text-sm outline-none" dir="ltr" />
            <input type="password" value={credentials.password} onChange={(e) => setCredentials({ ...credentials, password: e.target.value })} placeholder="رمز عبور" className="h-11 w-full rounded-lg border border-neon-cyan/15 bg-space px-3 text-sm outline-none" dir="ltr" />
            {error && <p className="mt-2 text-xs text-neon-pink">{error}</p>}
            <button disabled={loading} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-neon-cyan text-space" style={{ fontWeight: 900 }}><LogIn size={17} />{loading ? 'در حال ورود...' : 'ورود'}</button>
          </form>
        ) : (
          <div className="overflow-hidden rounded-xl border border-neon-cyan/10 bg-surface/40">
            <div className="flex flex-col gap-3 border-b border-neon-cyan/10 p-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex flex-wrap gap-1 rounded-lg bg-space/70 p-1"><button onClick={() => setTab('phones')} className={`rounded-md px-3 py-2 text-xs ${tab === 'phones' ? 'bg-neon-cyan/15 text-neon-cyan' : 'text-text-muted'}`}>خروجی‌های اکسل ({rows.length})</button><button onClick={() => setTab('risk')} className={`rounded-md px-3 py-2 text-xs ${tab === 'risk' ? 'bg-neon-cyan/15 text-neon-cyan' : 'text-text-muted'}`}>آزمون ریسک ({assessments.length})</button><button type="button" onClick={() => setTab('comments')} className={`rounded-md px-3 py-2 text-xs ${tab === 'comments' ? 'bg-neon-cyan/15 text-neon-cyan' : 'text-text-muted'}`}>دیدگاه‌ها</button></div>{tab !== 'comments' && <button onClick={exportCsv} className="flex items-center justify-center gap-2 rounded-lg bg-neon-green/10 px-3 py-2 text-xs text-neon-green"><Download size={15} />خروجی اکسل</button>}</div>
            {tab === 'comments' ? <ArticleCommentModeration authorization={authorization} /> : tab === 'phones' ? (
              <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-sm"><thead className="text-text-muted"><tr><th className="p-3 text-right">شماره موبایل</th><th>تعداد خروجی</th><th className="text-right">آخرین مبدا خروجی</th><th>تاریخ ثبت</th><th>آخرین خروجی</th><th>جزئیات</th></tr></thead><tbody>{rows.map((row) => {
                const phoneEvents = eventsByPhone[row.phone] || []
                const latest = phoneEvents[0]
                const expanded = expandedPhone === row.phone
                return <Fragment key={row.phone}>
                  <tr className="border-t border-white/5"><td className="p-3 text-right text-white" dir="ltr">{row.phone}</td><td className="text-center">{row.export_count}</td><td className="py-3 text-right"><b className="block text-xs text-neon-cyan">{latest ? sourceLabel(latest.page) : '—'}</b>{latest && <span className="mt-1 block font-mono text-[0.65rem] text-text-muted" dir="ltr">{latest.page} · {latest.file_name}</span>}</td><td className="text-center text-xs text-text-muted">{new Date(row.created_at).toLocaleString('fa-IR')}</td><td className="text-center text-xs text-text-muted">{row.last_export_at ? new Date(row.last_export_at).toLocaleString('fa-IR') : '—'}</td><td className="text-center"><button type="button" onClick={() => setExpandedPhone(expanded ? '' : row.phone)} className="rounded-lg border border-neon-cyan/20 px-3 py-2 text-xs text-neon-cyan transition hover:bg-neon-cyan/10">{expanded ? 'بستن' : `مشاهده ${phoneEvents.length} خروجی`}</button></td></tr>
                  {expanded && <tr className="border-t border-neon-cyan/10 bg-space/60"><td colSpan="6" className="p-4"><div className="grid gap-2">{phoneEvents.map((event) => <div key={event.id} className="grid gap-2 rounded-lg border border-white/5 bg-surface/50 p-3 md:grid-cols-[1.2fr_1fr_1fr] md:items-center"><div><b className="block text-xs text-white">{sourceLabel(event.page)}</b><code className="mt-1 block text-[0.65rem] text-neon-cyan" dir="ltr">{event.page}</code></div><div><span className="block text-[0.65rem] text-text-muted">نام فایل</span><code className="text-xs text-white" dir="ltr">{event.file_name}</code></div><div><span className="block text-[0.65rem] text-text-muted">زمان خروجی</span><span className="text-xs text-white">{new Date(event.exported_at).toLocaleString('fa-IR')}</span></div></div>)}</div></td></tr>}
                </Fragment>
              })}</tbody></table></div>
            ) : (
              <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-sm"><thead className="text-text-muted"><tr><th className="p-3 text-right">نام</th><th>موبایل</th><th>سن</th><th>جنسیت</th><th>امتیاز</th><th>تیپ</th><th>تاریخ</th></tr></thead><tbody>{assessments.map((row) => <tr key={row.id} className="border-t border-white/5"><td className="p-3 text-right text-white">{row.name}</td><td className="text-center" dir="ltr">{row.phone}</td><td className="text-center">{row.age}</td><td className="text-center">{row.gender}</td><td className="text-center text-neon-green" style={{ fontWeight: 900 }}>{row.score}</td><td className="text-center"><span className="text-neon-cyan">{row.profile_code}</span> · {row.profile_title}</td><td className="text-center text-xs text-text-muted">{new Date(row.created_at).toLocaleString('fa-IR')}</td></tr>)}</tbody></table></div>
            )}
          </div>
        )}
      </div>
    </main>
  )
}
