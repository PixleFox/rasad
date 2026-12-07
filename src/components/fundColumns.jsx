import { Link } from 'react-router-dom'
import { faNum, fmtSize, fmtPercent, fundPagePath, toJalali } from '../lib/fipiran'
import { ScorePill, RiskMeter, SiteLink } from './FundsTable'
import FundCapacityBadge from './FundCapacityBadge'

const nameCell = (f) => (
  <div className="flex min-w-[140px] flex-col gap-0.5">
    <div className="flex min-w-0 items-center gap-1.5">
      <Link
        to={fundPagePath(f)}
        state={{ fund: f }}
        className="min-w-0 whitespace-nowrap text-sm leading-6 text-text-primary transition-colors hover:text-neon-cyan font-dana"
        style={{ fontWeight: 900 }}
      >
        {f.name}
      </Link>
      <FundCapacityBadge fund={f} />
    </div>
    <span className="whitespace-nowrap text-xs leading-5 text-text-muted font-dana" style={{ fontWeight: 600 }}>
      {f.manager}
    </span>
    {f.stale && f.staleDate && (
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-dana" style={{ color: '#F59E0B' }}>
        <span>{toJalali(f.staleDate)}</span>
      </div>
    )}
  </div>
)

const symbolCell = (f) => {
  const symbols = [...new Set((f.marketInstruments || []).map((item) => item?.symbol).filter(Boolean))]
  const visibleSymbols = symbols.length > 1 ? symbols : (f.symbol ? [f.symbol] : [])
  return visibleSymbols.length ? (
    <div className="flex max-w-[180px] flex-wrap justify-center gap-1">
      {visibleSymbols.map((symbol) => (
        <span
          key={symbol}
          className="px-2 py-0.5 rounded text-xs font-dana text-neon-cyan whitespace-nowrap"
          style={{ fontWeight: 600, background: 'rgba(0,212,255,0.1)', border: '1px solid rgba(0,212,255,0.2)' }}
        >
          {symbol}
        </span>
      ))}
    </div>
  ) : (
    <span className="text-text-muted/40 text-xs">—</span>
  )
}

const percentCell = (value) => {
  const v = value
  if (!Number.isFinite(v)) return <span className="text-text-muted/40 text-xs">—</span>
  const color = v >= 0 ? '#00FF9D' : '#FF3B6B'
  return (
    <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 900, color, textShadow: `0 0 10px ${color}40` }}>
      {fmtPercent(v)}
    </span>
  )
}
const returnCell = (f) => Number.isFinite(f.rangeReturn)
  ? percentCell(f.rangeReturn)
  : <span className="text-text-muted/40 text-xs">—</span>
const ytmCell = (f) => percentCell(f.ytmReturn)
const declaredRateCell = (f) => (
  Number.isFinite(f.declaredRate) && f.declaredRateSource ? (
    <a href={f.declaredRateSource} target="_blank" rel="noopener noreferrer"
      onClick={(event) => event.stopPropagation()}
      title={`${f.declaredRateNote} · بررسی: ${f.declaredRateUpdatedAt}`}
      className="text-sm font-dana tabular-nums text-neon-green underline decoration-dotted underline-offset-4"
      style={{ fontWeight: 900 }}>
      {f.declaredRateNote?.startsWith('حداکثر') ? 'تا ' : ''}{fmtPercent(f.declaredRate)}
      {f.declaredRateNote?.startsWith('پیش‌بینی') && (
        <span className="block text-[.58rem] text-text-muted">
          {/پیش‌بینی[^؛]*آبان/.test(f.declaredRateNote) ? 'پیش‌بینی آبان' : 'پیش‌بینی مدیر'}
        </span>
      )}
    </a>
  ) : null
)
const dailyAverageRateCell = (f) => {
  if (f.dailyAverageRateLoading) return <span className="text-text-muted/40 text-xs animate-pulse">...</span>
  if (!Number.isFinite(f.dailyAverageRate)) return <span className="text-text-muted/40 text-xs">—</span>
  return (
    <span
      className="text-sm font-dana tabular-nums text-neon-cyan"
      style={{ fontWeight: 900 }}
      title={f.dailyAverageRateStartDate && f.dailyAverageRateEndDate
        ? `${toJalali(f.dailyAverageRateStartDate)} تا ${toJalali(f.dailyAverageRateEndDate)}`
        : undefined}
    >
      {faNum(f.dailyAverageRate.toFixed(3))}٪
    </span>
  )
}

const sizeCell = (f) => (
  <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 600 }}>
    {fmtSize(f.sizeRial)}
  </span>
)

