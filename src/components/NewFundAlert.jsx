import { ChevronDown, Clock3, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fundPagePath, toJalali } from '../lib/fipiran'

export default function NewFundAlert() {
  const [events, setEvents] = useState([])
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let active = true
    fetch('/api/funds/new-events?days=45', { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('new fund events unavailable')
        return response.json()
      })
      .then((payload) => active && setEvents(payload.events || []))
      .catch(() => {})
    return () => { active = false }
  }, [])

  if (!events.length) return null

  return (
    <section className="mb-5 overflow-hidden rounded-xl border border-white/10 bg-white/[0.025] font-dana sm:mb-7" dir="rtl">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-right transition hover:bg-white/[0.035]">
        <span className="flex min-w-0 items-center gap-2.5">
          <Sparkles size={16} className="shrink-0 text-neon-green" />
          <span className="text-xs text-white sm:text-sm" style={{ fontWeight: 800 }}>
            {events.length.toLocaleString('fa-IR')} صندوق تازه‌تأسیس در ۴۵ روز اخیر
          </span>
        </span>
        <ChevronDown size={17} className={`shrink-0 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="grid border-t border-white/8 p-2 sm:grid-cols-2">
          {events.map((event) => (
            <Link key={event.fundId} to={fundPagePath(event)} state={{ fund: event }}
              className="group flex items-start gap-2.5 rounded-lg p-3 transition hover:bg-white/5">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-neon-green" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-white group-hover:text-neon-cyan" style={{ fontWeight: 800 }}>{event.name}</span>
                <span className="mt-1 flex flex-wrap gap-x-2 text-[0.65rem] text-text-muted">
                  {event.symbol && <b className="text-neon-cyan">{event.symbol}</b>}
                  <span>{event.typeLabel}</span>
                  <span className="inline-flex items-center gap-1"><Clock3 size={10} />{toJalali(event.eventDate)}</span>
                </span>
              </span>
            </Link>
          ))}
          </div>
      )}
    </section>
  )
}
