import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Link } from 'react-router-dom'
import FundsPageLayout from '../components/FundsPageLayout'
import FundsTable from '../components/FundsTable'
import { useServerRankingData } from '../hooks/useServerRankingData'
import { faNum, fmtSize, fmtPercent, fundIdentityKey, fundPagePath, toJalali } from '../lib/fipiran'

const TABS = [
  { id: 0,  label: 'همه صندوق‌ها' },
  { id: 6,  label: 'سهامی' },
  { id: 4,  label: 'درآمد ثابت' },
  { id: 7,  label: 'مختلط' },
  { id: 22, label: 'اهرمی' },
  { id: 5,  label: 'کالایی' },
  { id: 23, label: 'شاخصی' },
  { id: 21, label: 'بخشی' },
]

const MODE_TABS = [
  { id: 'return', label: 'رتبه‌بندی بازدهی', color: '#00FF9D', desc: 'بر اساس بازدهی در بازه انتخابی' },
  { id: 'aum',    label: 'رتبه‌بندی دارایی', color: '#00D4FF', desc: 'بر اساس دارایی تحت مدیریت در پایان بازه' },
]

const normalizeText = (value) => String(value || '')
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/\s+/g, ' ')
  .trim()

const commoditySubtypeBySymbol = {
  سینرژی: 'energy',
  سیگلو: 'silver',
  سیمین: 'silver',
  سیلور: 'silver',
  نقرابی: 'silver',
  نقران: 'silver',
  نقرسا: 'silver',
  نقرفام: 'silver',
  نقرین: 'silver',
  پلاتا: 'silver',
  نقراط: 'silver',
  سیان: 'silver',
  سیلوا: 'silver',
  یاس: 'silver',
  نقرآمد: 'silver',
  آتش: 'gold',
  درنا: 'gold',
  لیان: 'gold',
  درخشان: 'gold',
  نهال: 'saffron',
  ناب: 'gold',
  رز: 'gold',
  زمرد: 'gold',
  امرالد: 'gold',
  تابش: 'gold',
  ریتون: 'gold',
}

const sectorBySymbol = {
  آلکان: 'petrochemical',
  آذرین: 'metals',
  آلیاژ: 'metals',
  استیل: 'metals',
  اتوآگاه: 'auto',
  اتوکار: 'auto',
  اتوداریوش: 'auto',
  اکتان: 'petrochemical',
  امگا: 'energy',
  بانکا: 'financial',
  بانکدار: 'financial',
  بانکو: 'financial',
  بانکیا: 'financial',
  بانکپاد: 'financial',
  بازبیمه: 'financial',
  بنکر: 'financial',
  بنکوداریوش: 'financial',
  'بهین رو': 'auto',
  پالایش: 'petrochemical',
  پتروآبان: 'petrochemical',
  پتروآگاه: 'petrochemical',
  پتروپاداش: 'petrochemical',
  پتروداریوش: 'petrochemical',
  پتروسورین: 'petrochemical',
  پتروصبا: 'petrochemical',
  پتروفارس: 'petrochemical',
  پتروما: 'petrochemical',
  پناه: 'financial',
  پولاد: 'metals',
  'تخت گاز': 'auto',
  تراست: 'financial',
  چاشنی: 'food',
  چتر: 'financial',
  خودران: 'auto',
  'دارا یکم': 'financial',
  دارونو: 'pharma',
  دلتا: 'financial',
  رسانا: 'mining',
  رویین: 'metals',
  سمان: 'cement',
  سورنافود: 'food',
  سیمانا: 'cement',
  سیمانو: 'cement',
  سیمانیا: 'cement',
  سیمان: 'cement',
  طعام: 'food',
  'فارما کیان': 'pharma',
  فارمانی: 'pharma',
  'فرا الگوریتم': 'food',
  فلزا: 'metals',
  فلزفارابی: 'metals',
  لذیذ: 'food',
  متال: 'metals',
  مسگون: 'metals',
  مزه: 'food',
  معدن: 'mining',
  ناوگان: 'transport',
  نبات: 'food',
  نفتوداریوش: 'petrochemical',
  نمک: 'food',
  نیروانا: 'energy',
  ولتاژ: 'energy',
  یوتیلیتی: 'energy',
}

