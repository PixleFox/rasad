import { useMemo, useState } from 'react'
import { holderFlowSeries } from '../lib/fundHolders'

const dateFormat = new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const amountFormat = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 })
const colors = { buy: '#6ee7b7', sell: '#fda4af', net: '#67e8f9' }
const DAY = 86400000

export default function FundHolderFlowChart({ rows, start, end }) {
  const [weekly, setWeekly] = useState(true)
  const [active, setActive] = useState(null)
  const points = useMemo(() => holderFlowSeries(rows, weekly), [rows, weekly])
  const point = points.find((item) => item.time === active) || points.at(-1)
  const minTime = Math.min(Date.parse(start), points[0]?.time ?? Infinity)
  const maxTime = Date.parse(end)
  const left = 74, right = 890, top = 16, bottom = 224
  const step = weekly ? DAY * 7 : DAY
  const span = Math.max(step, maxTime - minTime + step)
  const x = (time) => left + (time - minTime + step / 2) * (right - left) / span
  const extent = Math.max(1, ...points.flatMap((item) => [item.buy, -item.sell]))
  const max = Math.ceil(extent / (10 ** Math.floor(Math.log10(extent)))) * 10 ** Math.floor(Math.log10(extent))
  const y = (value) => top + (max - value) * (bottom - top) / (max * 2)
  const bar = Math.max(1, Math.min(18, step * (right - left) / span * 0.6))
  const line = points.map((item) => `${x(item.time)},${y(item.net)}`).join(' ')

  return <div className="mt-5 border-t border-white/10 pt-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-bold">روند ورود و خروج پول دارنده</h3>
      <label className="flex items-center gap-2 text-sm">نمای نمودار
        <select className="rounded-lg border border-white/15 bg-[#101c30] px-2 py-1 text-white" value={weekly ? 'week' : 'day'} onChange={(event) => { setWeekly(event.target.value === 'week'); setActive(null) }}>
          <option value="week">هفتگی</option>
          <option value="day">روزانه</option>
        </select>
      </label>
    </div>
    {!points.length ? <p className="mt-3 text-sm text-slate-300">در این بازه و نوع صندوق، خرید یا فروش قابل ارزش‌گذاری پیدا نشد.</p> : <>
      <div className="mt-3 flex flex-wrap gap-4 text-xs">
        <span style={{ color: colors.buy }}>■ ورود پول از خرید</span>
        <span style={{ color: colors.sell }}>■ خروج پول از فروش</span>
        <span style={{ color: colors.net }}>● خالص پول</span>
        <span className="text-slate-300">میلیارد تومان</span>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox="0 0 910 254" className="mt-2 w-full min-w-[560px]" role="group" aria-label="نمودار خرید، فروش و خالص پول دارنده">
          {[-max, -max / 2, 0, max / 2, max].map((tick) => <g key={tick}>
            <line x1={left} x2={right} y1={y(tick)} y2={y(tick)} stroke={tick ? '#334155' : '#94a3b8'} strokeDasharray={tick ? '3 5' : undefined} />
            <text x={left - 10} y={y(tick) + 4} fill="#cbd5e1" fontSize="11" textAnchor="end" direction="ltr">{amountFormat.format(tick)}</text>
          </g>)}
          {[0, 0.25, 0.5, 0.75, 1].map((position) => <text key={position} x={left + position * (right - left)} y={bottom + 20} fill="#cbd5e1" fontSize="11" textAnchor="middle">
            {dateFormat.format(minTime + position * (maxTime - minTime))}
          </text>)}
          {points.map((item) => <g key={item.time} opacity={point.time === item.time ? 1 : 0.76}>
            <rect x={x(item.time) - bar / 2} y={y(item.buy)} width={bar} height={y(0) - y(item.buy)} fill={colors.buy} />
            <rect x={x(item.time) - bar / 2} y={y(0)} width={bar} height={y(item.sell) - y(0)} fill={colors.sell} />
          </g>)}
          <polyline points={line} fill="none" stroke={colors.net} strokeWidth="2" pointerEvents="none" />
          {points.map((item) => <g key={item.time}>
            <circle cx={x(item.time)} cy={y(item.net)} r={point.time === item.time ? 4 : 2} fill={colors.net} />
            <rect x={x(item.time) - bar / 2} y={top} width={bar} height={bottom - top} fill="transparent" tabIndex={0}
              aria-label={`${dateFormat.format(item.time)}، خرید ${amountFormat.format(item.buy)}، فروش ${amountFormat.format(-item.sell)}، خالص ${amountFormat.format(item.net)} میلیارد تومان`}
              onMouseEnter={() => setActive(item.time)} onFocus={() => setActive(item.time)} />
          </g>)}
        </svg>
      </div>
      <p className="text-sm text-slate-300">
        {weekly ? 'هفته از ' : ''}{dateFormat.format(point.time)} · خرید {amountFormat.format(point.buy)} · فروش {amountFormat.format(-point.sell)} · خالص {amountFormat.format(point.net)} میلیارد تومان
      </p>
      <p className="mt-2 text-xs text-slate-400">نمودار فقط تغییراتی را جمع می‌کند که مبلغشان قابل برآورد است.</p>
    </>}
  </div>
}