const yearsCell = (f) => (
  <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 600 }}>
    {f.years != null ? faNum(f.years.toFixed(1)) : '—'}
  </span>
)
const scoreCell = (f) => <ScorePill score={f.rasadScore} max={f.rasadScoreMax || 100} />

const COL = {
  name: { key: 'name', label: 'نام صندوق', align: 'start', render: nameCell, exportValue: (f) => f.name },
  symbol: { key: 'symbol', label: 'نماد', render: symbolCell, exportValue: (f) => f.symbol },
  size: { key: 'size', label: 'دارایی (میلیارد تومان)', sortVal: (f) => f.sizeRial, render: sizeCell, exportValue: (f) => f.sizeRial > 0 ? Math.round(f.sizeRial / 1e10) : null },
  return: { key: 'return', label: 'بازدهی در بازه', sortVal: (f) => f.rangeReturn, render: returnCell, exportValue: (f) => f.rangeReturn },
  ytm: { key: 'ytm', label: 'بازدهی سالانه‌شده', sortVal: (f) => f.ytmReturn, render: ytmCell, exportValue: (f) => f.ytmReturn },
  declaredRate: { key: 'declaredRate', label: 'نرخ اعلامی', sortVal: (f) => f.declaredRate, render: declaredRateCell, exportValue: (f) => f.declaredRate },
  dailyAverageRate: { key: 'dailyAverageRate', label: 'میانگین نرخ روزانه (۷ روز اخیر)', sortVal: (f) => f.dailyAverageRate, render: dailyAverageRateCell, exportValue: (f) => f.dailyAverageRate },
  years: { key: 'years', label: 'سابقه', sortVal: (f) => f.years, render: yearsCell, exportValue: (f) => f.years },
  score: { key: 'score', label: 'شاخص رصد', sortVal: (f) => f.rasadScore, render: scoreCell, exportValue: (f) => f.rasadScore },
  site: { key: 'site', label: 'سایت', render: (f) => <SiteLink url={f.website} />, exportValue: (f) => f.website },
}

// درآمد ثابت: adds reserve (ذخیره صندوق)
export const fixedIncomeColumns = [
  COL.name,
  COL.symbol,
  COL.size,
  COL.return,
  COL.declaredRate,
  {
    key: 'reserve',
    label: 'ذخیره صندوق (میلیارد تومان)',
    sortVal: (f) => f.reserve,
    exportValue: (f) => f.reserve,
    render: (f) =>
      f.reserve != null ? (
        <span
          className="text-sm font-dana tabular-nums"
          style={{ fontWeight: 700, color: f.reserve >= 0 ? '#00FF9D' : '#FF3B6B' }}
        >
          {(f.reserve >= 0 ? '+' : '−') + faNum(Math.abs(Math.round(f.reserve)))}
        </span>
      ) : (
        <span className="text-text-muted/40 text-xs">—</span>
      ),
  },
  COL.score,
]

export const fixedIncomeColumnParts = COL

// غیر درآمد ثابت (سهامی و …): adds risk level + bubble
export const otherFundsColumns = [
  COL.name,
  COL.symbol,
  COL.size,
  COL.return,
  { key: 'risk', label: 'سطح ریسک دارایی', sortVal: (f) => f.risk, render: (f) => <RiskMeter value={f.risk} />, exportValue: (f) => f.risk },
  {
    key: 'bubble',
    label: 'حباب NAV بازار',
    sortVal: (f) => f.marketBubble,
    exportValue: (f) => f.marketBubble,
    render: (f) => {
      if (f.marketBubbleLoading) return <span className="text-text-muted/40 text-xs animate-pulse">...</span>
      if (f.marketBubble == null) return <span className="text-text-muted/40 text-xs">—</span>
      const v = f.marketBubble
      const positive = v > 0
      const color = Math.abs(v) < 0.1 ? '#8A94A6' : positive ? '#FF3B6B' : '#00D4FF'
      return (
        <div className="flex min-w-[90px] flex-col items-center gap-0.5" title={`آخرین معامله: ${faNum(f.marketPrice)} · NAV ابطال: ${faNum(f.marketRedemptionNav)}`}>
          <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 800, color }}>{(v >= 0 ? '+' : '') + faNum(v.toFixed(2)) + '٪'}</span>
          <span className="text-[0.58rem]" style={{ color, fontWeight: 600 }}>{Math.abs(v) < 0.1 ? 'تقریباً بدون حباب' : positive ? 'حباب مثبت' : 'تخفیف نسبت به NAV'}</span>
        </div>
      )
    },
  },
  COL.score,
]
