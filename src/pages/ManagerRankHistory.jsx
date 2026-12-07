import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, RefreshCw, Search, X } from 'lucide-react'
import { todayISO } from '../lib/fipiran'

const PALETTE = ['#FBBF24', '#22D3EE', '#A78BFA', '#FB7185', '#34D399', '#60A5FA']
const DASHES = ['', '8 5', '3 4', '12 4 3 4', '2 5', '10 5']
const METRICS = {
  aum: {
    tab: 'دارایی تحت مدیریت', title: 'رتبه مدیران بر اساس دارایی تحت مدیریت', valueLabel: 'دارایی',
    format: (value) => `${faNum(value, 1)} هزار میلیارد تومان`,
  },
  fundCount: {
    tab: 'تعداد صندوق', title: 'رتبه مدیران بر اساس تعداد صندوق', valueLabel: 'تعداد صندوق',
    format: (value) => `${faNum(value)} صندوق`,
  },
  flow: {
    tab: 'ورود و خروج پول', title: 'رتبه مدیران بر اساس خالص ورود و خروج پول ۳۰ روزه', valueLabel: 'خالص ورود و خروج پول',
    format: (value) => `${value > 0 ? '+' : ''}${faNum(value, 1)} میلیارد تومان`,
  },
}
const PRESETS = [['3m', '۳ ماه'], ['6m', '۶ ماه'], ['1y', '۱ سال'], ['3y', '۳ سال'], ['all', 'کل تاریخ']]
const faNum = (value, digits = 0) => Number.isFinite(Number(value))
  ? Number(value).toLocaleString('fa-IR', { maximumFractionDigits: digits }) : '—'
