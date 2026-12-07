import { useMemo, useState, useEffect, useRef } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Download, LoaderCircle } from 'lucide-react'
import FundsTable from '../components/FundsTable'
import RangePicker from '../components/RangePicker'
import {
  fetchRangeReturns, fetchFundCompare, computeManagers, faNum, fmtPercent,
  todayISO, monthsBeforeISO, FUND_TYPES, toJalali,
  comparableGroupKey, cashflowKindLabel, fundIdentityKey,
  estimateFundFlowRial, fetchEtfMarketRangeReturn,
} from '../lib/fipiran'
import { exportManagerReport } from '../lib/managerPdf'
import { managerIdentity } from '../lib/managerIdentity.js'
import { filterManagerFunds } from '../lib/managerFundFilter'

// ── helpers ──────────────────────────────────────────────────────────────────
const validISODate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value || '') &&
  !Number.isNaN(new Date(`${value}T00:00:00`).getTime())

function rankByComparableGroup(funds, getValue) {
  const groups = new Map()
  funds
    .filter((f) => getValue(f) != null)
    .forEach((fund) => {
      const key = comparableGroupKey(fund)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(fund)
    })

  const map = new Map()
  groups.forEach((group) => {
    group
      .sort((a, b) => getValue(b) - getValue(a))
      .forEach((fund, index) => map.set(fundIdentityKey(fund), {
        rank: index + 1,
        total: group.length,
      }))
  })
  return map
}

function fundFlowRial(fund) {
  return estimateFundFlowRial(fund)
}

const validReturn = (value) => Number.isFinite(value) && Math.abs(value) < 10000
const fundAumRial = (fund) => fund.sizeRial > 0 ? fund.sizeRial : null
const fundFlowBT = (fund) => {
  const flow = fundFlowRial(fund)
  return Number.isFinite(flow) ? flow / 1e10 : null
}
const fundFlowPct = (fund) => {
  const flow = fundFlowBT(fund)
  const aum = fund.sizeRial > 0 ? fund.sizeRial / 1e10 : null
  const startAum = Number.isFinite(aum) && Number.isFinite(flow) ? aum - flow : null
  return Number.isFinite(startAum) && startAum > 0.1 ? (flow / startAum) * 100 : null
}

function weightedReturnByGroup(funds) {
  const groups = new Map()
  funds.forEach((fund) => {
    if (!validReturn(fund.rangeReturn)) return
    const weight = fundAumRial(fund)
    if (!Number.isFinite(weight) || weight <= 0) return
    const key = comparableGroupKey(fund)
    const current = groups.get(key) || { weighted: 0, weight: 0 }
    current.weighted += fund.rangeReturn * weight
    current.weight += weight
    groups.set(key, current)
  })
  return new Map([...groups.entries()].map(([key, value]) => [key, value.weight > 0 ? value.weighted / value.weight : null]))
}

function PdfMetric({ label, value, accent = '#00D4FF' }) {
  return (
    <div className="rounded-lg border border-cyan-300/20 bg-white/[0.045] p-4 shadow-[0_0_32px_rgba(0,212,255,0.14)]">
      <div className="text-xs font-bold text-cyan-100/80">{label}</div>
      <div className="mt-2 text-2xl font-black tabular-nums" style={{ color: accent }}>{value}</div>
    </div>
  )
}

function PdfValue({ children, tone = 'neutral' }) {
  const palette = {
    positive: { color: '#00FF9D', glow: 'rgba(0,255,157,0.55)' },
    negative: { color: '#FF3B6B', glow: 'rgba(255,59,107,0.48)' },
    strong: { color: '#00D4FF', glow: 'rgba(0,212,255,0.55)' },
    warning: { color: '#FFD84D', glow: 'rgba(255,216,77,0.5)' },
    neutral: { color: '#EAF2FF', glow: 'rgba(234,242,255,0.25)' },
  }
  const selected = palette[tone] || palette.neutral
  return (
    <span
      className="inline-block whitespace-nowrap text-[13px] font-black leading-none tabular-nums"
      style={{ color: selected.color, textShadow: `0 0 12px ${selected.glow}` }}
    >
      {children}
    </span>
  )
}

const rankTone = (rank, total) => {
  if (!Number.isFinite(rank) || !Number.isFinite(total)) return 'neutral'
  if (rank <= 3) return 'warning'
  if (rank <= Math.ceil(total * 0.2)) return 'positive'
  return 'neutral'
}

const signedNumber = (value, suffix = '') => {
  if (!Number.isFinite(value)) return '-'
  const sign = value > 0 ? '+' : value < 0 ? '-' : ''
  return `${sign}${faNum(Math.abs(value))}${suffix}`
}

