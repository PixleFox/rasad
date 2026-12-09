import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, RefreshCw } from 'lucide-react'
import { todayISO } from '../lib/fipiran'

const COLORS = ['#22D3EE', '#FBBF24', '#34D399', '#A78BFA', '#FB7185', '#60A5FA', '#F97316', '#E879F9', '#2DD4BF', '#F43F5E']
const PRESETS = [['6m', '۶ ماه'], ['1y', '۱ سال'], ['3y', '۳ سال'], ['all', 'کل تاریخ']]

const faNum = (value, digits = 0) => Number.isFinite(Number(value))
  ? Number(value).toLocaleString('fa-IR', { maximumFractionDigits: digits })
  : '—'
const faDate = (value) => value
  ? new Date(`${value}T12:00:00`).toLocaleDateString('fa-IR-u-ca-persian', { year: 'numeric', month: 'short', day: 'numeric' })
  : '—'

function presetStart(end, preset) {
  if (preset === 'all') return '2017-01-01'
  const result = new Date(`${end}T12:00:00`)
  result.setMonth(result.getMonth() - ({ '6m': 6, '1y': 12, '3y': 36 }[preset] || 36))
  return result.toISOString().slice(0, 10)
}

function growthMetrics(series, throughDate = null) {
  const points = (series || []).filter((point) => point.value > 0 && (!throughDate || point.date <= throughDate))
  const first = points[0]
  const last = points.at(-1)
  if (!first || !last) return { first, last, totalPct: null, annualPct: null, days: 0 }
  const days = Math.max(0, (new Date(`${last.date}T12:00:00`) - new Date(`${first.date}T12:00:00`)) / 86400000)
  const totalPct = (last.value / first.value - 1) * 100
  const annualPct = days > 0 ? (Math.pow(last.value / first.value, 365 / days) - 1) * 100 : null
  return { first, last, totalPct, annualPct, days }
}