const SUBTABS = {
  6: [
    { id: 'all', label: 'همه' },
    { id: 'etf', label: 'قابل معامله' },
    { id: 'issuance', label: 'صدور و ابطالی' },
  ],
  4: [
    { id: 'all', label: 'همه' },
    { id: 'etfDividend', label: 'ETF تقسیم سودی' },
    { id: 'etfAccumulating', label: 'ETF جمع‌شونده' },
    { id: 'issuanceDividend', label: 'صدور/ابطالی تقسیم سودی' },
    { id: 'issuanceAccumulating', label: 'صدور/ابطالی جمع‌شونده' },
  ],
  7: [
    { id: 'all', label: 'همه' },
    { id: 'etf', label: 'قابل معامله' },
    { id: 'issuance', label: 'صدور و ابطالی' },
  ],
  5: [
    { id: 'all', label: 'همه' },
    { id: 'gold', label: 'طلا' },
    { id: 'silver', label: 'نقره' },
    { id: 'saffron', label: 'زعفران' },
    { id: 'energy', label: 'انرژی' },
  ],
  21: [
    { id: 'all', label: 'همه' },
    { id: 'financial', label: 'بانک و بیمه' },
    { id: 'petrochemical', label: 'شیمیایی و پترو' },
    { id: 'metals', label: 'فلزات' },
    { id: 'mining', label: 'معدنی' },
    { id: 'auto', label: 'خودرو' },
    { id: 'food', label: 'غذایی' },
    { id: 'cement', label: 'سیمان' },
    { id: 'pharma', label: 'دارویی' },
    { id: 'energy', label: 'انرژی' },
    { id: 'transport', label: 'حمل و نقل' },
    { id: 'unknown', label: 'نامشخص' },
  ],
}

function commoditySubtype(fund) {
  const symbol = normalizeText(fund.symbol)
  if (commoditySubtypeBySymbol[symbol]) return commoditySubtypeBySymbol[symbol]
  const text = normalizeText(`${fund.name} ${fund.symbol}`)
  if (/نقره|سیمین|سیلور|پلاتا|نقراط/i.test(text)) return 'silver'
  if (/زعفران|سحرخیز/i.test(text)) return 'saffron'
  if (/انرژی|نفت|برق|گاز/i.test(text)) return 'energy'
  return 'gold'
}

function sectorSubtype(fund) {
  const symbol = normalizeText(fund.symbol)
  const name = normalizeText(fund.name)
  if (sectorBySymbol[symbol]) return sectorBySymbol[symbol]
  if (name.includes('صنایع تمدن')) return 'financial'
  return 'unknown'
}

function matchSubtab(fund, typeId, subTab) {
  if (!subTab || subTab === 'all') return true
  if ([6, 7].includes(Number(typeId))) {
    return subTab === 'etf' ? fund.isETF : !fund.isETF
  }
  if (Number(typeId) === 4) {
    if (subTab === 'etfDividend') return fund.isETF && Number(fund.dividendDays) > 0
    if (subTab === 'etfAccumulating') return fund.isETF && Number(fund.dividendDays) <= 0
    if (subTab === 'issuanceDividend') return !fund.isETF && Number(fund.dividendDays) > 0
    if (subTab === 'issuanceAccumulating') return !fund.isETF && Number(fund.dividendDays) <= 0
  }
  if (Number(typeId) === 5) return commoditySubtype(fund) === subTab
  if (Number(typeId) === 21) return sectorSubtype(fund) === subTab
  return true
}

function RankChangeBadge({ value }) {
  if (value == null) return <span className="text-text-muted/40 text-xs">—</span>
  if (value === 0) return (
    <span className="text-text-muted/50 text-sm font-dana" style={{ fontWeight: 700 }}>═</span>
  )
  const up = value > 0
  const color = up ? '#00FF9D' : '#FF3B6B'
  const arrow = up ? '▲' : '▼'
  return (
    <div className="inline-flex items-center gap-1">
      <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 900, color }}>
        {arrow} {faNum(Math.abs(value))}
      </span>
    </div>
  )
}

