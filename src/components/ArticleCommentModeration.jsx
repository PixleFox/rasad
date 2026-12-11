import { useEffect, useState } from 'react'

const endpoint = '/api/article-comments/admin'
const dateFormat = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran' })

export default function ArticleCommentModeration({ authorization }) {
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(null)

  async function load(signal, before = null) {
    setError('')
    setLoading(true)
    try {
      const response = await fetch(endpoint + (before ? `?before=${before}` : ''), { headers: { Authorization: authorization }, cache: 'no-store', signal })
      if (!response.ok) throw new Error()
      const payload = await response.json()
      if (signal?.aborted) return
      setItems((current) => before ? [...current, ...payload.items] : payload.items)
      setCursor(payload.nextCursor)
    } catch (error) {
      if (error.name !== 'AbortError') setError('دریافت دیدگاه‌ها انجام نشد. دوباره امتحان کنید.')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [authorization])

  async function moderate(item) {
    if (pending !== null) return
    setPending(item.id)
    setError('')
    try {
      const response = await fetch(endpoint + '/moderate', {
        method: 'POST', headers: { Authorization: authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, hidden: !item.hidden }),
      })
      if (!response.ok) throw new Error()
      const payload = await response.json()
      setItems((current) => current.map((row) => row.id === item.id ? payload.item : row))
    } catch {
      setError('تغییر وضعیت انجام نشد.')
    } finally {
      setPending(null)
    }
  }

  return (
    <section aria-label="مدیریت دیدگاه‌ها" dir="rtl" className="space-y-3 p-4">
      <p className="text-xs leading-6 text-text-muted">دیدگاه‌ها خودکار منتشر می‌شوند. دیدگاه پنهان فقط در پنل مدیر دیده می‌شود.</p>
      {error && <p role="alert" className="text-xs text-neon-pink">{error} <button type="button" onClick={() => load()} className="text-neon-cyan">تازه‌سازی</button></p>}
      {loading && !items.length && <p role="status" className="text-xs text-text-muted">در حال دریافت…</p>}
      {!loading && !error && items.length === 0 && <p className="text-sm text-text-muted">هنوز دیدگاهی ثبت نشده است.</p>}
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="rounded-xl border border-white/10 bg-space/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold text-white [overflow-wrap:anywhere]">{item.display_name} <span className={item.hidden ? 'text-neon-pink' : 'text-neon-green'}>· {item.hidden ? 'پنهان' : 'منتشرشده'}</span></p>
                <p className="text-xs text-text-muted">{dateFormat.format(new Date(item.created_at))} · <a href={`/blog/${encodeURIComponent(item.slug)}/`} className="font-bold text-neon-cyan [overflow-wrap:anywhere]">مشاهده مقاله</a></p>
              </div>
              <button type="button" onClick={() => moderate(item)} disabled={pending !== null}
                className="rounded-lg border border-neon-cyan/20 px-3 py-2 text-xs font-bold text-neon-cyan disabled:opacity-50">
                {pending === item.id ? 'در حال ثبت…' : item.hidden ? 'نمایش دوباره' : 'پنهان‌کردن'}
              </button>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-white/80 [overflow-wrap:anywhere]">{item.body}</p>
          </li>
        ))}
      </ul>
      {cursor && <button type="button" disabled={loading} onClick={() => load(undefined, cursor)} className="rounded-lg bg-neon-cyan/10 px-3 py-2 text-xs text-neon-cyan disabled:opacity-50">دیدگاه‌های قدیمی‌تر</button>}
    </section>
  )
}