function PdfTable({ columns, rows }) {
  return (
    <div className="overflow-hidden rounded-xl border border-cyan-300/20 bg-[#07101d]/80 shadow-[0_0_40px_rgba(0,212,255,0.12)]">
      <table className="w-full border-collapse text-right text-[12px]">
        <thead>
          <tr className="text-cyan-50" style={{ background: 'linear-gradient(90deg, rgba(124,58,237,0.32), rgba(0,212,255,0.28), rgba(0,255,157,0.18))' }}>
            {columns.map((column) => (
              <th key={column.key} className={`px-3 py-2.5 font-black ${column.align === 'center' ? 'text-center' : 'text-right'}`}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={fundIdentityKey(row) || row.regNo || index} className="border-t border-cyan-200/10 odd:bg-cyan-300/[0.045] even:bg-violet-300/[0.025]">
              {columns.map((column) => (
                <td key={column.key} className={`px-3 py-2.5 text-slate-100 ${column.align === 'center' ? 'text-center' : 'text-right'}`}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function chunkRows(rows, size = 10) {
  const chunks = []
  for (let index = 0; index < rows.length; index += size) chunks.push(rows.slice(index, index + size))
  return chunks.length ? chunks : [[]]
}

function PdfPage({ children, title, subject, pageNumber, totalPages, cover = false }) {
  return (
    <section
      data-manager-pdf-page
      className="relative flex h-[792px] flex-col overflow-hidden px-10 py-8 text-white"
      style={{
        letterSpacing: 0,
        backgroundColor: '#050914',
        backgroundImage: 'radial-gradient(circle at 8% 12%, rgba(124,58,237,0.28), transparent 30%), radial-gradient(circle at 88% 18%, rgba(0,212,255,0.22), transparent 28%), radial-gradient(circle at 55% 95%, rgba(0,255,157,0.16), transparent 30%)',
      }}
    >
      <div className="absolute inset-x-0 top-0 h-2 bg-gradient-to-l from-[#00D4FF] via-[#00FF9D] to-[#7C3AED]" />
      {!cover && (
        <header className="mb-5 flex h-14 shrink-0 items-center justify-between border-b border-cyan-300/20 pb-4">
          <div>
            <div className="text-[11px] font-black text-cyan-100">سایت رصد</div>
            <div className="mt-1 text-[12px] font-bold text-cyan-100/70">{subject}</div>
          </div>
          <div className="text-left">
            <div className="text-lg font-black text-slate-100">{title}</div>
            <div className="mt-1 text-[11px] font-bold text-neon-green">ra100.ir</div>
          </div>
        </header>
      )}
      <div className={cover ? 'min-h-0 flex-1 pb-14' : 'min-h-0 flex-1'}>{children}</div>
      {cover ? (
        <footer className="absolute inset-x-10 bottom-8 flex items-center justify-between border-t border-cyan-300/20 pt-4 text-[11px] font-bold text-cyan-100/75">
          <span>ra100.ir</span>
          <span>صفحه {faNum(pageNumber)} از {faNum(totalPages)}</span>
        </footer>
      ) : (
        <footer className="mt-5 flex shrink-0 items-center justify-between border-t border-cyan-300/20 pt-3 text-[11px] font-bold text-cyan-100/75">
          <span>ra100.ir</span>
          <span>صفحه {faNum(pageNumber)} از {faNum(totalPages)}</span>
        </footer>
      )}
    </section>
  )
}

function ManagerPdfReport({ mgrRow, summary, fundRows, aumRank, rankMonth, rankQuarter, peerWeightedReturns, managerRanks, startLabel, endLabel, quarterStartLabel, quarterEndLabel }) {
  const aumPages = chunkRows(fundRows, 10)
  const returnPages = chunkRows(fundRows, 10)
  const flowRows = [...fundRows].sort((a, b) => (fundFlowBT(b) ?? -Infinity) - (fundFlowBT(a) ?? -Infinity))
  const flowPages = chunkRows(flowRows, 10)
  const totalPages = 2 + aumPages.length + returnPages.length + flowPages.length
  const subject = `گزارش عملکرد صندوق های ${mgrRow.core}`
  const aumColumns = [
    { key: 'name', label: 'صندوق', render: (f) => <span className="font-bold">{f.name}</span> },
    { key: 'symbol', label: 'نماد', align: 'center', render: (f) => f.symbol || '-' },
    { key: 'rank', label: 'رتبه AUM', render: (f) => {
      const d = aumRank.get(fundIdentityKey(f))
      return d ? <PdfValue tone={rankTone(d.rank, d.total)}>{faNum(d.rank)} از {faNum(d.total)}</PdfValue> : '-'
    } },
    { key: 'aum', label: 'دارایی', render: (f) => f.sizeRial > 0 ? <PdfValue tone="strong">{faNum(Math.round(f.sizeRial / 1e10))} میلیارد تومان</PdfValue> : '-' },
  ]
  const returnColumns = [
    { key: 'name', label: 'صندوق', render: (f) => <span className="font-bold">{f.name}</span> },
    { key: 'symbol', label: 'نماد', align: 'center', render: (f) => f.symbol || '-' },
    { key: 'rank', label: 'رتبه بازه', render: (f) => {
      const d = rankMonth.get(fundIdentityKey(f))
      return d ? <PdfValue tone={rankTone(d.rank, d.total)}>{faNum(d.rank)} از {faNum(d.total)}</PdfValue> : '-'
    } },
    { key: 'ret', label: 'بازده بازه', render: (f) => {
      const mf = f
      return validReturn(mf?.rangeReturn) ? <PdfValue tone={mf.rangeReturn >= 0 ? 'positive' : 'negative'}>{fmtPercent(mf.rangeReturn)}</PdfValue> : '-'
    } },
    { key: 'peer', label: 'میانگین بازدهی وزنی صندوق های مشابه', render: (f) => {
      const avg = peerWeightedReturns.get(comparableGroupKey(f))
      return validReturn(avg) ? <PdfValue tone={avg >= 0 ? 'positive' : 'negative'}>{fmtPercent(avg)}</PdfValue> : '-'
    } },
    { key: 'quarter', label: 'رتبه سه ماهه', render: (f) => {
      const d = rankQuarter.get(fundIdentityKey(f))
      return d ? <PdfValue tone={rankTone(d.rank, d.total)}>{faNum(d.rank)} از {faNum(d.total)}</PdfValue> : '-'
    } },
  ]
  const flowColumns = [
    { key: 'name', label: 'صندوق', render: (f) => <span className="font-bold">{f.name}</span> },
    { key: 'symbol', label: 'نماد', align: 'center', render: (f) => f.symbol || '-' },
    { key: 'flow', label: 'برآورد خالص ورود و خروج پول', render: (f) => {
      const flow = fundFlowBT(f)
      return Number.isFinite(flow) ? <PdfValue tone={flow >= 0 ? 'positive' : 'negative'}>{signedNumber(Math.round(flow), ' میلیارد تومان')}</PdfValue> : '-'
    } },
    { key: 'flowPct', label: 'درصد جریان پول', render: (f) => {
      const pct = fundFlowPct(f)
      return Number.isFinite(pct) ? <PdfValue tone={pct >= 0 ? 'positive' : 'negative'}>{signedNumber(Number(pct.toFixed(1)), '٪')}</PdfValue> : '-'
    } },
  ]

  return (
    <div className="fixed -left-[12000px] top-0 z-[-1] w-[1120px] font-dana" dir="rtl" aria-hidden="true">
      <PdfPage cover title={subject} subject={subject} pageNumber={1} totalPages={totalPages}>
        <div className="flex h-full flex-col justify-between">
          <div className="flex items-center justify-between">
            <img src="/assets/Logo.svg" alt="" className="h-14 w-auto" />
            <div className="flex flex-col items-end gap-1">
              <div className="text-sm font-black text-neon-cyan" style={{ textShadow: '0 0 18px rgba(0,212,255,0.65)' }}>سایت رصد</div>
              <div className="text-xs font-bold text-neon-green">ra100.ir</div>
            </div>
          </div>
          <div>
            <div className="mb-6 text-sm font-black text-neon-green" style={{ textShadow: '0 0 18px rgba(0,255,157,0.55)' }}>گزارش مدیریتی رصد</div>
            <h1 className="max-w-4xl text-6xl font-black leading-[1.25]">گزارش عملکرد صندوق های {mgrRow.core}</h1>
            <p className="mt-6 text-2xl font-bold text-cyan-100">از {startLabel} تا {endLabel}</p>
          </div>
          <div className="grid grid-cols-4 gap-4">
            <PdfMetric label="تعداد صندوق" value={faNum(summary.fundCount)} />
            <PdfMetric label="مجموع دارایی" value={`${faNum(summary.aumTBT.toFixed(1))} هزار میلیارد تومان`} accent="#00FF9D" />
            <PdfMetric label="برآورد خالص ورود و خروج پول" value={signedNumber(Math.round(summary.flowBT), ' میلیارد تومان')} accent={summary.flowBT >= 0 ? '#00FF9D' : '#FF3B6B'} />
            <PdfMetric label="بازه گزارش" value={`${startLabel} تا ${endLabel}`} accent="#FBBF24" />
          </div>
        </div>
      </PdfPage>

      {aumPages.map((rows, index) => (
        <PdfPage key={`aum-${index}`} title="رتبه بندی بر اساس دارایی تحت مدیریت" subject={subject} pageNumber={index + 2} totalPages={totalPages}>
          <div className="mb-5 flex items-end justify-between">
            <div>
              <h2 className="mb-2 text-3xl font-black">رتبه بندی بر اساس دارایی تحت مدیریت</h2>
              <p className="text-sm text-slate-400">رتبه ها در گروه مشابه هر صندوق محاسبه شده اند؛ صندوق های تقسیم سودی و جمع شونده جدا مقایسه می شوند.</p>
            </div>
          </div>
          <PdfTable columns={aumColumns} rows={rows} />
        </PdfPage>
      ))}

      {returnPages.map((rows, index) => (
        <PdfPage key={`returns-${index}`} title="رتبه بندی بازدهی در بازه" subject={subject} pageNumber={index + 2 + aumPages.length} totalPages={totalPages}>
          <div className="mb-5 flex items-end justify-between">
            <div>
              <h2 className="mb-2 text-3xl font-black">رتبه بندی بازدهی در بازه</h2>
              <p className="text-sm text-slate-400">رتبه بازه ای: {startLabel} تا {endLabel} · رتبه سه ماهه: {quarterStartLabel} تا {quarterEndLabel}</p>
            </div>
          </div>
          <PdfTable columns={returnColumns} rows={rows} />
        </PdfPage>
      ))}

      {flowPages.map((rows, index) => (
        <PdfPage key={`flows-${index}`} title="ورود و خروج پول" subject={subject} pageNumber={index + 2 + aumPages.length + returnPages.length} totalPages={totalPages}>
          <div className="mb-5 flex items-end justify-between">
            <div>
              <h2 className="mb-2 text-3xl font-black">برآورد خالص ورود و خروج پول صندوق ها</h2>
              <p className="text-sm text-slate-400">مقادیر به میلیارد تومان است و بر اساس تغییر واحدهای سرمایه گذاری در بازه گزارش محاسبه می شود.</p>
            </div>
          </div>
          <PdfTable columns={flowColumns} rows={rows} />
        </PdfPage>
      ))}

      <PdfPage title="وضعیت رتبه در میان کل نهادهای مالی" subject={subject} pageNumber={totalPages} totalPages={totalPages}>
        <div className="flex h-full flex-col justify-between">
          <div>
            <h2 className="mb-2 text-3xl font-black">وضعیت رتبه در میان کل نهادهای مالی</h2>
            <p className="text-sm text-slate-400">این نما رتبه کل نهاد را بر اساس دارایی تحت مدیریت نشان می دهد و تغییر رتبه را نسبت به بازه قبلی هم اندازه با همین گزارش مقایسه می کند.</p>
          </div>
          <div className="grid grid-cols-3 gap-5">
            <PdfMetric label="رتبه فعلی AUM بین نهادها" value={managerRanks?.rank ? `${faNum(managerRanks.rank)} از ${faNum(managerRanks.total)}` : '-'} accent="#FBBF24" />
            <PdfMetric label="رتبه در آغاز بازه" value={managerRanks?.priorRank ? faNum(managerRanks.priorRank) : '-'} />
            <PdfMetric
              label="تغییر رتبه"
              value={Number.isFinite(managerRanks?.rankChange) ? signedNumber(managerRanks.rankChange) : '-'}
              accent={(managerRanks?.rankChange ?? 0) >= 0 ? '#00FF9D' : '#FF3B6B'}
            />
            <PdfMetric label="دارایی تحت مدیریت" value={`${faNum(summary.aumTBT.toFixed(1))} هزار میلیارد تومان`} accent="#00D4FF" />
            <PdfMetric label="برآورد خالص ورود و خروج پول" value={signedNumber(Math.round(summary.flowBT), ' میلیارد تومان')} accent={summary.flowBT >= 0 ? '#00FF9D' : '#FF3B6B'} />
            <PdfMetric label="درصد ورود و خروج پول" value={Number.isFinite(managerRanks?.flowPct) ? signedNumber(Number(managerRanks.flowPct.toFixed(1)), '٪') : '-'} accent={(managerRanks?.flowPct ?? 0) >= 0 ? '#00FF9D' : '#FF3B6B'} />
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-5 text-sm leading-8 text-slate-300">
            رتبه مثبت یعنی جایگاه نهاد نسبت به دوره قبل بهتر شده است. برای تصمیم مدیریتی، این نما باید همراه با جدول های AUM، بازدهی و جریان پول خوانده شود.
          </div>
        </div>
      </PdfPage>
    </div>
  )
}

// ── cells ─────────────────────────────────────────────────────────────────────
function FlowCell({ value }) {
  if (!Number.isFinite(value)) return <span className="text-text-muted/40 text-xs">—</span>
  if (value === 0) return <span className="text-text-muted text-xs">بدون ورود/خروج</span>
  const color = value > 0 ? '#00FF9D' : value < 0 ? '#FF3B6B' : '#8A94A6'
  const arrow = value > 0 ? '▲' : value < 0 ? '▼' : ''
  return (
    <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 700, color }}>
      {arrow} {faNum(Math.abs(Math.round(value)))}
    </span>
  )
}

function RetCell({ value }) {
  if (!Number.isFinite(value)) return <span className="text-text-muted/40 text-xs">—</span>
  const color = value > 0 ? '#00FF9D' : value < 0 ? '#FF3B6B' : '#8A94A6'
  return <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 700, color }}>{faNum(value.toFixed(1))}٪</span>
}

function RankCell({ rank, total }) {
  if (rank == null) return <span className="text-text-muted/40 text-xs">—</span>
  const color = rank <= 3 ? '#FFD700' : rank <= Math.ceil(total * 0.2) ? '#00FF9D' : '#8A94A6'
  return (
    <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 700, color }}>
      {faNum(rank)}{' '}
      <span className="text-xs text-text-muted">از {faNum(total)}</span>
    </span>
  )
}

// ── section title ─────────────────────────────────────────────────────────────
function SectionTitle({ children }) {
  return (
    <h2 className="text-right text-text-primary font-dana mb-3" style={{ fontWeight: 900, fontSize: 16 }}>
      {children}
    </h2>
  )
}

// ── stat card ─────────────────────────────────────────────────────────────────
function StatCard({ label, value, color = '#7C3AED' }) {
  return (
    <div className="flex flex-col gap-0.5 px-4 py-3 rounded-xl border border-white/10 bg-white/5">
      <span className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>{label}</span>
      <span className="text-xl font-dana tabular-nums" style={{ fontWeight: 900, color }}>{value}</span>
    </div>
  )
}

// ── page ─────────────────────────────────────────────────────────────────────
export default function ManagerDashboard() {
  const { managerId } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const excludeMarketMaking = searchParams.get('excludeMarketMaking') === '1'
  const core = decodeURIComponent(managerId)
  const requestedEnd = searchParams.get('end')
  const initialEnd = validISODate(requestedEnd) ? requestedEnd : todayISO()
  const requestedStart = searchParams.get('start')
  const initialStart = validISODate(requestedStart) && requestedStart <= initialEnd
    ? requestedStart
    : monthsBeforeISO(initialEnd, 1)

  const [loading, setLoading] = useState(true)
  const [error, setError]   = useState(null)
  const [rawRangeFunds, setRawRangeFunds] = useState([])
  const [rawPriorFunds, setRawPriorFunds] = useState([])
  const [rawQuarterFunds, setRawQuarterFunds] = useState([])
  const [startISO, setStartISOState] = useState(initialStart)
  const [endISO, setEndISOState] = useState(initialEnd)
  const [startDate, setStartDate] = useState(null)
  const [endDate, setEndDate] = useState(null)
  const [quarterStartDate, setQuarterStartDate] = useState(null)
  const [quarterEndDate, setQuarterEndDate] = useState(null)
  const [settledRange, setSettledRange] = useState(null)
  const [pdfBusy, setPdfBusy] = useState(false)
  const pdfReportRef = useRef(null)
  const requestedRange = `${core}/${startISO}/${endISO}`
  const rangePending = settledRange !== null && settledRange !== requestedRange
  const rangeFunds = useMemo(() => filterManagerFunds(rawRangeFunds, excludeMarketMaking), [rawRangeFunds, excludeMarketMaking])
  const quarterFunds = useMemo(() => filterManagerFunds(rawQuarterFunds, excludeMarketMaking), [rawQuarterFunds, excludeMarketMaking])
  const { mgrRow, managerRanks } = useMemo(() => {
    const managers = computeManagers(rangeFunds, endDate || endISO)
    const prior = computeManagers(filterManagerFunds(rawPriorFunds, excludeMarketMaking), startDate || startISO)
    const id = managerIdentity(core).canonicalKey
    const rank = managers.findIndex((manager) => manager.id === id)
    const priorRank = prior.findIndex((manager) => manager.id === id)
    const manager = managers[rank] || null
    const startAum = manager?.funds.reduce((sum, fund) => sum + (fund.sizeStartRial || 0), 0) || 0
    const netFlow = manager?.funds.reduce((sum, fund) => {
      const flow = estimateFundFlowRial(fund)
      return sum + (Number.isFinite(flow) ? flow : 0)
    }, 0) || 0
    return {
      mgrRow: manager,
      managerRanks: {
        rank: rank < 0 ? null : rank + 1,
        total: managers.length,
        priorRank: priorRank < 0 ? null : priorRank + 1,
        rankChange: rank < 0 || priorRank < 0 ? null : priorRank - rank,
        flowPct: startAum > 0 ? netFlow / startAum * 100 : null,
      },
    }
  }, [rangeFunds, rawPriorFunds, excludeMarketMaking, core, startDate, endDate, startISO, endISO])

  const updateDates = (start, end) => setSearchParams((params) => {
    params.set('start', start)
    params.set('end', end)
    return params
  }, { replace: true })

  const setStartISO = (value) => {
    setStartISOState(value)
    updateDates(value, endISO)
  }

  const setEndISO = (value) => {
    setEndISOState(value)
    updateDates(startISO, value)
  }

  useEffect(() => {
    let cancelled = false
    const quarterStart = monthsBeforeISO(endISO, 3)
    if (!settledRange) setLoading(true)
    setError(null)
    Promise.all([
      fetchRangeReturns(startISO, endISO, { storedOnly: true, reuseLive: true }),
      fetchRangeReturns(quarterStart, endISO, { storedOnly: true, reuseLive: true }),
      fetchFundCompare(startISO, { storedOnly: true, reuseLive: true }),
    ])
      .then(async ([rangeRes, quarterRes, priorRes]) => {
        if (cancelled) return
        // Render the stored comparison immediately; optional per-fund market
        // enrichment must not block the dashboard or a date change.
        setRawRangeFunds(rangeRes.funds)
        setRawPriorFunds(priorRes.funds)
        setRawQuarterFunds(quarterRes.funds)
        setStartDate(rangeRes.startDate)
        setEndDate(rangeRes.endDate)
        setQuarterStartDate(quarterRes.startDate)
        setQuarterEndDate(quarterRes.endDate)
        setSettledRange(requestedRange)
        setLoading(false)
        const found = computeManagers(rangeRes.funds, rangeRes.endDate).find((m) => m.id === managerIdentity(core).canonicalKey)
        if (!found) return
        const correctedFunds = await Promise.all(found.funds.map(async (fund) => {
          if (!fund.isETF || !fund.insCode || !(fund.sizeStartRial > 0) || !(fund.sizeRial > 0)) return fund
          try {
            const market = await fetchEtfMarketRangeReturn(fund, startISO, endISO)
            return market?.rangeReturn == null ? fund : {
              ...fund,
              flowRangeReturn: market.rangeReturn,
              flowSource: 'market',
            }
          } catch {
            return fund
          }
        }))
        if (cancelled) return
        const corrections = new Map(correctedFunds.map((fund) => [fundIdentityKey(fund), fund]))
        setRawRangeFunds(rangeRes.funds.map((fund) => corrections.get(fundIdentityKey(fund)) || fund))
      })
      .catch((e) => {
        if (!cancelled) setError(e.message || 'خطا در دریافت داده')
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [core, startISO, endISO])

  // ── table 1: status ──────────────────────────────────────────────────────
  const statusCols = [
    {
      key: 'name', label: 'نام صندوق', align: 'start',
      render: (f) => (
        <div className="flex flex-col min-w-[180px]">
          <span className="text-text-primary text-sm font-dana" style={{ fontWeight: 800 }}>{f.name}</span>
          <span className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>{FUND_TYPES[f.type] ?? 'سایر'}</span>
          {f.symbol && (
            <span className="text-[0.6rem] text-neon-cyan font-dana" style={{ fontWeight: 700 }}>
              نماد: {f.symbol}
            </span>
          )}
          {f.stale && f.staleDate && <span className="text-[0.58rem] text-amber-300">داده {toJalali(f.staleDate)}</span>}
        </div>
      ),
    },
    {
      key: 'aum', label: 'دارایی خالص (میلیارد تومان)', sortVal: (f) => f.sizeRial,
      render: (f) => (
        <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 700 }}>
          {f.sizeRial > 0 ? faNum(Math.round(f.sizeRial / 1e10)) : '—'}
        </span>
      ),
      exportValue: (f) => (f.sizeRial > 0 ? Math.round(f.sizeRial / 1e10) : null),
    },
    {
      key: 'flow', label: 'برآورد خالص ورود و خروج پول (میلیارد تومان)',
      sortVal: (f) => fundFlowBT(f),
      render: (f) => {
        const flow = fundFlowRial(f)
        const v = Number.isFinite(flow) ? Math.round(flow / 1e10) : null
        return <FlowCell value={v} />
      },
      exportValue: (f) => {
        const flow = fundFlowRial(f)
        return Number.isFinite(flow) ? Math.round(flow / 1e10) : null
      },
    },
  ]

  // ── table 2: rankings ────────────────────────────────────────────────────
  const { rankMonth, rankQuarter, aumRank, peerWeightedReturns } = useMemo(() => ({
    rankMonth: rankByComparableGroup(rangeFunds, (f) => validReturn(f.rangeReturn) ? f.rangeReturn : null),
    rankQuarter: rankByComparableGroup(quarterFunds, (f) => validReturn(f.rangeReturn) ? f.rangeReturn : null),
    aumRank: rankByComparableGroup(rangeFunds, (f) => {
      const value = fundAumRial(f)
      return Number.isFinite(value) && value > 0 ? value : null
    }),
    peerWeightedReturns: weightedReturnByGroup(rangeFunds),
  }), [rangeFunds, quarterFunds])

  const rankCols = [
    {
      key: 'name', label: 'نام صندوق', align: 'start',
      render: (f) => (
        <div className="flex flex-col min-w-[180px]">
          <span className="text-text-primary text-sm font-dana" style={{ fontWeight: 800 }}>{f.name}</span>
          <span className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>{FUND_TYPES[f.type] ?? 'سایر'}</span>
          <span className="text-[0.6rem] text-text-muted/80 font-dana" style={{ fontWeight: 700 }}>{cashflowKindLabel(f)}</span>
          {f.symbol && <span className="text-[0.6rem] text-neon-cyan font-dana" style={{ fontWeight: 700 }}>نماد: {f.symbol}</span>}
          {f.stale && f.staleDate && <span className="text-[0.58rem] text-amber-300">داده {toJalali(f.staleDate)}</span>}
        </div>
      ),
    },
    {
      key: 'peerAvg', label: 'میانگین بازدهی وزنی صندوق های مشابه',
      sortVal: (f) => peerWeightedReturns.get(comparableGroupKey(f)),
      render: (f) => <RetCell value={peerWeightedReturns.get(comparableGroupKey(f))} />,
    },
    {
      key: 'rankM', label: 'رتبه در بازه',
      sortVal: (f) => rankMonth.get(fundIdentityKey(f))?.rank ?? 9999,
      render: (f) => { const d = rankMonth.get(fundIdentityKey(f)); return d ? <RankCell rank={d.rank} total={d.total} /> : <span className="text-text-muted/40 text-xs">—</span> },
    },
    {
      key: 'retM', label: 'بازده در بازه (%)',
      sortVal: (f) => { const mf = rangeFunds.find((x) => fundIdentityKey(x) === fundIdentityKey(f)); return mf?.rangeReturn ?? -Infinity },
      render: (f) => { const mf = rangeFunds.find((x) => fundIdentityKey(x) === fundIdentityKey(f)); return <RetCell value={mf?.rangeReturn} /> },
    },
    {
      key: 'rankQ', label: 'رتبه سه‌ماهه',
      sortVal: (f) => rankQuarter.get(fundIdentityKey(f))?.rank ?? 9999,
      render: (f) => { const d = rankQuarter.get(fundIdentityKey(f)); return d ? <RankCell rank={d.rank} total={d.total} /> : <span className="text-text-muted/40 text-xs">—</span> },
    },
    {
      key: 'retQ', label: 'بازده سه‌ماهه (%)',
      sortVal: (f) => { const qf = quarterFunds.find((x) => fundIdentityKey(x) === fundIdentityKey(f)); return qf?.rangeReturn ?? -Infinity },
      render: (f) => { const qf = quarterFunds.find((x) => fundIdentityKey(x) === fundIdentityKey(f)); return <RetCell value={qf?.rangeReturn} /> },
    },
  ]

  const aumRankCols = [
    {
      key: 'name', label: 'نام صندوق', align: 'start',
      render: (f) => (
        <div className="flex flex-col min-w-[180px]">
          <span className="text-text-primary text-sm font-dana" style={{ fontWeight: 800 }}>{f.name}</span>
          {f.symbol && <span className="text-[0.6rem] text-neon-cyan font-dana" style={{ fontWeight: 700 }}>نماد: {f.symbol}</span>}
        </div>
      ),
    },
    {
      key: 'aumRank', label: 'رتبه AUM در گروه مشابه',
      sortVal: (f) => aumRank.get(fundIdentityKey(f))?.rank ?? 9999,
      render: (f) => { const d = aumRank.get(fundIdentityKey(f)); return d ? <RankCell rank={d.rank} total={d.total} /> : <span className="text-text-muted/40 text-xs">—</span> },
    },
    {
      key: 'aum', label: 'دارایی خالص (میلیارد تومان)',
      sortVal: (f) => f.sizeRial,
      render: (f) => (
        <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 700 }}>
          {f.sizeRial > 0 ? faNum(Math.round(f.sizeRial / 1e10)) : '—'}
        </span>
      ),
    },
  ]

  // ── summary ──────────────────────────────────────────────────────────────
  const summary = useMemo(() => {
    if (!mgrRow) return null
    const funds = mgrRow.funds
    const totalAumRial = funds.reduce((s, f) => s + (f.sizeRial || 0), 0)
    const totalFlowRial = funds.reduce((s, f) => {
      const flow = estimateFundFlowRial(f)
      return s + (Number.isFinite(flow) ? flow : 0)
    }, 0)
    return {
      fundCount: funds.length,
      aumBT: totalAumRial / 1e10,
      aumTBT: totalAumRial / 1e13,
      flowBT: totalFlowRial / 1e10,
    }
  }, [mgrRow])

  const exportPdf = async () => {
    if (!pdfReportRef.current || pdfBusy) return
    setPdfBusy(true)
    try {
      await exportManagerReport(pdfReportRef.current, mgrRow.core)
    } finally {
      setPdfBusy(false)
    }
  }

  // ── render ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <span className="text-text-muted font-dana text-lg animate-pulse" style={{ fontWeight: 700 }}>در حال بارگذاری...</span>
      </div>
    )
  }
  if (!mgrRow && (error || !rawRangeFunds.length || !excludeMarketMaking)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <span className="text-red-400 font-dana text-lg">{error ?? 'مدیر یافت نشد'}</span>
        <button onClick={() => navigate('/managers')} className="text-neon-violet underline font-dana">بازگشت به لیست مدیران</button>
      </div>
    )
  }

  const fundRows = [...(mgrRow?.funds || [])].sort((a, b) => (b.sizeRial ?? 0) - (a.sizeRial ?? 0))

  return (
    <div className="max-w-6xl mx-auto px-4 py-10 space-y-10" dir="rtl">
      {/* back */}
      <button
        onClick={() => navigate(`/managers?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}${excludeMarketMaking ? '&excludeMarketMaking=1' : ''}`)}
        className="flex items-center gap-2 text-text-muted hover:text-text-primary transition-colors font-dana text-sm"
        style={{ fontWeight: 700 }}
      >
        ← بازگشت به لیست مدیران
      </button>

      {/* header */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
        <div className="flex items-center gap-3 mb-1">
          <span className="px-3 py-1 rounded-full text-xs font-dana" style={{ background: 'rgba(124,58,237,0.15)', color: '#7C3AED', fontWeight: 800 }}>
            داشبورد مدیر
          </span>
        </div>
        <h1 className="text-3xl font-dana text-text-primary" style={{ fontWeight: 900 }}>
          {mgrRow?.name || managerIdentity(core).displayName || core}
        </h1>
        <p className="text-text-muted text-sm font-dana mt-1" style={{ fontWeight: 600 }}>
          وضعیت و عملکرد صندوق‌های تحت مدیریت از {toJalali(startDate || startISO)} تا {toJalali(endDate || endISO)}
        </p>
      </motion.div>

      <label className="flex w-fit cursor-pointer items-center gap-3 rounded-xl border border-neon-violet/30 bg-neon-violet/5 px-4 py-3 text-sm text-text-primary">
        <input type="checkbox" checked={excludeMarketMaking} className="h-4 w-4 accent-violet-500" onChange={(event) => {
          const checked = event.target.checked
          setSearchParams((params) => {
            if (checked) params.set('excludeMarketMaking', '1')
            else params.delete('excludeMarketMaking')
            return params
          }, { replace: true })
        }} />
        <span>حذف صندوق‌های بازارگردانی</span>
      </label>
      {rangePending && <p role="status" className="text-sm text-neon-cyan">در حال اعمال بازهٔ جدید؛ اطلاعات فعلی مربوط به بازهٔ قبلی است…</p>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {!mgrRow && excludeMarketMaking && <p className="text-sm text-text-muted">این مدیر در بازهٔ انتخابی صندوقی غیر از بازارگردانی ندارد.</p>}

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.03 }}
        className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/5 p-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-sm text-text-primary font-dana" style={{ fontWeight: 800 }}>بازه محاسبات داشبورد</div>
          <div className="mt-1 text-xs text-text-muted font-dana" style={{ fontWeight: 600 }}>
            داده‌ها بر اساس بازه {toJalali(startDate || startISO)} تا {toJalali(endDate || endISO)} محاسبه شده‌اند.
          </div>
        </div>
        <RangePicker startISO={startISO} endISO={endISO} onStart={setStartISO} onEnd={setEndISO} />
      </motion.div>

      {/* summary cards */}
      {summary && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.05 }}
          className="flex flex-wrap gap-3">
          <StatCard label="تعداد صندوق‌ها" value={faNum(summary.fundCount)} />
          <StatCard label="مجموع دارایی (هزار میلیارد تومان)" value={faNum(summary.aumTBT.toFixed(1))} color="#00D4FF" />
          <StatCard
            label="خالص جریان نقدی (میلیارد تومان)"
            value={(summary.flowBT >= 0 ? '▲ ' : '▼ ') + faNum(Math.abs(Math.round(summary.flowBT)))}
            color={summary.flowBT >= 0 ? '#00FF9D' : '#FF3B6B'}
          />
          <button
            type="button"
            onClick={exportPdf}
            disabled={pdfBusy}
            className="inline-flex items-center gap-2 rounded-xl border border-neon-green/35 bg-neon-green/10 px-5 py-3 text-sm font-dana text-neon-green transition-colors hover:border-neon-green/60 hover:bg-neon-green/15 disabled:opacity-60"
            style={{ fontWeight: 900 }}
          >
            {pdfBusy ? <LoaderCircle size={18} className="animate-spin" /> : <Download size={18} />}
            {pdfBusy ? 'در حال ساخت PDF' : 'خروجی PDF مدیریتی'}
          </button>
        </motion.div>
      )}

      {/* table 1 */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.1 }}>
        <SectionTitle>وضعیت ابزارهای مدیریت دارایی {mgrRow?.core || core}:</SectionTitle>
        <FundsTable
          columns={statusCols}
          rows={fundRows}
          defaultSortKey="aum"
          minWidth={540}
          loading={false}
          goodSortKeys={['aum']}
          rowKey={(f) => fundIdentityKey(f)}
          emptyText="صندوقی یافت نشد"
        />
        <p className="text-left text-text-muted text-xs font-dana mt-2" style={{ fontWeight: 600 }}>
          اعداد به میلیارد تومان می‌باشد.
        </p>

        {/* table 1 totals */}
        {summary && (
          <div className="flex flex-wrap gap-4 mt-4 p-4 rounded-xl border border-white/10 bg-white/5">
            <div className="flex flex-col gap-0.5">
              <span className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>جمع کل دارایی‌ها</span>
              <span className="text-text-primary text-base font-dana tabular-nums" style={{ fontWeight: 900 }}>
                {faNum(Math.round(summary.aumBT))} <span className="text-xs text-text-muted">میلیارد تومان</span>
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>جمع خالص جریان نقدی</span>
              <span className="text-base font-dana tabular-nums" style={{ fontWeight: 900, color: summary.flowBT >= 0 ? '#00FF9D' : '#FF3B6B' }}>
                {summary.flowBT >= 0 ? '▲' : '▼'} {faNum(Math.abs(Math.round(summary.flowBT)))} <span className="text-xs text-text-muted">میلیارد تومان</span>
              </span>
            </div>
          </div>
        )}
      </motion.div>

      {/* AUM ranking table */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.13 }}>
        <SectionTitle>رتبه بندی بر اساس دارایی تحت مدیریت</SectionTitle>
        <FundsTable
          columns={aumRankCols}
          rows={fundRows}
          defaultSortKey="aumRank"
          defaultSortDir="asc"
          minWidth={620}
          loading={false}
          goodSortKeys={['aum']}
          rowKey={(f) => fundIdentityKey(f)}
          emptyText="داده رتبه دارایی در دسترس نیست"
        />
      </motion.div>

      {/* table 2 */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.15 }}>
        <SectionTitle>رتبه بندی بازدهی در بازه</SectionTitle>
        <FundsTable
          columns={rankCols}
          rows={fundRows}
          defaultSortKey="rankM"
          defaultSortDir="asc"
          minWidth={760}
          loading={false}
          goodSortKeys={['retM', 'retQ']}
          rowKey={(f) => fundIdentityKey(f)}
          emptyText="داده رتبه‌بندی در دسترس نیست"
        />
        <p className="text-left text-text-muted text-xs font-dana mt-2" style={{ fontWeight: 600 }}>
          منبع بازدهی‌ها: فیپیران · رتبه‌ها در گروه مشابه هر صندوق محاسبه می‌شود · صندوق‌های تقسیم سودی و جمع شونده جدا مقایسه می‌شوند · رتبه بازه‌ای از {toJalali(startDate || startISO)} تا {toJalali(endDate || endISO)} · رتبه سه‌ماهه از {toJalali(quarterStartDate || monthsBeforeISO(endISO, 3))} تا {toJalali(quarterEndDate || endISO)}
        </p>
      </motion.div>
      {summary && (
        <div ref={pdfReportRef}>
          <ManagerPdfReport
            mgrRow={mgrRow}
            summary={summary}
            fundRows={fundRows}
            aumRank={aumRank}
            rankMonth={rankMonth}
            rankQuarter={rankQuarter}
            peerWeightedReturns={peerWeightedReturns}
            managerRanks={managerRanks}
            startLabel={toJalali(startDate || startISO)}
            endLabel={toJalali(endDate || endISO)}
            quarterStartLabel={toJalali(quarterStartDate || monthsBeforeISO(endISO, 3))}
            quarterEndLabel={toJalali(quarterEndDate || endISO)}
          />
        </div>
      )}
    </div>
  )
}
