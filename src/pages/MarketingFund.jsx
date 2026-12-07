import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { Activity, ArrowDownLeft, ArrowUpRight, BarChart3, Building2, CalendarRange, CircleDollarSign, Info, Megaphone, ShieldCheck, Target, TrendingUp, Users } from 'lucide-react'
import { motion } from 'framer-motion'
import DatePickerNS from 'react-multi-date-picker'
import persianNS from 'react-date-object/calendars/persian'
import persianFaNS from 'react-date-object/locales/persian_fa'
import {
  FUND_TYPES, faNum, fetchFundList, fetchTsetmcFundDetails, fmtPercent, fmtSize,
  dateToISO, fundIdentityKey, fundPagePath, fundSlugMatches, monthsBeforeISO, todayISO, toJalali,
} from '../lib/fipiran'
import { useLiveFundRefresh } from '../hooks/useLiveFundRefresh'

const DatePicker = DatePickerNS?.default ?? DatePickerNS
const persian = persianNS?.default ?? persianNS
const persian_fa = persianFaNS?.default ?? persianFaNS

const ok = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
const num = (value) => ok(value) ? Number(value) : null
const signed = (value, suffix = '') => ok(value) ? `${Number(value) > 0 ? '+' : ''}${faNum(Number(value), { maximumFractionDigits: 1 })}${suffix}` : '—'
const median = (values) => {
  const rows = values.filter(ok).map(Number).sort((a, b) => a - b)
  if (!rows.length) return null
  const half = Math.floor(rows.length / 2)
  return rows.length % 2 ? rows[half] : (rows[half - 1] + rows[half]) / 2
}
const percentile = (value, values) => {
  const rows = values.filter(ok).map(Number)
  if (!ok(value) || !rows.length) return null
  return Math.round(rows.filter((item) => item <= Number(value)).length / rows.length * 100)
}
const dateFromDEven = (value) => {
  const text = String(value || '')
  return /^\d{8}$/.test(text) ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}` : null
}

function Card({ label, value, hint, tone = 'cyan', icon: Icon }) {
  const colors = tone === 'green' ? ['#45F5A5', 'rgba(69,245,165,.12)'] : tone === 'red' ? ['#FF6B8F', 'rgba(255,107,143,.11)'] : tone === 'violet' ? ['#B69CFF', 'rgba(182,156,255,.12)'] : ['#59E4FF', 'rgba(89,228,255,.11)']
  return <div className="rounded-2xl border border-white/8 bg-[#091321]/90 p-4 shadow-[0_16px_42px_rgba(0,0,0,.18)]">
    <div className="flex items-center justify-between gap-3"><span className="text-[.68rem] text-text-muted font-dana" style={{ fontWeight: 800 }}>{label}</span>{Icon && <span className="grid h-8 w-8 place-items-center rounded-xl" style={{ color: colors[0], background: colors[1] }}><Icon size={16} /></span>}</div>
    <p className="mt-3 text-xl text-white tabular-nums font-dana sm:text-2xl" style={{ fontWeight: 950 }}>{value}</p>
    <p className="mt-1 min-h-5 text-[.62rem] leading-5 text-text-muted">{hint}</p>
  </div>
}

function Section({ eyebrow, title, description, children, aside }) {
  return <section className="mb-6 overflow-hidden rounded-[1.7rem] border border-white/8 bg-[#08111e]/92 shadow-[0_20px_65px_rgba(0,0,0,.22)]">
    <div className="flex flex-col gap-3 border-b border-white/7 px-4 py-5 sm:flex-row sm:items-end sm:justify-between sm:px-6">
      <div><p className="text-[.64rem] text-neon-cyan font-dana" style={{ fontWeight: 900 }}>{eyebrow}</p><h2 className="mt-1 text-xl text-white font-dana sm:text-2xl" style={{ fontWeight: 950 }}>{title}</h2><p className="mt-2 max-w-3xl text-xs leading-6 text-text-muted">{description}</p></div>{aside}
    </div>
    <div className="p-4 sm:p-6">{children}</div>
  </section>
}

function MiniBars({ rows, valueKey, targetId, formatter = signed }) {
  const max = Math.max(...rows.map((row) => Math.abs(Number(row[valueKey]) || 0)), 1)
  return <div className="space-y-3">{rows.map((row) => {
    const value = num(row[valueKey])
    const selected = row.id === targetId
    return <div key={row.id} className={`grid grid-cols-[minmax(5.5rem,8rem)_1fr_4.7rem] items-center gap-2 rounded-xl px-2 py-2 ${selected ? 'bg-neon-cyan/[.07]' : ''}`}>
      <span className={`truncate text-xs ${selected ? 'text-white' : 'text-text-muted'}`} style={{ fontWeight: selected ? 900 : 700 }}>{row.symbol || row.name}</span>
      <div className="h-2.5 overflow-hidden rounded-full bg-white/[.055]"><div className="h-full rounded-full transition-all" style={{ width: `${value === null ? 0 : Math.max(3, Math.abs(value) / max * 100)}%`, background: value !== null && value < 0 ? '#FF6B8F' : selected ? '#59E4FF' : '#45F5A5' }} /></div>
      <strong dir="ltr" className={`text-left text-[.68rem] tabular-nums ${value !== null && value < 0 ? 'text-[#FF6B8F]' : selected ? 'text-neon-cyan' : 'text-[#45F5A5]'}`}>{formatter(value)}</strong>
    </div>
  })}</div>
}

function HistoryChart({ rows, valueKey, title, color, formatter = faNum, signedSeries = false, secondaryValueKey, primaryLabel = 'خریدار', secondaryLabel = 'فروشنده', secondaryColor = '#FF6B8F', historyLimit = 120, initialRange = 'recent' }) {
  const allData = useMemo(() => {
    const normalized = rows.map((row) => ({ date: row.date || dateFromDEven(row.dEven), value: Number(row[valueKey]), secondary: secondaryValueKey ? Number(row[secondaryValueKey]) : null }))
    .filter((row) => row.date && Number.isFinite(row.value) && (signedSeries || row.value >= 0) && (!secondaryValueKey || Number.isFinite(row.secondary)))
    .sort((a, b) => a.date.localeCompare(b.date))
    return historyLimit ? normalized.slice(-historyLimit) : normalized
  }, [rows, valueKey, signedSeries, secondaryValueKey, historyLimit])
  const [range, setRange] = useState({ start: '', end: '' })
  const [hovered, setHovered] = useState(null)
  useEffect(() => {
    if (!allData.length || range.start) return
    setRange({ start: initialRange === 'all' ? allData[0].date : allData[Math.max(0, allData.length - 60)].date, end: allData[allData.length - 1].date })
  }, [allData, range.start, initialRange])
  const data = allData.filter((row) => (!range.start || row.date >= range.start) && (!range.end || row.date <= range.end))
  if (allData.length < 2) return <Empty text={`داده تاریخی کافی برای ${title} در دسترس نیست.`} />
  if (data.length < 2) return <div className="rounded-3xl border border-white/7 bg-[#060f1b] p-5"><ChartRange title={title} color={color} range={range} setRange={setRange} allData={allData} /><Empty text="در بازه انتخاب‌شده حداقل دو روز معاملاتی لازم است." /></div>
  const width = 900
  const height = 300
  const padX = 28
  const padY = 30
  const chartValues = data.flatMap((row) => secondaryValueKey ? [row.value, row.secondary] : [row.value])
  const min = Math.min(...chartValues)
  const max = Math.max(...chartValues)
  const valueSpan = Math.max(max - min, 1)
  const points = data.map((row, index) => {
    const x = padX + index * ((width - padX * 2) / (data.length - 1))
    const y = padY + (max - row.value) / valueSpan * (height - padY * 2)
    return { ...row, x, y }
  })
  const last = data[data.length - 1]
  const average = data.reduce((sum, row) => sum + row.value, 0) / data.length
  const secondaryAverage = secondaryValueKey ? data.reduce((sum, row) => sum + row.secondary, 0) / data.length : null
  const n = data.length
  const sumX = (n - 1) * n / 2
  const sumXX = (n - 1) * n * (2 * n - 1) / 6
  const sumY = data.reduce((sum, row) => sum + row.value, 0)
  const sumXY = data.reduce((sum, row, index) => sum + index * row.value, 0)
  const slope = (n * sumXY - sumX * sumY) / Math.max(n * sumXX - sumX * sumX, 1)
  const intercept = (sumY - slope * sumX) / n
  const trendStart = intercept
  const trendEnd = intercept + slope * (n - 1)
  const yFor = (value) => padY + (max - value) / valueSpan * (height - padY * 2)
  const trendPct = trendStart ? (trendEnd / trendStart - 1) * 100 : 0
  return <div className="rounded-3xl border border-white/7 bg-[#060f1b] p-4 sm:p-6">
    <ChartRange title={title} color={color} range={range} setRange={setRange} allData={allData} />
    <div className={`mb-4 grid gap-2 ${secondaryValueKey ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
      <div className="rounded-xl bg-white/[.035] px-3 py-2"><span className="block text-[.58rem] text-text-muted">میانگین {secondaryValueKey ? primaryLabel : 'بازه'}</span><strong className="mt-1 block text-sm text-white tabular-nums">{formatter(Math.round(average))}</strong></div>
      {secondaryValueKey && <div className="rounded-xl bg-white/[.035] px-3 py-2"><span className="block text-[.58rem] text-text-muted">میانگین {secondaryLabel}</span><strong className="mt-1 block text-sm tabular-nums" style={{ color: secondaryColor }}>{formatter(Math.round(secondaryAverage))}</strong></div>}
      <div className="rounded-xl bg-white/[.035] px-3 py-2"><span className="block text-[.58rem] text-text-muted">آخرین {secondaryValueKey ? primaryLabel : 'مقدار'}</span><strong className="mt-1 block text-sm tabular-nums" style={{ color }}>{formatter(last.value)}</strong></div>
      {secondaryValueKey && <div className="rounded-xl bg-white/[.035] px-3 py-2"><span className="block text-[.58rem] text-text-muted">آخرین {secondaryLabel}</span><strong className="mt-1 block text-sm tabular-nums" style={{ color: secondaryColor }}>{formatter(last.secondary)}</strong></div>}
      {!secondaryValueKey &&
      <div className="rounded-xl bg-white/[.035] px-3 py-2"><span className="block text-[.58rem] text-text-muted">روند بازه</span><strong className={`mt-1 block text-sm tabular-nums ${trendPct >= 0 ? 'text-[#45F5A5]' : 'text-[#FF6B8F]'}`}>{trendPct >= 0 ? '↗' : '↘'} {signed(trendPct, '٪')}</strong></div>
      }
    </div>
    <div className="relative" onMouseLeave={() => setHovered(null)}>
      {hovered && <div className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-xl border border-white/12 bg-[#101a28] px-3 py-2 text-center shadow-2xl" style={{ left: `${hovered.x / width * 100}%`, top: `${hovered.y / height * 100}%` }}><strong className="block whitespace-nowrap text-xs tabular-nums" style={{ color }}>{secondaryValueKey ? `${primaryLabel}: ${formatter(hovered.value)}` : formatter(hovered.value)}</strong>{secondaryValueKey && <strong className="mt-1 block whitespace-nowrap text-xs tabular-nums" style={{ color: secondaryColor }}>{secondaryLabel}: {formatter(hovered.secondary)}</strong>}<span className="mt-1 block whitespace-nowrap text-[.58rem] text-text-muted">{toJalali(hovered.date)}</span></div>}
    <svg viewBox={`0 0 ${width} ${height}`} className="h-64 w-full overflow-visible sm:h-80" preserveAspectRatio="none" role="img" aria-label={`نمودار ${title}`}>
      {[0, .25, .5, .75, 1].map((ratio) => <line key={ratio} x1={padX} x2={width - padX} y1={padY + ratio * (height - padY * 2)} y2={padY + ratio * (height - padY * 2)} stroke="rgba(255,255,255,.07)" strokeWidth="1" />)}
      <polyline points={points.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {secondaryValueKey && <polyline points={points.map((point) => `${point.x},${yFor(point.secondary)}`).join(' ')} fill="none" stroke={secondaryColor} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
      {signedSeries && min < 0 && max > 0 && <line x1={padX} x2={width - padX} y1={yFor(0)} y2={yFor(0)} stroke="rgba(255,255,255,.35)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
      <line x1={padX} y1={yFor(trendStart)} x2={width - padX} y2={yFor(trendEnd)} stroke="rgba(255,255,255,.6)" strokeWidth="2" strokeDasharray="9 8" vectorEffect="non-scaling-stroke" />
      {points.map((point, index) => <g key={point.date} onMouseEnter={() => setHovered(point)} onClick={() => setHovered(point)} className="cursor-crosshair"><circle cx={point.x} cy={point.y} r="12" fill="transparent" /><circle cx={point.x} cy={point.y} r={index === points.length - 1 ? 5 : 2.8} fill={signedSeries && point.value < 0 ? '#FF6B8F' : color} />{secondaryValueKey && <circle cx={point.x} cy={yFor(point.secondary)} r={index === points.length - 1 ? 5 : 2.8} fill={secondaryColor} />}</g>)}
    </svg>
    </div>
    <div dir="ltr" className="mt-1 flex items-center justify-between text-[.6rem] text-text-muted"><span dir="rtl">{toJalali(data[0].date)}</span><span dir="rtl">{secondaryValueKey ? <><b style={{ color }}>{primaryLabel}</b> / <b style={{ color: secondaryColor }}>{secondaryLabel}</b></> : 'خط‌چین: خط روند'}</span><span dir="rtl">{toJalali(last.date)}</span></div>
  </div>
}

function ChartRange({ title, color, range, setRange, allData }) {
  return <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h3 className="text-lg text-white font-dana sm:text-xl" style={{ fontWeight: 950 }}>{title}</h3><p className="mt-1 text-[.62rem] text-text-muted">روی هر نقطه بروید تا تاریخ و مقدار دقیق نمایش داده شود.</p></div><div className="grid grid-cols-2 gap-2"><PersianDateInput label="از تاریخ" value={range.start} min={allData[0]?.date} max={range.end || allData.at(-1)?.date} onChange={(value) => setRange((old) => ({ ...old, start: value }))} color={color} /><PersianDateInput label="تا تاریخ" value={range.end} min={range.start || allData[0]?.date} max={allData.at(-1)?.date} onChange={(value) => setRange((old) => ({ ...old, end: value }))} color={color} /></div></div>
}

function PersianDateInput({ label, value, min, max, onChange, color = '#59E4FF' }) {
  const asDate = (iso) => iso ? new Date(`${iso}T00:00:00`) : null
  return <label className="text-[.58rem] text-text-muted">{label}<DatePicker calendar={persian} locale={persian_fa} value={asDate(value)} minDate={asDate(min)} maxDate={asDate(max)} onChange={(date) => date?.isValid && onChange(dateToISO(date.toDate()))} format="YYYY/MM/DD" calendarPosition="bottom-right" className="rmdp-rasad" inputClass="mt-1 block w-full cursor-pointer rounded-lg border border-white/10 bg-[#0a1421] px-2 py-1.5 text-center text-[.65rem] text-white outline-none" style={{ accentColor: color }} editable /></label>
}

function Empty({ text }) { return <div className="grid min-h-36 place-items-center rounded-2xl border border-dashed border-white/10 bg-white/[.018] px-6 text-center text-xs leading-6 text-text-muted">{text}</div> }

function Diagnostic({ title, text, good }) {
  return <div className={`rounded-2xl border p-4 ${good ? 'border-[#45F5A5]/20 bg-[#45F5A5]/[.055]' : 'border-[#FFB454]/20 bg-[#FFB454]/[.055]'}`}>
    <p className={`text-sm font-dana ${good ? 'text-[#45F5A5]' : 'text-[#FFCC7A]'}`} style={{ fontWeight: 950 }}>{title}</p><p className="mt-2 text-xs leading-6 text-text-muted">{text}</p>
  </div>
}

export default function MarketingFund() {
  const { fundSlug } = useParams()
  const location = useLocation()
  const [state, setState] = useState({ loading: true, error: '', funds: [], fund: location.state?.fund || null, market: null, qualities: {}, flow: null, date: todayISO() })
  const [campaign, setCampaign] = useState({ start: monthsBeforeISO(todayISO(), 1), end: todayISO() })
  const liveVersion = useLiveFundRefresh(true)

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const snapshot = await fetchFundList(todayISO())
        const requestedSlug = decodeURIComponent(String(fundSlug || '')).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').trim()
        const fund = snapshot.funds.find((item) => fundSlugMatches(item, requestedSlug)
          || [item.symbol, item.name, item.regNo, item.insCode].some((value) => String(value || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').trim() === requestedSlug))
        if (!fund) throw new Error('صندوق موردنظر پیدا نشد')
        const sameType = snapshot.funds.filter((item) => Number(item.type) === Number(fund.type) && item.sizeRial > 0)
        const peers = sameType.sort((a, b) => Math.abs(Math.log((a.sizeRial || 1) / fund.sizeRial)) - Math.abs(Math.log((b.sizeRial || 1) / fund.sizeRial))).slice(0, 9)
        const start = monthsBeforeISO(snapshot.date, 4)
        const [market, flowResponse, categoryFlowResponse, qualityResponse] = await Promise.all([
          fund.insCode ? fetchTsetmcFundDetails(fund.insCode).catch(() => null) : null,
          fetch(`/api/funds/marketing-flow-history?id=${encodeURIComponent(fundIdentityKey(fund))}&start=${start}&end=${snapshot.date}`).then((res) => res.ok ? res.json() : null).catch(() => null),
          fetch(`/api/funds/category-flow-history?start=${start}&end=${snapshot.date}`).then((res) => res.ok ? res.json() : null).catch(() => null),
          fetch(`/api/tsetmc-quality-cache?insCodes=${encodeURIComponent(peers.map((item) => item.insCode).filter(Boolean).join(','))}`).then((res) => res.ok ? res.json() : { qualities: {} }).catch(() => ({ qualities: {} })),
        ])
        if (active) setState({ loading: false, error: '', funds: snapshot.funds, fund, peers, market, flow: flowResponse, categoryFlow: categoryFlowResponse, qualities: qualityResponse.qualities || {}, date: snapshot.date })
      } catch (error) {
        if (active) setState((old) => ({ ...old, loading: false, error: error.message || 'خطا در دریافت اطلاعات' }))
      }
    }
    run()
    return () => { active = false }
  }, [fundSlug, liveVersion])

  useEffect(() => {
    if (!state.fund) return
    const symbol = state.fund.symbol || state.fund.name
    document.title = `داشبورد بازاریابی صندوق ${symbol} | رصد`
    const canonical = document.head.querySelector('link[rel="canonical"]')
    if (canonical) canonical.href = `https://ra100.ir/marketing/fund/${encodeURIComponent(fundSlug)}/`
  }, [state.fund, fundSlug])

  const model = useMemo(() => {
    if (!state.fund) return null
    const fund = state.fund
    const peers = (state.peers || []).map((peer) => {
      const quality = state.qualities[String(peer.insCode)] || {}
      return { ...peer, quality, monthly: peer.monthlyReturn, annual: peer.oneYearReturn, aumBT: peer.sizeRial / 1e10, netRealBT: quality.netFlowBT, turnover: peer.sizeRial > 0 && quality.avgMonthVol && peer.navRet ? quality.avgMonthVol * peer.navRet / peer.sizeRial * 100 : null }
    })
    const target = peers.find((item) => item.id === fund.id) || { ...fund, quality: {} }
    target.netRealBT = state.market?.clientNetValueBT ?? target.quality?.netFlowBT
    target.turnover = fund.sizeRial > 0 && state.market?.avgMonthVol && fund.navRet ? state.market.avgMonthVol * fund.navRet / fund.sizeRial * 100 : target.turnover
    target.monthly = fund.monthlyReturn
    target.annual = fund.oneYearReturn
    const flowPoints = state.flow?.points || []
    const validFlows = flowPoints.filter((point) => ok(point.flowBT))
    const totalFlow = validFlows.reduce((sum, point) => sum + Number(point.flowBT), 0)
    const ct = state.market?.clientType || null
    const buyCapita = ct?.buy_CountI ? Number(ct.buy_I_Volume || 0) * Number(state.market?.pClose || state.market?.pLastTrade || 0) / ct.buy_CountI / 1e7 : null
    const sellCapita = ct?.sell_CountI ? Number(ct.sell_I_Volume || 0) * Number(state.market?.pClose || state.market?.pLastTrade || 0) / ct.sell_CountI / 1e7 : null
    const diagnostics = []
    const aumPct = percentile(fund.sizeRial, peers.map((item) => item.sizeRial))
    const returnDelta = ok(target.monthly) ? Number(target.monthly) - Number(median(peers.map((item) => item.monthly)) || 0) : null
    const flowPct = validFlows.length ? percentile(totalFlow, peers.map((item) => item.netRealBT)) : null
    if (ok(returnDelta)) diagnostics.push(returnDelta >= 0
      ? { good: true, title: 'عملکرد قابل فروش', text: `بازده یک‌ماهه ${signed(returnDelta, ' واحد درصد')} بالاتر از میانه هم‌گروه است؛ این مزیت را با ذکر بازه و مقایسه منصفانه در پیام فروش برجسته کنید.` }
      : { good: false, title: 'شکاف عملکرد کوتاه‌مدت', text: `بازده یک‌ماهه ${faNum(Math.abs(returnDelta), { maximumFractionDigits: 1 })} واحد درصد پایین‌تر از میانه هم‌گروه است؛ پیام تبلیغاتی را از «بازده» به مزیت‌های پایدارتر مثل نقدشوندگی یا استراتژی منتقل کنید.` })
    if (aumPct !== null) diagnostics.push(aumPct >= 60
      ? { good: true, title: 'اعتبار ناشی از مقیاس', text: `دارایی صندوق در صدک ${faNum(aumPct)} گروه مقایسه است؛ اندازه صندوق می‌تواند شاهد اعتماد بازار در ارائه فروش باشد.` }
      : { good: false, title: 'سهم کمتر از ظرفیت هم‌گروه', text: `دارایی صندوق در صدک ${faNum(aumPct)} گروه است؛ تمرکز عملیاتی روی کانال توزیع، تبدیل سرنخ و نگهداشت سرمایه‌گذار منطقی‌تر است.` })
    if (flowPct !== null) diagnostics.push(flowPct >= 60
      ? { good: true, title: 'مومنتوم جذب پول', text: 'جریان ثبت‌شده نسبت به بیشتر رقبای هم‌اندازه بهتر است؛ کمپین‌های بعدی را روی همان جامعه و پیام موفق تکرار و اندازه‌گیری کنید.' }
      : { good: false, title: 'نیاز به بهبود جذب یا نگهداشت', text: 'جریان پول نسبت به هم‌گروه ضعیف‌تر است؛ قیف ثبت‌نام/خرید، دسترسی در کارگزاری‌ها و دلیل خروج سرمایه‌گذاران را جداگانه بررسی کنید.' })
    return { fund, peers, target, flowPoints, totalFlow: validFlows.length ? totalFlow : null, ct, buyCapita, sellCapita, diagnostics, aumPct, returnDelta }
  }, [state])

  const campaignModel = useMemo(() => {
    if (!model) return null
    const inRange = (date) => date && date >= campaign.start && date <= campaign.end
    const flows = model.flowPoints.filter((point) => ok(point.flowBT) && inRange(point.date))
    const flow = flows.length ? flows.reduce((sum, point) => sum + Number(point.flowBT), 0) : null
    const volumes = (state.market?.daily || []).map((row) => ({ date: dateFromDEven(row.dEven), value: Number(row.qTotTran5J || 0) })).filter((row) => inRange(row.date) && row.value > 0)
    const avgVolume = volumes.length ? volumes.reduce((sum, row) => sum + row.value, 0) / volumes.length : null
    return { flow, days: flows.length, avgVolume }
  }, [campaign, model, state.market])

  if (state.loading) return <main className="min-h-[70vh] grid place-items-center px-4 pt-24"><div className="text-neon-cyan animate-pulse font-dana">در حال ساخت نمای بازاریابی صندوق…</div></main>
  if (state.error || !model) return <main className="min-h-[70vh] grid place-items-center px-4 pt-24"><div className="text-center"><h1 className="text-2xl text-white font-dana">صفحه بازاریابی پیدا نشد</h1><p className="mt-3 text-text-muted">{state.error}</p><Link to="/marketing/" className="mt-5 inline-block text-neon-cyan">بازگشت به تحلیل مارکتینگ</Link></div></main>

  const { fund, peers, target } = model
  const flowTone = ok(model.totalFlow) && model.totalFlow < 0 ? 'red' : 'green'
  const netTone = ok(target.netRealBT) && target.netRealBT < 0 ? 'red' : 'green'
  const peerMedian = median(peers.map((item) => item.monthly))
  const allHolders = state.market?.shareholders || []
  const topHolders = allHolders.slice(0, 10)
  const aumHistory = (model.flowPoints || []).filter((point) => ok(point.unitsEnd) && ok(point.navEnd)).map((point) => ({ date: point.date, aumBT: Number(point.unitsEnd) * Number(point.navEnd) / 1e10 }))
  const clientHistory = [...(state.market?.clientHistory || [])].sort((a, b) => Number(a.recDate) - Number(b.recDate))
  const flowUnits = new Map((model.flowPoints || []).filter((point) => ok(point.unitsEnd)).map((point) => [point.date, Number(point.unitsEnd)]))
  const fallbackUnits = Number(model.flowPoints?.at(-1)?.unitsEnd || (fund.sizeRial > 0 && fund.navRet > 0 ? fund.sizeRial / fund.navRet : 0) || state.market?.issuedUnits || 0)
  let realNetUnits = 0
  const ownershipBase = clientHistory.map((row) => {
    realNetUnits += Number(row.buy_I_Volume || 0) - Number(row.sell_I_Volume || 0)
    return { date: dateFromDEven(row.recDate), realNetUnits }
  })
  const minimumRealNet = Math.min(0, ...ownershipBase.map((point) => point.realNetUnits))
  const openingRealUnits = -minimumRealNet
  const ownershipHistory = ownershipBase.map((point) => {
    const totalUnits = flowUnits.get(point.date) || fallbackUnits
    const realPct = totalUnits > 0 ? Math.max(0, Math.min(100, (openingRealUnits + point.realNetUnits) / totalUnits * 100)) : null
    return { date: point.date, realPct, legalPct: realPct === null ? null : 100 - realPct }
  }).filter((point) => point.date && point.legalPct !== null)
  const categoryKey = ({ 4: 'fixedIncome', 22: 'leveraged', 6: 'equity', 21: 'sector', 7: 'mixed', 5: 'commodity', 23: 'index' })[Number(fund.type)] || 'other'
  const categoryByDate = new Map((state.categoryFlow?.points || []).map((point) => [point.date, Number(point.values?.[categoryKey])]))
  const marketShareHistory = (model.flowPoints || []).map((point) => {
    const categoryFlow = categoryByDate.get(point.date)
    const fundFlow = Number(point.flowBT)
    return { date: point.date, marketSharePct: fundFlow > 0 && categoryFlow > 0 ? fundFlow / categoryFlow * 100 : null }
  }).filter((point) => ok(point.marketSharePct))

  return <main className="relative overflow-hidden px-3 pb-20 pt-20 sm:px-5 sm:pt-28 lg:pt-32" dir="rtl">
    <div className="pointer-events-none absolute inset-0 opacity-40" style={{ background: 'radial-gradient(circle at 88% 5%, rgba(89,228,255,.18), transparent 25%), radial-gradient(circle at 8% 28%, rgba(182,156,255,.11), transparent 24%)' }} />
    <div className="relative z-10 mx-auto max-w-7xl">
      <motion.header initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mb-6 overflow-hidden rounded-[2rem] border border-neon-cyan/15 bg-[#07111e]/95">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/7 px-5 py-3 text-[.68rem] text-text-muted"><nav><Link to="/" className="hover:text-neon-cyan">رصد</Link><span className="mx-2">/</span><Link to="/marketing/" className="hover:text-neon-cyan">مارکتینگ صندوق‌ها</Link><span className="mx-2">/</span>{fund.symbol || fund.name}</nav><span className="text-[#45F5A5]">● داده تا {toJalali(state.date)}</span></div>
        <div className="grid gap-7 px-5 py-7 lg:grid-cols-[1.35fr_.65fr] lg:px-9 lg:py-9">
          <div><span className="inline-flex items-center gap-2 rounded-full border border-neon-cyan/20 bg-neon-cyan/8 px-3 py-1 text-[.68rem] text-neon-cyan"><Megaphone size={13} /> اتاق تصمیم بازاریابی</span><h1 className="mt-4 text-3xl leading-tight text-white font-dana sm:text-5xl" style={{ fontWeight: 950 }}>داشبورد بازاریابی <span className="text-neon-cyan">{fund.symbol || fund.name}</span></h1><p className="mt-3 max-w-3xl text-sm leading-7 text-text-muted">تصویر یک‌جا از جذب و خروج پول، رفتار سرمایه‌گذار، نقدشوندگی، کیفیت بازارگردانی و جایگاه صندوق میان رقبای هم‌نوع و هم‌اندازه.</p><div className="mt-5 flex flex-wrap gap-2"><a href="#diagnosis" className="rounded-xl bg-neon-cyan px-4 py-2.5 text-xs text-[#04101a]" style={{ fontWeight: 950 }}>دیدن تشخیص مدیریتی</a><Link to={fundPagePath(fund)} state={{ fund }} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs text-white" style={{ fontWeight: 850 }}>صفحه تحلیلی صندوق</Link></div></div>
          <div className="grid grid-cols-2 gap-2 self-end"><Card label="نوع صندوق" value={FUND_TYPES[fund.type] || 'سایر'} hint="مبنای انتخاب رقبا" icon={Target} /><Card label="مدیر صندوق" value={fund.manager || '—'} hint="نهاد مدیریت‌کننده" icon={Building2} /></div>
        </div>
      </motion.header>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card label="دارایی تحت مدیریت" value={fund.sizeRial ? `${fmtSize(fund.sizeRial)} میلیارد` : '—'} hint={`صدک ${model.aumPct === null ? '—' : faNum(model.aumPct)} میان هم‌گروه`} icon={CircleDollarSign} />
        <Card label="خالص صدور و ابطال" value={signed(model.totalFlow, ' میلیارد')} hint={`${faNum(state.flow?.summary?.observations || 0)} مشاهده در چهار ماه`} tone={flowTone} icon={model.totalFlow < 0 ? ArrowDownLeft : ArrowUpRight} />
        <Card label="خالص پول حقیقی امروز" value={signed(target.netRealBT, ' میلیارد')} hint="برآورد حجم خالص حقیقی × قیمت" tone={netTone} icon={Users} />
        <Card label="بازده یک‌ماهه" value={fmtPercent(target.monthly)} hint={`میانه هم‌گروه ${fmtPercent(peerMedian)}`} tone={model.returnDelta >= 0 ? 'green' : 'red'} icon={TrendingUp} />
        <Card label="گردش روزانه تقریبی" value={ok(target.turnover) ? `${faNum(target.turnover, { maximumFractionDigits: 2 })}٪` : '—'} hint="میانگین حجم روزانه نسبت به AUM" tone="violet" icon={Activity} />
      </div>

      <section className="mb-6 grid gap-6 xl:grid-cols-2">
        <Section eyebrow="جایگاه رقابتی" title="بازده یک‌ماهه در هم‌گروه" description={`رقبای ${FUND_TYPES[fund.type] || 'هم‌نوع'} با نزدیک‌ترین AUM؛ صندوق هدف با رنگ آبی مشخص شده است.`}><MiniBars rows={peers} valueKey="monthly" targetId={fund.id} formatter={(v) => fmtPercent(v)} /></Section>
        <Section eyebrow="رفتار پول حقیقی" title="خالص پول حقیقی امروز" description="مقایسه با صندوق‌های هم‌نوع و هم‌اندازه بر اساس آخرین داده معتبر تابلو."><MiniBars rows={peers} valueKey="netRealBT" targetId={fund.id} formatter={(v) => signed(v, ' م.ت')} /></Section>
      </section>

      <Section eyebrow="شناخت مشتری" title="رفتار حقیقی و حقوقی امروز" description="تعداد خریدار و فروشنده، حجم و سرانه برای تشخیص کیفیت تقاضا؛ صفر ثبت‌شده با داده ناموجود یکی نیست.">
        {model.ct ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card label="خریداران حقیقی" value={faNum(model.ct.buy_CountI ?? 0)} hint={`${faNum(model.ct.buy_I_Volume ?? 0)} واحد خرید`} tone="green" icon={Users} />
          <Card label="فروشندگان حقیقی" value={faNum(model.ct.sell_CountI ?? 0)} hint={`${faNum(model.ct.sell_I_Volume ?? 0)} واحد فروش`} tone="red" icon={Users} />
          <Card label="سرانه خرید حقیقی" value={ok(model.buyCapita) ? `${faNum(model.buyCapita, { maximumFractionDigits: 1 })} میلیون` : '—'} hint="ارزش خرید تقسیم بر تعداد خریدار" tone="green" icon={ArrowUpRight} />
          <Card label="سرانه فروش حقیقی" value={ok(model.sellCapita) ? `${faNum(model.sellCapita, { maximumFractionDigits: 1 })} میلیون` : '—'} hint="ارزش فروش تقسیم بر تعداد فروشنده" tone="red" icon={ArrowDownLeft} />
        </div> : <Empty text="داده تفکیک حقیقی و حقوقی برای این صندوق یا این نوع معامله در دسترس نیست." />}
      </Section>

      <Section eyebrow="عملیات بازار" title="نقدشوندگی و کیفیت بازارگردانی" description="اعداد روز جاری و میانگین ماهانه؛ برای تصمیم اجرایی همراه با تاریخ داده خوانده شوند.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Card label="میانگین حجم روزانه" value={ok(state.market?.avgMonthVol) ? faNum(state.market.avgMonthVol) : '—'} hint="میانگین یک‌ماهه معاملات" icon={BarChart3} />
          <Card label="حجم امروز" value={ok(state.market?.volume) ? faNum(state.market.volume) : '—'} hint="حجم معامله‌شده" icon={Activity} />
          <Card label="تعداد معامله" value={ok(state.market?.tradesCount) ? faNum(state.market.tradesCount) : '—'} hint="معاملات ثبت‌شده امروز" icon={Target} />
          <Card label="حباب NAV" value={fmtPercent(state.market?.bubblePct)} hint="فاصله قیمت معامله از NAV ابطال" tone={Math.abs(state.market?.bubblePct || 0) <= .5 ? 'green' : 'red'} icon={ShieldCheck} />
          <Card label="عمق سفارش بازارگردان" value={ok(target.quality?.mmVolBT) ? `${faNum(target.quality.mmVolBT, { maximumFractionDigits: 1 })} میلیارد` : '—'} hint="ارزش سفارش‌های قابل مشاهده تابلو" tone="violet" icon={CircleDollarSign} />
        </div>
      </Section>

      <Section eyebrow="روند معاملات" title="تاریخچه فعالیت معاملاتی صندوق" description="روند روزانه برای تشخیص رشد یا افت توجه بازار، نقدشوندگی و اندازه متوسط هر معامله.">
        <div className="grid gap-5">
          <HistoryChart rows={state.market?.daily || []} valueKey="zTotTran" title="تعداد معاملات" color="#59E4FF" />
          <HistoryChart rows={state.market?.daily || []} valueKey="qTotTran5J" title="حجم معاملات" color="#45F5A5" />
          <HistoryChart rows={(state.market?.daily || []).map((row) => ({ ...row, avgTradeVolume: Number(row.zTotTran) > 0 ? Number(row.qTotTran5J || 0) / Number(row.zTotTran) : null }))} valueKey="avgTradeVolume" title="سرانه حجم هر معامله" color="#B69CFF" formatter={(value) => faNum(value, { maximumFractionDigits: 0 })} />
        </div>
      </Section>

      <Section eyebrow="ترکیب جریان بازار" title="ورود و خروج پول حقیقی و حقوقی" description="خالص ارزش خرید منهای فروش در هر روز؛ مقدار مثبت ورود پول و مقدار منفی خروج پول را نشان می‌دهد.">
        <div className="grid gap-5">
          <HistoryChart rows={(state.market?.clientHistory || []).map((row) => ({ ...row, dEven: row.recDate, realNetBT: (Number(row.buy_I_Value || 0) - Number(row.sell_I_Value || 0)) / 1e10 }))} valueKey="realNetBT" title="ورود و خروج پول حقیقی" color="#45F5A5" formatter={(value) => signed(value, ' میلیارد تومان')} signedSeries />
          <HistoryChart rows={(state.market?.clientHistory || []).map((row) => ({ ...row, dEven: row.recDate, legalNetBT: (Number(row.buy_N_Value || 0) - Number(row.sell_N_Value || 0)) / 1e10 }))} valueKey="legalNetBT" title="ورود و خروج پول حقوقی" color="#59E4FF" formatter={(value) => signed(value, ' میلیارد تومان')} signedSeries />
        </div>
      </Section>

      <Section eyebrow="مشارکت معامله‌گران" title="تعداد کدهای حقیقی و حقوقی" description="تعداد خریداران و فروشندگان هر روز به‌صورت دو خط جدا؛ برای سنجش عمق مشارکت و اثر فعالیت‌های بازاریابی.">
        <div className="grid gap-5">
          <HistoryChart rows={(state.market?.clientHistory || []).map((row) => ({ ...row, dEven: row.recDate, buyers: Number(row.buy_I_Count || 0), sellers: Number(row.sell_I_Count || 0) }))} valueKey="buyers" secondaryValueKey="sellers" title="تعداد کد حقیقی" color="#45F5A5" secondaryColor="#FF6B8F" formatter={(value) => `${faNum(value, { maximumFractionDigits: 0 })} کد`} />
          <HistoryChart rows={(state.market?.clientHistory || []).map((row) => ({ ...row, dEven: row.recDate, buyers: Number(row.buy_N_Count || 0), sellers: Number(row.sell_N_Count || 0) }))} valueKey="buyers" secondaryValueKey="sellers" title="تعداد کد حقوقی" color="#59E4FF" secondaryColor="#FFB454" formatter={(value) => `${faNum(value, { maximumFractionDigits: 0 })} کد`} />
        </div>
      </Section>

      <Section eyebrow="رشد دارایی" title="تغییرات دارایی تحت مدیریت" description="ارزش روزانه AUM بر پایه تعداد واحدهای ثبت‌شده ضرب‌در NAV همان روز.">
        <HistoryChart rows={aumHistory} valueKey="aumBT" title="دارایی تحت مدیریت (AUM)" color="#45F5A5" formatter={(value) => `${faNum(value, { maximumFractionDigits: 0 })} میلیارد تومان`} />
      </Section>

      <Section eyebrow="ترکیب مالکیت از آغاز صندوق" title="درصد مالکیت حقیقی و حقوقی از AUM" description="از اولین روز معاملات، خالص واحدهای خریداری‌شده حقیقی به‌صورت تجمعی محاسبه و نسبت آن به کل واحدهای صندوق سنجیده می‌شود؛ سهم حقوقی باقی‌مانده تا صد درصد است.">
        <HistoryChart rows={ownershipHistory} valueKey="realPct" secondaryValueKey="legalPct" primaryLabel="حقیقی" secondaryLabel="حقوقی" title="مالکیت حقیقی و حقوقی از تأسیس تا امروز" color="#59E4FF" secondaryColor="#B69CFF" formatter={(value) => `${faNum(value, { maximumFractionDigits: 1 })}٪`} historyLimit={null} initialRange="all" />
      </Section>

      <Section eyebrow="جایگاه جذب سرمایه" title="سهم صندوق از ورود پول هم‌نوع" description={`درصد ورود خالص پول این صندوق از کل ورود خالص روزانه صندوق‌های ${FUND_TYPES[fund.type] || 'هم‌نوع'}؛ فقط روزهای دارای ورود مثبت محاسبه شده‌اند.`}>
        <HistoryChart rows={marketShareHistory} valueKey="marketSharePct" title="سهم از بازار ورود پول" color="#FFB454" formatter={(value) => `${faNum(value, { maximumFractionDigits: 1 })}٪`} />
      </Section>

      <Section eyebrow="تمرکز مالکیت" title="دارندگان درصدی" description="دارندگان عمده قابل مشاهده در آخرین داده بازار؛ تمرکز بالا می‌تواند هم مزیت توزیع و هم ریسک خروج ایجاد کند.">
        {topHolders.length ? <div className="grid gap-2 sm:grid-cols-2">{topHolders.map((holder, index) => <div key={holder.shareHolderShareID || index} className="flex items-center justify-between gap-4 rounded-xl border border-white/7 bg-white/[.025] p-3"><div className="min-w-0"><p className="truncate text-xs text-white" style={{ fontWeight: 850 }}>{holder.shareHolderName || 'دارنده عمده'}</p><p className="mt-1 text-[.62rem] text-text-muted">{faNum(holder.numberOfShares)} واحد</p></div><strong className="text-sm text-neon-cyan tabular-nums">{ok(holder.perOfShares) ? `${faNum(holder.perOfShares, { maximumFractionDigits: 2 })}٪` : '—'}</strong></div>)}</div> : <Empty text="فهرست دارندگان درصدی برای این صندوق در منبع بازار منتشر نشده است." />}
      </Section>

      <Section eyebrow="سنجش کمپین" title="پنجره اثر تبلیغات" description="بازه کمپین را انتخاب کنید. رصد تغییر هم‌زمان جریان پول و حجم معامله را نشان می‌دهد؛ بدون داده هزینه، نمایش و کلیک، این نتیجه همبستگی است نه اثبات اثر تبلیغ.">
        <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
          <div className="rounded-2xl border border-white/8 bg-white/[.025] p-4"><div className="mb-4 flex items-center gap-2 text-white"><CalendarRange size={17} className="text-neon-cyan" /><strong className="text-sm">بازه کمپین</strong></div><div className="grid grid-cols-2 gap-3"><PersianDateInput label="شروع" value={campaign.start} max={campaign.end} onChange={(value) => setCampaign((old) => ({ ...old, start: value }))} /><PersianDateInput label="پایان" value={campaign.end} min={campaign.start} max={state.date} onChange={(value) => setCampaign((old) => ({ ...old, end: value }))} /></div></div>
          <div className="grid grid-cols-2 gap-3"><Card label="جریان خالص در بازه" value={signed(campaignModel?.flow, ' میلیارد')} hint={`${faNum(campaignModel?.days || 0)} روز دارای مشاهده`} tone={campaignModel?.flow < 0 ? 'red' : 'green'} icon={Megaphone} /><Card label="میانگین حجم معامله" value={ok(campaignModel?.avgVolume) ? faNum(campaignModel.avgVolume) : '—'} hint="در روزهای معاملاتی همین بازه" icon={BarChart3} /></div>
        </div>
      </Section>

      <section id="diagnosis" className="scroll-mt-28">
        <Section eyebrow="خروجی مدیریتی" title="قوت‌ها، ضعف‌ها و اقدام بعدی" description="تشخیص خودکار بر پایه جایگاه نسبی صندوق است؛ تصمیم نهایی باید با هدف کمپین، بودجه و کانال توزیع ترکیب شود.">
          <div className="grid gap-3 md:grid-cols-3">{model.diagnostics.map((item) => <Diagnostic key={item.title} {...item} />)}</div>
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-neon-cyan/15 bg-neon-cyan/[.045] p-3 text-[.68rem] leading-6 text-text-muted"><Info size={15} className="mt-1 shrink-0 text-neon-cyan" /> هم‌گروه بر اساس نوع صندوق و نزدیک‌ترین دارایی تحت مدیریت انتخاب شده است. بازده گذشته، جریان پول و داده تابلو به‌تنهایی توصیه فروش یا تضمین موفقیت کمپین نیست.</div>
        </Section>
      </section>
    </div>
  </main>
}