const RETURN_COLUMNS = [
  {
    key: 'name',
    label: 'نام صندوق',
    align: 'start',
    render: (f) => (
      <div className="flex flex-col gap-0.5 min-w-[140px]">
        <Link to={fundPagePath(f)} state={{ fund: f }} className="text-text-primary text-sm font-dana truncate hover:text-neon-cyan transition-colors" style={{ fontWeight: 900 }}>{f.name}</Link>
        <span className="text-text-muted text-xs font-dana truncate" style={{ fontWeight: 600 }}>{f.manager}</span>
      </div>
    ),
  },
  {
    key: 'symbol',
    label: 'نماد',
    render: (f) =>
      f.symbol ? (
        <span className="px-2 py-0.5 rounded text-xs font-dana text-neon-cyan whitespace-nowrap"
          style={{ fontWeight: 600, background: 'rgba(0,212,255,0.1)', border: '1px solid rgba(0,212,255,0.2)' }}>
          {f.symbol}
        </span>
      ) : <span className="text-text-muted/40 text-xs">—</span>,
  },
  {
    key: 'value',
    label: 'بازدهی (%)',
    sortVal: (f) => f.value,
    render: (f) => {
      if (f.value == null) return <span className="text-text-muted/40 text-xs">—</span>
      const color = f.value > 0 ? '#00FF9D' : f.value < 0 ? '#FF3B6B' : '#8A94A6'
      return (
        <span className="text-sm font-dana tabular-nums" style={{ fontWeight: 900, color }}>
          {(f.value >= 0 ? '+' : '') + faNum(f.value.toFixed(2))}٪
        </span>
      )
    },
  },
  {
    key: 'rank',
    label: 'رتبه فعلی',
    sortVal: (f) => f.rank,
    render: (f) => (
      <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 700 }}>
        {f.rank != null ? <>{faNum(f.rank)} <span className="text-xs text-text-muted">از {faNum(f.totalRanked)}</span></> : '—'}
      </span>
    ),
  },
  {
    key: 'rankChange',
    label: 'تغییر رتبه',
    sortVal: (f) => f.rankChange,
    render: (f) => <RankChangeBadge value={f.rankChange} />,
  },
  {
    key: 'priorRank',
    label: 'رتبه قبلی',
    sortVal: (f) => f.priorRank != null ? -f.priorRank : null,
    render: (f) =>
      f.priorRank != null
        ? <span className="text-text-muted text-xs font-dana tabular-nums" style={{ fontWeight: 600 }}>{faNum(f.priorRank)}</span>
        : <span className="text-text-muted/40 text-xs">—</span>,
  },
]

const AUM_COLUMNS = [
  {
    key: 'name',
    label: 'نام صندوق',
    align: 'start',
    render: (f) => (
      <div className="flex flex-col gap-0.5 min-w-[140px]">
        <Link to={fundPagePath(f)} state={{ fund: f }} className="text-text-primary text-sm font-dana truncate hover:text-neon-cyan transition-colors" style={{ fontWeight: 900 }}>{f.name}</Link>
        <span className="text-text-muted text-xs font-dana truncate" style={{ fontWeight: 600 }}>{f.manager}</span>
      </div>
    ),
  },
  {
    key: 'symbol',
    label: 'نماد',
    render: (f) =>
      f.symbol ? (
        <span className="px-2 py-0.5 rounded text-xs font-dana text-neon-cyan whitespace-nowrap"
          style={{ fontWeight: 600, background: 'rgba(0,212,255,0.1)', border: '1px solid rgba(0,212,255,0.2)' }}>
          {f.symbol}
        </span>
      ) : <span className="text-text-muted/40 text-xs">—</span>,
  },
  {
    key: 'value',
    label: 'دارایی (میلیارد تومان)',
    sortVal: (f) => f.value,
    render: (f) =>
      f.value != null
        ? <span className="block text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 700 }}>{fmtSize(f.value)}
          <small className="block text-text-muted">{f.fieldObservations?.aum?.date ? toJalali(f.fieldObservations.aum.date) : 'تاریخ دارایی نامشخص'}</small>
          {f.fieldObservations?.units?.eligible === false && <small className="block text-amber-300">تعداد واحد: قدیمی یا ناموجود</small>}
        </span>
        : <span className="text-text-muted/40 text-xs">—</span>,
  },
  {
    key: 'rank',
    label: 'رتبه فعلی',
    sortVal: (f) => f.rank,
    render: (f) => (
      <span className="text-text-primary text-sm font-dana tabular-nums" style={{ fontWeight: 700 }}>
        {f.rank != null ? <>{faNum(f.rank)} <span className="text-xs text-text-muted">از {faNum(f.totalRanked)}</span></> : '—'}
      </span>
    ),
  },
  {
    key: 'rankChange',
    label: 'تغییر رتبه',
    sortVal: (f) => f.rankChange,
    render: (f) => <RankChangeBadge value={f.rankChange} />,
  },
  {
    key: 'priorRank',
    label: 'رتبه قبلی',
    sortVal: (f) => f.priorRank != null ? -f.priorRank : null,
    render: (f) =>
      f.priorRank != null
        ? <span className="text-text-muted text-xs font-dana tabular-nums" style={{ fontWeight: 600 }}>{faNum(f.priorRank)}</span>
        : <span className="text-text-muted/40 text-xs">—</span>,
  },
]