const faDate = (value) => value
  ? new Date(`${value}T12:00:00`).toLocaleDateString('fa-IR-u-ca-persian', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'

function presetStart(end, preset) {
  if (preset === 'all') return '2017-01-01'
  const result = new Date(`${end}T12:00:00`)
  result.setMonth(result.getMonth() - ({ '3m': 3, '6m': 6, '1y': 12, '3y': 36 }[preset] || 12))
  return result.toISOString().slice(0, 10)
}

function RankChart({ dates, managers, metricKey }) {
  const metric = METRICS[metricKey]
  const width = 1180
  const height = 520
  const pad = { top: 34, right: 44, bottom: 62, left: 68 }
  const plotW = width - pad.left - pad.right
  const plotH = height - pad.top - pad.bottom
  const dateIndex = new Map(dates.map((day, index) => [day, index]))
  const allPoints = managers.flatMap((manager) => manager.series[metricKey] || [])
  const maxRank = Math.max(10, Math.ceil(Math.max(1, ...allPoints.map((point) => point.rank)) / 10) * 10)
  const x = (day) => pad.left + ((dateIndex.get(day) || 0) / Math.max(1, dates.length - 1)) * plotW
  const y = (rank) => pad.top + ((rank - 1) / Math.max(1, maxRank - 1)) * plotH
  const yStep = maxRank <= 30 ? 5 : maxRank <= 70 ? 10 : 20
  const yTicks = [1, ...Array.from({ length: Math.floor(maxRank / yStep) }, (_, index) => (index + 1) * yStep)]
  const xIndexes = [...new Set([0, Math.round((dates.length - 1) / 4), Math.round((dates.length - 1) / 2), Math.round((dates.length - 1) * .75), dates.length - 1])]

  return (
    <div className="overflow-hidden">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full sm:min-w-[880px]" role="img" aria-label={metric.title}>
        {yTicks.map((tick) => <g key={tick}>
          <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="rgba(255,255,255,.075)" />
          <text x={pad.left - 14} y={y(tick) + 4} textAnchor="end" fill="#7f8a9d" fontSize="12">{faNum(tick)}</text>
        </g>)}
        {xIndexes.map((index) => dates[index] && <text key={dates[index]} x={x(dates[index])} y={height - 24} textAnchor="middle" fill="#7f8a9d" fontSize="11">{faDate(dates[index])}</text>)}
        <text x={pad.left - 8} y={18} fill="#9aa4b5" fontSize="11">رتبه ۱</text>
        {managers.map((manager, managerIndex) => {
          const points = manager.series[metricKey] || []
          const segments = []
          points.forEach((point) => {
            const previous = segments.at(-1)?.at(-1)
            if (!previous || dateIndex.get(point.date) - dateIndex.get(previous.date) > 1) segments.push([point])
            else segments.at(-1).push(point)
          })
          const color = PALETTE[managerIndex]
          const latest = points.at(-1)
          return <g key={manager.id}>
            {segments.filter((segment) => segment.length > 1).map((segment) => <path
              key={segment[0].date}
              d={segment.map((point, index) => `${index ? 'L' : 'M'} ${x(point.date)} ${y(point.rank)}`).join(' ')}
              fill="none" stroke={color} strokeWidth="2.5" strokeDasharray={DASHES[managerIndex]}
              strokeLinecap="round" strokeLinejoin="round"
            />)}
            {points.map((point) => <circle key={point.date} cx={x(point.date)} cy={y(point.rank)} r="7" fill="transparent">
              <title>{manager.name} · رتبه {faNum(point.rank)} · {metric.format(point.value)} · {faDate(point.date)}</title>
            </circle>)}
            {latest && <circle cx={x(latest.date)} cy={y(latest.rank)} r="4.5" fill="#0c131d" stroke={color} strokeWidth="2.5" />}
          </g>
        })}
      </svg>
    </div>
  )
}

export default function ManagerRankHistory() {
  const [metricKey, setMetricKey] = useState('aum')
  const [preset, setPreset] = useState('1y')
  const [end, setEnd] = useState(todayISO())
  const [start, setStart] = useState(() => presetStart(todayISO(), '1y'))
  const [data, setData] = useState({ managers: [], metricDates: {} })
  const [selected, setSelected] = useState([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const metric = METRICS[metricKey]

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    fetch(`/api/funds/manager-rank-history?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&maxPoints=100&schema=3`)
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('داده تاریخچه در دسترس نیست.')))
      .then((payload) => { if (!cancelled) setData(payload) })
      .catch((reason) => { if (!cancelled) setError(reason.message || 'خطا در دریافت داده') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [start, end])

  const rankedManagers = useMemo(() => data.managers
    .filter((manager) => manager.current?.[metricKey])
    .sort((a, b) => a.current[metricKey].rank - b.current[metricKey].rank), [data.managers, metricKey])

  useEffect(() => {
    setSelected((current) => {
      const valid = current.filter((id) => rankedManagers.some((manager) => manager.id === id))
      return valid.length ? valid.slice(0, 6) : rankedManagers.slice(0, 5).map((manager) => manager.id)
    })
  }, [rankedManagers])

  const shown = selected.map((id) => data.managers.find((manager) => manager.id === id)).filter(Boolean)
  const dates = data.metricDates?.[metricKey] || []
  const suggestions = query.trim() ? rankedManagers.filter((manager) => manager.name.includes(query.trim()) && !selected.includes(manager.id)).slice(0, 6) : []
  const toggle = (id) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < 6 ? [...current, id] : current)
  const changePreset = (value) => { setPreset(value); setStart(presetStart(end, value)) }

  return (
    <main className="min-h-screen px-3 pb-20 pt-20 sm:px-6 sm:pt-24 lg:px-8" dir="rtl">
      <div className="mx-auto max-w-[1380px]">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link to="/managers" className="mb-4 inline-flex items-center gap-2 text-xs text-text-muted hover:text-white"><ArrowRight size={14} /> رتبه‌بندی مدیران</Link>
            <h1 className="text-3xl text-white sm:text-4xl" style={{ fontWeight: 950 }}>تاریخچه رتبه مدیران صندوق‌ها</h1>
            <p className="mt-2 text-xs text-text-muted">رتبه ۱ بالاترین جایگاه است؛ هر خط فقط از اولین مشاهده واقعی همان مدیر شروع می‌شود.</p>
          </div>
          <div className="text-left text-xs text-text-muted">آخرین داده: <b className="text-white">{faDate(data.endDate)}</b></div>
        </div>

        <section className="rounded-2xl border border-white/[0.08] bg-[#0c131d]">
          <div className="flex flex-col gap-4 border-b border-white/[0.07] p-4 lg:flex-row lg:items-center lg:justify-between sm:p-5">
            <div className="flex flex-wrap gap-2">{Object.entries(METRICS).map(([key, item]) => <button
              key={key} onClick={() => { setMetricKey(key); setSelected([]) }}
              className={`rounded-xl px-4 py-2.5 text-xs transition ${metricKey === key ? 'bg-violet-500 text-white' : 'bg-white/[0.04] text-text-muted hover:text-white'}`}
              style={{ fontWeight: 850 }}
            >{item.tab}</button>)}</div>
            <div className="grid w-full grid-cols-2 gap-2 lg:flex lg:w-auto lg:flex-wrap lg:items-center">
              <div className="col-span-2 grid grid-cols-5 rounded-xl bg-black/20 p-1 lg:flex">{PRESETS.map(([value, label]) => <button key={value} onClick={() => changePreset(value)} className={`rounded-lg px-2 py-2 text-[0.62rem] sm:px-3 sm:text-[0.68rem] ${preset === value ? 'bg-white/10 text-white' : 'text-text-muted'}`}>{label}</button>)}</div>
              <input aria-label="تاریخ شروع" type="date" value={start} max={end} onChange={(event) => { setPreset('custom'); setStart(event.target.value) }} className="h-10 min-w-0 rounded-xl border border-white/[0.08] bg-[#111b27] px-2 text-[0.65rem] text-white sm:px-3 sm:text-xs" />
              <input aria-label="تاریخ پایان" type="date" value={end} min={start} max={todayISO()} onChange={(event) => { setPreset('custom'); setEnd(event.target.value) }} className="h-10 min-w-0 rounded-xl border border-white/[0.08] bg-[#111b27] px-2 text-[0.65rem] text-white sm:px-3 sm:text-xs" />
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div><h2 className="text-lg text-white" style={{ fontWeight: 900 }}>{metric.title}</h2><p className="mt-1 text-[0.68rem] text-text-muted">{faNum(dates.length)} تاریخ معتبر در این بازه</p></div>
              <div className="relative w-full lg:w-72">
                <label className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-black/20 px-3"><Search size={14} className="text-text-muted" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="افزودن مدیر به نمودار…" className="h-10 w-full bg-transparent text-xs text-white outline-none" /></label>
                {!!suggestions.length && <div className="absolute left-0 right-0 top-12 z-20 overflow-hidden rounded-xl border border-white/[0.1] bg-[#111b27] shadow-2xl">{suggestions.map((manager) => <button key={manager.id} onClick={() => { toggle(manager.id); setQuery('') }} className="flex w-full items-center justify-between px-3 py-2.5 text-right text-xs text-white hover:bg-white/[0.05]"><span>{manager.name}</span><span className="text-text-muted">رتبه {faNum(manager.current[metricKey].rank)}</span></button>)}</div>}
              </div>
            </div>

            <div className="mb-3 flex min-h-9 flex-wrap gap-2">{shown.map((manager, index) => <button key={manager.id} onClick={() => toggle(manager.id)} className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-black/20 px-3 py-1.5 text-[0.68rem] text-white"><i className="h-2 w-2 rounded-full" style={{ background: PALETTE[index] }} />{manager.name}<X size={12} className="text-text-muted" /></button>)}</div>

            {loading ? <div className="grid h-[520px] place-items-center text-sm text-text-muted"><span><RefreshCw className="ml-2 inline animate-spin" size={17} />در حال محاسبه…</span></div>
              : error ? <div className="grid h-72 place-items-center text-rose-300">{error}</div>
                : dates.length && shown.length ? <RankChart dates={dates} managers={shown} metricKey={metricKey} />
                  : <div className="grid h-72 place-items-center text-sm text-text-muted">برای این معیار در بازه انتخابی داده معتبری وجود ندارد.</div>}

            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/[0.06] pt-4 text-[0.66rem] leading-6 text-text-muted">
              <span>هویت صندوق و مدیر از پایگاه ثابت رصد گرفته می‌شود؛ مقدارها از داده همان تاریخ هستند.</span>
              <span>صندوق قبل از اولین مشاهده واقعی وارد رتبه‌بندی نمی‌شود.</span>
              {metricKey === 'flow' && <span>جریان پول فقط از داده روزانه ذخیره‌شده محاسبه می‌شود؛ شروع پوشش: {faDate(data.flowAvailableStart)}.</span>}
              {!!data.excludedSnapshots?.length && <span className="text-amber-200">{faNum(data.excludedSnapshots.length)} رکورد تاریخی ناسالم کنار گذاشته شده است.</span>}
            </div>
          </div>
        </section>

        {!!shown.length && <section className="mt-5 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c131d]">
          <div className="border-b border-white/[0.07] px-5 py-4"><h2 className="text-base text-white" style={{ fontWeight: 900 }}>وضعیت فعلی مدیران انتخاب‌شده</h2></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-xs"><thead className="bg-black/20 text-text-muted"><tr><th className="px-5 py-3 text-right">مدیر</th><th className="px-4 py-3">رتبه</th><th className="px-4 py-3">{metric.valueLabel}</th><th className="px-4 py-3">تاریخ داده</th></tr></thead><tbody className="divide-y divide-white/[0.05]">{shown.map((manager, index) => { const point = manager.series[metricKey]?.at(-1); return <tr key={manager.id}><td className="px-5 py-3 text-white"><i className="ml-2 inline-block h-2 w-4 rounded-full" style={{ background: PALETTE[index] }} />{manager.name}</td><td className="px-4 py-3 text-center text-white">{faNum(point?.rank)}</td><td className="px-4 py-3 text-center">{point ? metric.format(point.value) : '—'}</td><td className="px-4 py-3 text-center text-text-muted">{faDate(point?.date)}</td></tr> })}</tbody></table></div>
        </section>}
      </div>
    </main>
  )
}
