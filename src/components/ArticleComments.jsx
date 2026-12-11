import { useEffect, useRef, useState } from 'react'
import { MessageCircle } from 'lucide-react'

const endpoint = '/api/article-comments'
const commentDate = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'Asia/Tehran' })
const errors = {
  duplicate_comment: 'این دیدگاه قبلاً ثبت شده است.',
  rate_limited: 'تعداد ارسال‌ها زیاد است. کمی بعد دوباره امتحان کنید.',
  session_required: 'اتصال فرم دوباره آماده شد. لطفاً دوباره ارسال کنید.',
  invalid_comment: 'نام یا متن دیدگاه را بررسی کنید.',
}

export default function ArticleComments({ slug }) {
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [paging, setPaging] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [name, setName] = useState('')
  const [body, setBody] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [sending, setSending] = useState(false)
  const website = useRef(null)
  const busy = useRef(false)
  const query = `?slug=${encodeURIComponent(slug)}`

  async function load(signal, before = null) {
    setPaging(true)
    setLoadError(false)
    try {
      const response = await fetch(endpoint + query + (before ? `&before=${before}` : ''), { signal, cache: 'no-store' })
      if (!response.ok) throw new Error()
      const payload = await response.json()
      if (signal?.aborted) return
      if (before) setItems((current) => [...current, ...payload.items.filter((item) => !current.some((old) => old.id === item.id))])
      else setItems(payload.items)
      setCursor(payload.nextCursor)
      setLoaded(true)
    } catch (error) {
      if (error.name !== 'AbortError') setLoadError(true)
    } finally {
      if (!signal?.aborted) setPaging(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [slug])

  async function submit(event) {
    event.preventDefault()
    if (busy.current || !loaded || body.trim().length < 3) return
    busy.current = true
    setSending(true)
    setFormError('')
    setNotice('')
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, name: name.trim(), body: body.trim(), website: website.current?.value || '' }),
      })
      const payload = await response.json()
      if (!response.ok) {
        if (payload.error === 'session_required') await load()
        throw new Error(errors[payload.error] || 'ارسال انجام نشد. کمی بعد دوباره امتحان کنید.')
      }
      setItems((current) => [payload.item, ...current.filter((item) => item.id !== payload.item.id)])
      setBody('')
      setOpen(false)
      setNotice('دیدگاه شما منتشر شد.')
    } catch (error) {
      setFormError(error.message || 'ارسال انجام نشد. دوباره امتحان کنید.')
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  return (
    <section aria-labelledby="article-comments-title" className="mx-auto mt-9 max-w-3xl rounded-2xl border border-neon-violet/40 bg-surface px-4 py-5 shadow-sm sm:px-6" dir="rtl">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="article-comments-title" className="inline-flex items-center gap-2 text-lg font-black text-text-primary">
            <MessageCircle size={20} className="text-neon-cyan" aria-hidden="true" /> دیدگاه‌ها
          </h2>
          <p className="mt-1 text-sm leading-6 text-text-primary/75">سؤال یا تجربه‌ای دارید؟ بدون ثبت‌نام بنویسید.</p>
        </div>
        <button type="button" aria-expanded={open} aria-controls={open ? 'article-comment-form' : undefined}
          onClick={() => { setOpen(!open); if (!open && !loaded && !paging) load() }}
          className="inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-neon-cyan/40 bg-space px-5 py-3 text-sm font-extrabold text-neon-cyan shadow-sm hover:bg-neon-violet/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon-cyan sm:w-auto">
          <MessageCircle size={18} aria-hidden="true" /> {open ? 'بستن فرم' : 'نوشتن دیدگاه'}
        </button>
      </div>
      {notice && <p role="status" className="mt-3 text-sm text-neon-green">{notice}</p>}
      {!items.length && loaded && !open && !notice && <p className="mt-2 text-xs leading-6 text-text-primary/65">هنوز دیدگاهی ثبت نشده است.</p>}
      {loadError && <p className="mt-2 text-xs text-text-primary/75">دیدگاه‌ها در دسترس نبودند. <button type="button" onClick={() => load()} className="font-bold text-neon-cyan">تلاش دوباره</button></p>}
      {open && (
        <form id="article-comment-form" onSubmit={submit} className="mt-4 space-y-3 border-t border-text-primary/10 pt-4">
          <div>
            <label htmlFor="article-comment-body" className="block text-xs font-bold text-text-primary/85">دیدگاه</label>
            <textarea id="article-comment-body" rows={3} required minLength={3} maxLength={1200} value={body} onChange={(event) => setBody(event.target.value)}
              className="mt-1 block w-full resize-y rounded-xl border border-neon-cyan/30 bg-space p-3 text-sm leading-7 text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-neon-cyan" />
          </div>
          <label className="block text-xs font-bold text-text-primary/85">نام نمایشی (اختیاری)
            <input type="text" maxLength={48} value={name} onChange={(event) => setName(event.target.value)}
              className="mt-1 block w-full rounded-xl border border-neon-cyan/30 bg-space p-2.5 text-sm text-text-primary sm:max-w-xs" />
          </label>
          <div className="hidden" aria-hidden="true"><label>وب‌سایت<input ref={website} name="website" tabIndex={-1} autoComplete="off" /></label></div>
          {formError && <p role="alert" className="text-xs leading-6 text-neon-pink">{formError}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={sending || !loaded || body.trim().length < 3}
              className="rounded-xl border border-neon-cyan/40 bg-space px-4 py-2.5 text-xs font-bold text-neon-cyan hover:bg-neon-violet/15 disabled:opacity-50">
              {sending ? 'در حال ارسال…' : 'انتشار دیدگاه'}
            </button>
            <p className="text-xs leading-6 text-text-primary/65">دیدگاه بلافاصله عمومی می‌شود؛ اطلاعات شخصی ننویسید.</p>
          </div>
        </form>
      )}
      {items.length > 0 && <ul className="mt-3 divide-y divide-text-primary/10">
        {items.map((item) => (
          <li key={item.id} className="py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <b className="text-xs text-text-primary [overflow-wrap:anywhere]">{item.display_name}</b>
              <time dateTime={item.created_at} className="text-xs text-text-primary/65">{commentDate.format(new Date(item.created_at))}</time>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-7 text-text-primary/85 [overflow-wrap:anywhere]">{item.body}</p>
          </li>
        ))}
      </ul>}
      {cursor && <button type="button" disabled={paging} onClick={() => load(undefined, cursor)} className="mt-2 rounded px-1 py-2 text-xs font-bold text-neon-cyan disabled:opacity-50">{paging ? 'در حال دریافت…' : 'دیدگاه‌های قدیمی‌تر'}</button>}
    </section>
  )
}