export default function Ranking() {
  const [mode, setMode]   = useState('return')
  const [typeId, setTypeId] = useState(6)
  const [subTab, setSubTab] = useState('all')
  const { rows, subtypeCounts, startDate, endDate, loading, error, startISO, endISO, setStartISO, setEndISO } =
    useServerRankingData({ typeId, mode, subtype: subTab })

  const subTabs = SUBTABS[typeId] || []
  useEffect(() => {
    setSubTab('all')
  }, [typeId])

  const totalFundsInSelection = rows.length
  const rankedRowCount = rows.filter((fund) => fund.rank != null).length

  const activeMode = MODE_TABS.find((m) => m.id === mode)
  const columns = mode === 'return' ? RETURN_COLUMNS : AUM_COLUMNS

  // Summary stats
  const improved = rows.filter((f) => (f.rankChange ?? 0) > 0).length
  const worsened = rows.filter((f) => (f.rankChange ?? 0) < 0).length

  return (
    <FundsPageLayout
      badge="رتبه‌بندی صندوق‌ها"
      accentColor={activeMode.color}
      title="رتبه‌بندی صندوق‌ها بر اساس"
      highlight={mode === 'return' ? 'بازدهی' : 'دارایی تحت مدیریت'}
      titleTail=""
      subtitle={mode === 'return' ? 'رتبه‌بندی بازدهی صندوق‌ها در بازه زمانی انتخابی؛ برای مقایسه دقیق‌تر، نوع صندوق و تاریخ داده را نیز بررسی کنید.' : activeMode.desc}
      loading={loading}
      startDate={startDate}
      endDate={endDate}
      startISO={startISO}
      endISO={endISO}
      setStartISO={setStartISO}
      setEndISO={setEndISO}
      floatAsset="/assets/Astronut.png"
    >
      {/* Mode tabs */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="flex flex-wrap gap-2 mb-5"
      >
        {MODE_TABS.map((m) => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            className={`px-5 py-2.5 rounded-xl text-sm font-dana cursor-pointer transition-all duration-200 ${
              mode === m.id
                ? 'text-space font-dana'
                : 'bg-surface/60 text-text-muted border border-neon-cyan/10 hover:border-neon-cyan/30 hover:text-text-primary'
            }`}
            style={
              mode === m.id
                ? { fontWeight: 900, background: m.color, boxShadow: `0 0 20px ${m.color}40` }
                : { fontWeight: 600 }
            }
          >
            {m.label}
          </button>
        ))}
      </motion.div>

      {/* Category tabs */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.05 }}
        className="flex flex-wrap gap-2 mb-3"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTypeId(t.id)}
            className={`px-4 py-2 rounded-lg text-sm font-dana cursor-pointer transition-all duration-200 ${
              typeId === t.id
                ? t.id === 0 ? 'text-amber-900' : 'text-space'
                : 'bg-surface/60 text-text-muted border border-neon-cyan/10 hover:border-neon-cyan/30 hover:text-text-primary'
            }`}
            style={
              typeId === t.id
                ? t.id === 0
                  ? { fontWeight: 900, background: '#FBBF24', boxShadow: '0 0 12px rgba(251,191,36,0.3)' }
                  : { fontWeight: 900, background: activeMode.color, boxShadow: `0 0 12px ${activeMode.color}30` }
                : { fontWeight: 600 }
            }
          >
            {t.label}
          </button>
        ))}
      </motion.div>

      {subTabs.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.08 }}
          className="flex flex-wrap gap-2 mb-4"
        >
          {subTabs.map((item) => {
            const count = subtypeCounts[item.id] ?? 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-dana transition-all duration-200 ${
                  subTab === item.id
                    ? 'border border-neon-cyan/45 bg-neon-cyan/15 text-neon-cyan'
                    : 'border border-neon-cyan/10 bg-surface/55 text-text-muted hover:border-neon-cyan/30 hover:text-text-primary'
                }`}
                style={{ fontWeight: 750 }}
              >
                <span>{item.label}</span>
                {!loading && <span className="opacity-65">({faNum(count)})</span>}
              </button>
            )
          })}
        </motion.div>
      )}

      {/* warning when all selected */}
      <AnimatePresence>
        {typeId === 0 && (
          <motion.div
            initial={{ opacity: 0, y: -6, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -6, height: 0 }}
            transition={{ duration: 0.25 }}
            className="mb-4 overflow-hidden"
          >
            <div className="flex items-start gap-3 px-4 py-3 rounded-xl text-sm font-dana"
              style={{ background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.3)', color: '#FCD34D', fontWeight: 600 }}>
              <span className="text-base shrink-0">⚠️</span>
              <span>صندوق‌های انواع مختلف با هم قابل مقایسه نیستند؛ برای رتبه دقیق‌تر، دسته و زیر‌دسته مناسب را انتخاب کنید.</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Summary chips */}
      {!loading && rows.length > 0 && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="flex flex-wrap gap-3 mb-5"
        >
          {[
            { label: typeId === 0 ? 'تعداد کل صندوق‌ها' : 'تعداد صندوق در دسته', value: faNum(totalFundsInSelection), color: '#00D4FF' },
            ...(totalFundsInSelection !== rankedRowCount
              ? [{ label: 'دارای داده رتبه‌بندی', value: faNum(rankedRowCount), color: '#8A94A6' }]
              : []),
            { label: 'بهبود رتبه', value: faNum(improved), color: '#00FF9D' },
            { label: 'افت رتبه',   value: faNum(worsened), color: '#FF3B6B' },
          ].map((s) => (
            <div key={s.label} className="px-4 py-2.5 rounded-xl border border-white/5 bg-surface/40 flex flex-col gap-0.5">
              <span className="text-text-muted text-xs font-dana" style={{ fontWeight: 600 }}>{s.label}</span>
              <span className="text-base font-dana tabular-nums" style={{ fontWeight: 900, color: s.color }}>{s.value}</span>
            </div>
          ))}
        </motion.div>
      )}

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1 }}
      >
        <FundsTable
          columns={columns}
          rows={rows}
          defaultSortKey="rank"
          defaultSortDir="asc"
          minWidth={920}
          loading={loading}
          error={error}
          onRetry={() => setStartISO((d) => d)}
          emptyText="صندوقی در این دسته یافت نشد."
          goodSortKeys={['rankChange']}
          rankField="rank"
          rowKey={(row) => fundIdentityKey(row)}
          pngTitle="۱۰ صندوق برتر"
          pngSubtitle={`بازه ${toJalali(startDate || startISO)} تا ${toJalali(endDate || endISO)} · منبع: رصد`}
          pngColumns={[
            { key: '__rank', label: 'رتبه', exportValue: (row) => row.rank },
            { key: 'name', label: 'نام صندوق', exportValue: (row) => row.name },
            { key: 'aum', label: 'دارایی تحت مدیریت (میلیارد تومان)', exportValue: (row) => row.aum > 0 ? Math.round(row.aum / 1e10) : null },
            { key: 'return', label: 'بازدهی (درصد)', exportValue: (row) => Number.isFinite(Number(row.rangeReturn)) ? `${Number(row.rangeReturn).toLocaleString('fa-IR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}٪` : null },
          ]}
        />
      </motion.div>

      <p className="text-center text-text-muted text-xs font-dana mt-5 leading-relaxed" style={{ fontWeight: 600 }}>
        تغییر رتبه نسبت به بازه مشابه قبلی محاسبه می‌شود · میلیارد تومان = میلیارد تومان
      </p>
    </FundsPageLayout>
  )
}