function BenchmarkChart({ funds, selected, mode, start, end, entityNoun = 'صندوق' }) {
  const [hoverDate, setHoverDate] = useState(null)
  const [pinnedDate, setPinnedDate] = useState(null)
  const [detailSort, setDetailSort] = useState('slope')
  const [detailSortDir, setDetailSortDir] = useState('desc')
  const shown = funds.filter((fund) => selected.includes(fund.id))
  const normalized = shown.map((fund) => {
    const base = fund.series.find((point) => point.value > 0)?.value
    return {
      ...fund,
      points: fund.series.map((point) => ({
        ...point,
        chartValue: mode === 'growth' && base ? (point.value / base - 1) * 100 : point.value,
      })),
    }
  })
  const values = normalized.flatMap((fund) => fund.points.map((point) => point.chartValue)).filter(Number.isFinite)
  const width = 1240
  const height = 570
  const pad = { top: 32, right: 150, bottom: 66, left: 62 }
  const plotW = width - pad.left - pad.right
  const plotH = height - pad.top - pad.bottom
  const startMs = new Date(`${start}T12:00:00`).getTime()
  const endMs = new Date(`${end}T12:00:00`).getTime()
  const rawMin = values.length ? Math.min(...values) : 0
  const rawMax = values.length ? Math.max(...values) : 1
  const spread = Math.max(1, rawMax - rawMin)
  const minValue = mode === 'growth' ? Math.min(0, rawMin - spread * .08) : Math.max(0, rawMin - spread * .08)
  const maxValue = rawMax + spread * .1
  const x = (day) => pad.left + ((new Date(`${day}T12:00:00`).getTime() - startMs) / Math.max(1, endMs - startMs)) * plotW
  const y = (value) => pad.top + ((maxValue - value) / Math.max(1, maxValue - minValue)) * plotH
  const yTicks = Array.from({ length: 6 }, (_, index) => minValue + ((maxValue - minValue) * index / 5)).reverse()
  const xTicks = Array.from({ length: 5 }, (_, index) => new Date(startMs + ((endMs - startMs) * index / 4)).toISOString().slice(0, 10))
  const dates = [...new Set(normalized.flatMap((fund) => fund.points.map((point) => point.date)))].sort()
  const activeDate = hoverDate || pinnedDate
  const hoverRows = activeDate ? normalized.map((fund) => ({ fund, point: fund.points.find((point) => point.date === activeDate) })).filter((row) => row.point) : []
  const hoverX = activeDate ? x(activeDate) : null
  const detailRows = pinnedDate ? shown.map((fund) => {
    const metrics = growthMetrics(fund.series, pinnedDate)
    return { fund, ...metrics }
  }) : []
  const clickedSlopes = detailRows.map((row) => row.annualPct).filter(Number.isFinite)
  const clickedAverageSlope = clickedSlopes.length
    ? clickedSlopes.reduce((sum, value) => sum + value, 0) / clickedSlopes.length
    : null
  const sortedDetailRows = [...detailRows].sort((a, b) => {
    const valuesByKey = {
      name: [a.fund.symbol, b.fund.symbol],
      aum: [a.last?.value, b.last?.value],
      growth: [a.totalPct, b.totalPct],
      slope: [a.annualPct, b.annualPct],
    }
    const [aValue, bValue] = valuesByKey[detailSort]
    const aMissing = aValue === null || aValue === undefined || (typeof aValue === 'number' && !Number.isFinite(aValue))
    const bMissing = bValue === null || bValue === undefined || (typeof bValue === 'number' && !Number.isFinite(bValue))
    if (aMissing !== bMissing) return aMissing ? 1 : -1
    const result = detailSort === 'name'
      ? String(aValue).localeCompare(String(bValue), 'fa')
      : Number(aValue) - Number(bValue)
    return detailSortDir === 'asc' ? result : -result
  })
  const changeDetailSort = (key) => {
    if (detailSort === key) setDetailSortDir((current) => current === 'desc' ? 'asc' : 'desc')
    else {
      setDetailSort(key)
      setDetailSortDir(key === 'name' ? 'asc' : 'desc')
    }
  }
  const sortMark = (key) => detailSort === key ? (detailSortDir === 'desc' ? ' ↓' : ' ↑') : ''
  const endLabels = normalized.map((fund) => {
    const point = fund.points.at(-1)
    if (!point) return null
    const fundIndex = funds.findIndex((item) => item.id === fund.id)
    return { fund, point, fundIndex, pointY: y(point.chartValue), labelY: y(point.chartValue) }
  }).filter(Boolean).sort((a, b) => a.pointY - b.pointY)
  const labelGap = 19
  endLabels.forEach((label, index) => {
    if (index) label.labelY = Math.max(label.labelY, endLabels[index - 1].labelY + labelGap)
  })
  const bottomOverflow = (endLabels.at(-1)?.labelY || 0) - (height - pad.bottom)
  if (bottomOverflow > 0) endLabels.forEach((label) => { label.labelY -= bottomOverflow })
  const topOverflow = pad.top - (endLabels[0]?.labelY || pad.top)
  if (topOverflow > 0) endLabels.forEach((label) => { label.labelY += topOverflow })

  useEffect(() => {
    if (pinnedDate && !dates.includes(pinnedDate)) setPinnedDate(null)
  }, [start, end])

  const nearestDate = (event) => {
    if (!dates.length) return
    const box = event.currentTarget.getBoundingClientRect()
    const px = ((event.clientX - box.left) / box.width) * width
    const target = startMs + ((px - pad.left) / plotW) * (endMs - startMs)
    return dates.reduce((best, day) => {
      const distance = Math.abs(new Date(`${day}T12:00:00`).getTime() - target)
      return distance < best.distance ? { day, distance } : best
    }, { day: dates[0], distance: Infinity }).day
  }
  const onMove = (event) => setHoverDate(nearestDate(event))
  const onPin = (event) => {
    const day = hoverDate || nearestDate(event)
    if (day) setPinnedDate(day)
  }

  if (!values.length) return <div className="grid h-[480px] place-items-center text-sm text-text-muted">داده معتبری برای این بازه وجود ندارد.</div>

  return (
    <div>
      <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="min-w-[680px] w-full cursor-crosshair" onMouseMove={onMove} onMouseLeave={() => setHoverDate(null)} onClick={onPin} role="img" aria-label={`نمودار مقایسه رشد دارایی تحت مدیریت ${entityNoun}‌ها`}>
        {yTicks.map((tick) => <g key={tick}>
          <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="rgba(255,255,255,.075)" />
          <text x={pad.left - 10} y={y(tick) + 4} textAnchor="end" fill="#8995a8" fontSize="12">
            {mode === 'growth' ? `${tick > 0 ? '+' : ''}${faNum(tick, 0)}٪` : faNum(tick, 0)}
          </text>
        </g>)}
        {xTicks.map((day) => <text key={day} x={x(day)} y={height - 25} textAnchor="middle" fill="#7f8a9d" fontSize="11">{faDate(day)}</text>)}
        {mode === 'growth' && minValue <= 0 && maxValue >= 0 && <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,.28)" strokeDasharray="5 5" />}
        {normalized.map((fund) => {
          const fundIndex = funds.findIndex((item) => item.id === fund.id)
          const color = COLORS[fundIndex % COLORS.length]
          const segments = []
          fund.points.forEach((point) => {
            const previous = segments.at(-1)?.at(-1)
            const gap = previous ? (new Date(point.date) - new Date(previous.date)) / 86400000 : Infinity
            if (!previous || gap > 45) segments.push([point])
            else segments.at(-1).push(point)
          })
          return <g key={fund.id}>
            {segments.filter((segment) => segment.length > 1).map((segment) => <path
              key={segment[0].date}
              d={segment.map((point, index) => `${index ? 'L' : 'M'} ${x(point.date)} ${y(point.chartValue)}`).join(' ')}
              fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
            />)}
          </g>
        })}
        {endLabels.map(({ fund, point, fundIndex, pointY, labelY }) => {
          const color = COLORS[fundIndex % COLORS.length]
          const lineEndX = width - pad.right
          const labelX = lineEndX + 72
          return <g key={`end-label-${fund.id}`} pointerEvents="none">
            <line x1={x(point.date) + 4} y1={pointY} x2={lineEndX + 10} y2={labelY} stroke={color} strokeWidth="1.25" opacity="0.48" />
            <circle cx={x(point.date)} cy={pointY} r="3.5" fill={color} />
            <text x={labelX} y={labelY + 4} textAnchor="middle" fill={color} fontSize="12" fontWeight="900">{fund.symbol}</text>
          </g>
        })}
        {activeDate && <g>
          <line x1={hoverX} x2={hoverX} y1={pad.top} y2={height - pad.bottom} stroke="rgba(255,255,255,.35)" strokeDasharray="4 4" />
          {hoverRows.map(({ fund, point }) => {
            const index = funds.findIndex((item) => item.id === fund.id)
            return <circle key={fund.id} cx={hoverX} cy={y(point.chartValue)} r="5" fill="#07101d" stroke={COLORS[index]} strokeWidth="3" />
          })}
          <g transform={`translate(${Math.min(width - 185, Math.max(pad.left, hoverX - 78))}, ${pad.top + 8})`}>
            <rect width="156" height="30" rx="9" fill="#0b1521" stroke={pinnedDate === activeDate ? 'rgba(34,211,238,.7)' : 'rgba(255,255,255,.18)'} />
            <text x="78" y="19" textAnchor="middle" fill="#e7edf6" fontSize="11" fontWeight="700">{faDate(activeDate)}{pinnedDate === activeDate ? ' · انتخاب‌شده' : ''}</text>
          </g>
        </g>}
        <rect x={pad.left} y={pad.top} width={plotW} height={plotH} fill="transparent" />
      </svg>
      </div>
      {pinnedDate ? <section className="mt-4 overflow-hidden rounded-2xl border border-neon-cyan/15 bg-[#0b1521]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
          <div><h3 className="text-sm text-white" style={{ fontWeight: 900 }}>جزئیات {faDate(pinnedDate)}</h3><p className="mt-1 text-[0.65rem] text-text-muted">AUM و شیب رشد هر {entityNoun} از شروع بازه تا این تاریخ</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="ml-1 text-[0.62rem] text-text-muted">مرتب‌سازی:</span>
            {[['aum', 'دارایی'], ['growth', 'رشد کل'], ['slope', 'شیب سالانه']].map(([key, label]) => <button key={key} onClick={() => changeDetailSort(key)} className={`rounded-lg border px-2.5 py-1.5 text-[0.64rem] transition ${detailSort === key ? 'border-neon-cyan/35 bg-neon-cyan/[0.1] text-neon-cyan' : 'border-white/[0.08] text-text-muted hover:text-white'}`}>{label}{sortMark(key)}</button>)}
            <span className="rounded-lg border border-neon-cyan/20 bg-neon-cyan/[0.07] px-3 py-1.5 text-[0.68rem] text-neon-cyan">میانگین شیب: <b>{Number.isFinite(clickedAverageSlope) ? `${clickedAverageSlope > 0 ? '+' : ''}${faNum(clickedAverageSlope, 1)}٪` : '—'}</b></span>
            <button onClick={() => setPinnedDate(null)} className="rounded-lg border border-white/[0.08] px-3 py-1.5 text-[0.65rem] text-text-muted hover:text-white">بستن</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-right text-xs">
            <thead className="bg-white/[0.025] text-text-muted"><tr><th className="px-4 py-3"><button onClick={() => changeDetailSort('name')} className="hover:text-white">{entityNoun}{sortMark('name')}</button></th><th className="px-4 py-3"><button onClick={() => changeDetailSort('aum')} className="hover:text-white">AUM در این تاریخ{sortMark('aum')}</button></th><th className="px-4 py-3"><button onClick={() => changeDetailSort('growth')} className="hover:text-white">رشد از شروع بازه{sortMark('growth')}</button></th><th className="px-4 py-3"><button onClick={() => changeDetailSort('slope')} className="hover:text-white">میانگین شیب رشد سالانه{sortMark('slope')}</button></th><th className="px-4 py-3">اولین داده مبنا</th></tr></thead>
            <tbody className="divide-y divide-white/[0.05]">{sortedDetailRows.map((row) => {
              const index = funds.findIndex((fund) => fund.id === row.fund.id)
              return <tr key={row.fund.id} className="hover:bg-white/[0.025]">
                <td className="px-4 py-3 text-white" style={{ fontWeight: 900 }}><span className="ml-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: COLORS[index] }} />{row.fund.symbol}</td>
                <td className="px-4 py-3 tabular-nums text-white">{row.last ? `${faNum(row.last.value, 0)} میلیارد تومان` : '—'}</td>
                <td className={`px-4 py-3 tabular-nums ${row.totalPct >= 0 ? 'text-neon-green' : 'text-rose-300'}`}>{Number.isFinite(row.totalPct) ? `${row.totalPct > 0 ? '+' : ''}${faNum(row.totalPct, 1)}٪` : '—'}</td>
                <td className={`px-4 py-3 tabular-nums ${row.annualPct >= 0 ? 'text-neon-cyan' : 'text-rose-300'}`} style={{ fontWeight: 900 }}>{Number.isFinite(row.annualPct) ? `${row.annualPct > 0 ? '+' : ''}${faNum(row.annualPct, 1)}٪` : '—'}</td>
                <td className="px-4 py-3 text-text-muted">{faDate(row.first?.date)}</td>
              </tr>
            })}</tbody>
          </table>
        </div>
      </section> : <p className="mt-3 rounded-xl border border-dashed border-white/[0.08] bg-white/[0.02] px-3 py-2.5 text-center text-[0.68rem] text-text-muted">ماوس را روی نمودار حرکت دهید و روی تاریخ موردنظر کلیک کنید؛ ریز هر {funds.length} {entityNoun} اینجا نمایش داده می‌شود.</p>}
    </div>
  )
}

export default function Benchmark({ variant = 'fund' }) {
  const isManager = variant === 'manager'
  const entityNoun = isManager ? 'شرکت' : 'صندوق'
  const endpoint = isManager ? '/api/funds/manager-aum-benchmark-history' : '/api/funds/aum-benchmark-history'
  const today = todayISO()
  const [preset, setPreset] = useState('3y')
  const [start, setStart] = useState(() => presetStart(today, '3y'))
  const [end, setEnd] = useState(today)
  const [mode, setMode] = useState('aum')
  const [data, setData] = useState({ funds: [], dates: [] })
  const [selected, setSelected] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    const timeout = setTimeout(() => { setError('دریافت تاریخچه بیش از حد طول کشید؛ بازه کوتاه‌تری انتخاب کنید.'); setLoading(false); controller.abort() }, 20000)
    fetch(`${endpoint}?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&maxPoints=${isManager ? 160 : 240}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('داده تاریخی در دسترس نیست.')))
      .then((payload) => {
        setData(payload)
        setSelected((current) => current.length ? current.filter((id) => payload.funds.some((fund) => fund.id === id)) : payload.funds.map((fund) => fund.id))
      })
      .catch((reason) => { if (reason.name !== 'AbortError') setError(reason.message || 'خطا در دریافت داده') })
      .finally(() => { clearTimeout(timeout); if (!controller.signal.aborted) setLoading(false) })
    return () => { clearTimeout(timeout); controller.abort() }
  }, [start, end, endpoint])

  const metricsById = useMemo(() => Object.fromEntries(data.funds.map((fund) => [fund.id, growthMetrics(fund.series)])), [data.funds])
  const selectedAnnualSlopes = selected.map((id) => metricsById[id]?.annualPct).filter(Number.isFinite)
  const averageAnnualSlope = selectedAnnualSlopes.length
    ? selectedAnnualSlopes.reduce((sum, value) => sum + value, 0) / selectedAnnualSlopes.length
    : null

  const changePreset = (value) => {
    setPreset(value)
    setStart(value === 'all' && data.availableStart ? data.availableStart : presetStart(end, value))
  }
  const toggle = (id) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])

  return (
    <main className="min-h-screen px-3 pb-20 pt-20 sm:px-6 sm:pt-24 lg:px-8" dir="rtl">
      <div className="mx-auto max-w-[1480px]">
        <header className="mb-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-neon-cyan" style={{ fontWeight: 850 }}>BenchMark</p>
            <a href={isManager ? '/benchmark' : '/benchmark/managers'} className="rounded-xl border border-neon-cyan/20 bg-neon-cyan/[0.06] px-3 py-2 text-[0.68rem] text-neon-cyan transition hover:bg-neon-cyan/[0.12] hover:text-white">{isManager ? 'مقایسه صندوق‌ها' : 'مقایسه شرکت‌ها'}</a>
          </div>
          <h1 className="text-3xl text-white sm:text-4xl" style={{ fontWeight: 950 }}>مقایسه رشد AUM {entityNoun}‌ها</h1>
          <p className="mt-2 text-sm text-text-muted">مقایسه شیب رشد دارایی تحت مدیریت {entityNoun}‌ها در بازه انتخابی</p>
        </header>

        <section className="overflow-hidden rounded-3xl border border-neon-cyan/15 bg-[#0a121d]/90 shadow-[0_24px_80px_rgba(0,0,0,.28)]">
          <div className="flex flex-col gap-4 border-b border-white/[0.07] p-4 lg:flex-row lg:items-end lg:justify-between sm:p-5">
            <div>
              <div className="mb-2 flex items-center gap-2 text-xs text-text-muted"><CalendarDays size={15} />بازه نمودار</div>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                <label className="text-[0.65rem] text-text-muted">از تاریخ<input type="date" value={start} max={end} onChange={(event) => { setPreset('custom'); setStart(event.target.value) }} className="mt-1 block h-11 w-full rounded-xl border border-white/[0.1] bg-[#111b27] px-3 text-xs text-white outline-none focus:border-neon-cyan/50 sm:w-40" /></label>
                <label className="text-[0.65rem] text-text-muted">تا تاریخ<input type="date" value={end} min={start} max={today} onChange={(event) => { setPreset('custom'); setEnd(event.target.value) }} className="mt-1 block h-11 w-full rounded-xl border border-white/[0.1] bg-[#111b27] px-3 text-xs text-white outline-none focus:border-neon-cyan/50 sm:w-40" /></label>
              </div>
            </div>
            <div className="flex flex-col gap-3 lg:items-end">
              <div className="flex flex-wrap gap-1 rounded-xl bg-black/20 p-1">{PRESETS.map(([value, label]) => <button key={value} onClick={() => changePreset(value)} className={`rounded-lg px-3 py-2 text-xs transition ${preset === value ? 'bg-neon-cyan/15 text-neon-cyan' : 'text-text-muted hover:text-white'}`} style={{ fontWeight: 800 }}>{label}</button>)}</div>
              <div className="flex gap-1 rounded-xl bg-black/20 p-1">
                <button onClick={() => setMode('growth')} className={`rounded-lg px-4 py-2 text-xs ${mode === 'growth' ? 'bg-violet-500 text-white' : 'text-text-muted'}`} style={{ fontWeight: 850 }}>رشد نسبت به شروع</button>
                <button onClick={() => setMode('aum')} className={`rounded-lg px-4 py-2 text-xs ${mode === 'aum' ? 'bg-violet-500 text-white' : 'text-text-muted'}`} style={{ fontWeight: 850 }}>AUM میلیارد تومان</button>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-neon-cyan/20 bg-neon-cyan/[0.06] p-4"><span className="text-[0.68rem] text-text-muted">میانگین شیب رشد سالانه</span><strong className="mt-2 block text-2xl text-neon-cyan tabular-nums">{Number.isFinite(averageAnnualSlope) ? `${averageAnnualSlope > 0 ? '+' : ''}${faNum(averageAnnualSlope, 1)}٪` : '—'}</strong><small className="mt-1 block text-[0.6rem] text-text-muted">میانگین ساده CAGR {entityNoun}‌های فعال</small></div>
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4"><span className="text-[0.68rem] text-text-muted">تعداد {entityNoun} فعال</span><strong className="mt-2 block text-2xl text-white tabular-nums">{faNum(selected.length)}</strong><small className="mt-1 block text-[0.6rem] text-text-muted">میانگین فقط از خط‌های روشن محاسبه می‌شود</small></div>
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4"><span className="text-[0.68rem] text-text-muted">بازه محاسبه</span><strong className="mt-2 block text-base text-white">{faDate(start)} تا {faDate(end)}</strong><small className="mt-1 block text-[0.6rem] text-text-muted">تغییر تقویم، شیب‌ها را دوباره محاسبه می‌کند</small></div>
            </div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm text-white" style={{ fontWeight: 900 }}>{entityNoun}‌های نمودار</h2>
              <div className="flex gap-2 text-[0.65rem]">
                <button onClick={() => setSelected(data.funds.map((fund) => fund.id))} className="text-neon-cyan hover:text-white">نمایش همه</button>
                <span className="text-white/15">|</span>
                <button onClick={() => setSelected([])} className="text-text-muted hover:text-white">مخفی کردن همه</button>
              </div>
            </div>
            <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{data.funds.map((fund, index) => {
              const active = selected.includes(fund.id)
              const metrics = metricsById[fund.id]
              return <button key={fund.id} type="button" aria-pressed={active} onClick={() => toggle(fund.id)} className={`min-w-0 rounded-xl border px-3 py-2.5 text-right transition ${active ? 'bg-white/[0.055] text-white shadow-[0_0_22px_rgba(0,0,0,.18)]' : 'border-white/[0.06] bg-transparent text-text-muted opacity-45 hover:opacity-75'}`} style={{ borderColor: active ? `${COLORS[index]}66` : undefined }}>
                <span className="flex items-center justify-between gap-2 text-xs" style={{ fontWeight: 900 }}>
                  <span className="flex min-w-0 items-center gap-2"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLORS[index] }} /><span className="truncate">{fund.symbol}</span></span>
                  <i className={`h-4 w-7 rounded-full border p-0.5 transition ${active ? 'border-white/20' : 'border-white/10'}`}><span className={`block h-2.5 w-2.5 rounded-full transition ${active ? 'translate-x-0 bg-white' : '-translate-x-3 bg-white/30'}`} /></i>
                </span>
                <span className="mt-1 block text-[0.62rem] tabular-nums" style={{ color: active ? COLORS[index] : undefined }}>
                  {fund.current?.value ? `AUM: ${faNum(fund.current.value, 0)} میلیارد` : 'AUM: —'}
                </span>
                <span className="mt-0.5 block text-[0.62rem] tabular-nums" style={{ color: active ? COLORS[index] : undefined }}>
                  شیب سالانه: {Number.isFinite(metrics?.annualPct) ? `${metrics.annualPct > 0 ? '+' : ''}${faNum(metrics.annualPct, 1)}٪` : '—'}
                </span>
              </button>
            })}</div>

            <div className="rounded-2xl border border-white/[0.06] bg-black/15 p-2 sm:p-4">
              {loading ? <div className="grid h-[520px] place-items-center text-sm text-text-muted"><span><RefreshCw className="ml-2 inline animate-spin" size={17} />در حال دریافت تاریخچه AUM…</span></div>
                : error ? <div className="grid h-[420px] place-items-center text-sm text-rose-300">{error}</div>
                  : <BenchmarkChart funds={data.funds} selected={selected} mode={mode} start={start} end={end} entityNoun={entityNoun} />}
            </div>

            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[0.68rem] leading-6 text-text-muted">
              <span>مبنای نمودار رشد، اولین AUM معتبر هر {entityNoun} در بازه انتخابی است.</span>
              <span>شیب سالانه با فرمول CAGR از اولین تا آخرین AUM معتبر بازه محاسبه می‌شود.</span>
              <span>هر خط فقط از اولین مشاهده واقعی آن {entityNoun} شروع می‌شود.</span>
              <span>آخرین داده: <b className="text-white">{faDate(data.endDate)}</b></span>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
