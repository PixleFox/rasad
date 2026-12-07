import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import FundsPageLayout from './FundsPageLayout'
import FundsTable from './FundsTable'
import { otherFundsColumns } from './fundColumns'
import { useRangeFunds } from '../hooks/useRangeFunds'
import { cleanFundDisplayName, enrichFunds, faNum, fundIdentityKey } from '../lib/fipiran'
import FundSummary from './FundSummary'
import { useMarketBubbles } from '../hooks/useMarketBubbles'
import { calculateClassicLeverageRatio } from '../lib/leveraged'

const EMPTY_LIST = Object.freeze([])

const isoToTseDate = (iso) => Number(String(iso || '').replaceAll('-', ''))
const tseDateToISO = (date) => {
  const value = String(date || '')
  return value.length === 8 ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : null
}

const normalizeSymbol = (value) => String(value || '')
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/\s+/g, ' ')
  .trim()

const humanizeTsetmcName = (value) => normalizeSymbol(value)
  .replace(/^ص\.?\s*س\.?\s*/, 'صندوق سرمایه گذاری ')
  .replace(/^صندوق\s+س\.?\s*/, 'صندوق سرمایه گذاری ')
  .replace(/درآمدثابت/g, 'درآمد ثابت')
  .replace(/\s*-\s*(?:ثابت|سهام|م|د|ب)\s*$/g, '')
  .trim()

function nearestDailyPrice(dailyList, iso) {
  const target = isoToTseDate(iso)
  return [...dailyList]
    .filter((row) => Number(row?.dEven) <= target && Number(row?.pDrCotVal) > 0)
    .sort((a, b) => Number(b.dEven) - Number(a.dEven))[0] || null
}

async function fetchSupplementalMetric(fund, startISO, endISO) {
  const [infoRes, etfRes, dailyRes] = await Promise.all([
    fetch(`/api/tsetmc/Instrument/GetInstrumentInfo/${fund.insCode}`),
    fetch(`/api/tsetmc/Fund/GetETFByInsCode/${fund.insCode}`),
    fetch(`/api/tsetmc/ClosingPrice/GetClosingPriceDailyList/${fund.insCode}/400`),
  ])
  const [info, etf, daily] = await Promise.all([infoRes.json(), etfRes.json(), dailyRes.json()])
  const units = Number(info?.instrumentInfo?.etfIssuedUnit) || Number(info?.instrumentInfo?.zTitad) || 0
  const nav = Number(etf?.etf?.pRedTran) || 0
  const dailyList = Array.isArray(daily?.closingPriceDaily) ? daily.closingPriceDaily : []
  const startRow = nearestDailyPrice(dailyList, startISO)
  const endRow = nearestDailyPrice(dailyList, endISO)
  const startPrice = Number(startRow?.pDrCotVal)
  const endPrice = Number(endRow?.pDrCotVal)
  return {
    name: humanizeTsetmcName(info?.instrumentInfo?.lVal30) || null,
    symbol: normalizeSymbol(info?.instrumentInfo?.lVal18AFC) || null,
    sizeRial: units > 0 && nav > 0 ? units * nav : 0,
    navRet: nav,
    rangeReturn: startPrice > 0 && endPrice > 0 ? (endPrice / startPrice - 1) * 100 : null,
    marketReturnStartDate: tseDateToISO(startRow?.dEven),
    marketReturnEndDate: tseDateToISO(endRow?.dEven),
  }
}

function buildSupplementalFund(item, typeId, metrics = {}) {
  const fund = {
    ...item,
    name: cleanFundDisplayName(metrics.name || item.name, { ...item, type: typeId }),
    symbol: metrics.symbol || item.symbol,
    regNo: item.regNo || `tsetmc-${item.insCode}`,
    type: typeId,
    isCharity: false,
    isETF: true,
    isSupplementalTsetmc: true,
    sizeRial: metrics.sizeRial ?? 0,
    manager: item.manager || '',
    units: 0,
    navRet: metrics.navRet ?? 0,
    statNav: 0,
    cancelNav: metrics.navRet ?? 0,
    issueNav: 0,
    oneYearReturn: null,
    dividendDays: 0,
    initiationDate: null,
    rangeReturn: metrics.rangeReturn ?? null,
    rangeSource: 'tsetmc',
    marketReturnStartDate: metrics.marketReturnStartDate ?? null,
    marketReturnEndDate: metrics.marketReturnEndDate ?? null,
    comp: { stock: 100, bond: 0, cash: 0, deposit: 0, other: 0 },
    website: null,
    dataDate: null,
  }
  return {
    ...fund,
    id: fundIdentityKey(fund) || fund.regNo,
    fundKey: fundIdentityKey(fund) || fund.regNo,
  }
}

export default function FundCategoryPage({
  typeId,
  badge,
  accentColor = '#00D4FF',
  title,
  highlight,
  titleTail,
  subtitle,
  floatAsset,
  footnote,
  excludeColumns = EMPTY_LIST,
  splitByTradingType = false,
  supplementalFunds = EMPTY_LIST,
  includeLeveragedRatio = false,
  groupTabs = EMPTY_LIST,
  getRowGroup = null,
  patchRow = null,
  topContent = null,
}) {
  const { funds, startDate, endDate, coverage, loading, error, rangePending, startISO, endISO, setStartISO, setEndISO } = useRangeFunds({ storedOnly: true, fundType: typeId })
  const [tab, setTab] = useState('etf')
  const [groupTab, setGroupTab] = useState('all')
  const [leveragedRatios, setLeveragedRatios] = useState({})

  const leveragedFunds = useMemo(
    () => includeLeveragedRatio
      ? funds
          .filter((fund) => fund.type === typeId && !fund.isCharity && fund.insCode && Number(fund.sizeRial) > 0)
          .map((fund) => ({ insCode: String(fund.insCode), totalNetAsset: Number(fund.sizeRial) }))
          .sort((a, b) => a.insCode.localeCompare(b.insCode))
      : [],
    [funds, typeId, includeLeveragedRatio]
  )
  const leveragedFundsKey = leveragedFunds.map((fund) => `${fund.insCode}:${fund.totalNetAsset}`).join('|')

  useEffect(() => {
    if (!includeLeveragedRatio || !leveragedFunds.length) {
      setLeveragedRatios({})
      return undefined
    }
    let cancelled = false
    Promise.all(leveragedFunds.map(async ({ insCode, totalNetAsset }) => {
      try {
        const [infoResponse, etfResponse] = await Promise.all([
          fetch(`/api/tsetmc/Instrument/GetInstrumentInfo/${insCode}`),
          fetch(`/api/tsetmc/Fund/GetETFByInsCode/${insCode}`),
        ])
        if (!infoResponse.ok || !etfResponse.ok) return [insCode, null]
        const [infoData, etfData] = await Promise.all([infoResponse.json(), etfResponse.json()])
        return [insCode, calculateClassicLeverageRatio({
          totalNetAsset,
          issuedUnits: infoData?.instrumentInfo?.etfIssuedUnit,
          premiumNav: etfData?.etf?.pRedTran,
        })]
      } catch {
        return [insCode, null]
      }
    })).then((entries) => {
      if (!cancelled) setLeveragedRatios(Object.fromEntries(entries.filter(([, value]) => Number.isFinite(value))))
    })
    return () => {
      cancelled = true
    }
  }, [includeLeveragedRatio, leveragedFundsKey])

  const allRows = useMemo(() => {
    const baseRows = funds.filter((f) => f.type === typeId && !f.isCharity)
    const patchedBaseRows = typeof patchRow === 'function'
      ? baseRows.map((fund) => patchRow(fund))
      : baseRows
    return enrichFunds(patchedBaseRows, endDate || endISO)
      .map((fund) => ({
        ...fund,
        leveragedRatio: leveragedRatios[String(fund.insCode)] ?? null,
        rowGroup: typeof getRowGroup === 'function' ? getRowGroup(fund) : null,
      }))
  }, [funds, typeId, endDate, endISO, leveragedRatios, getRowGroup, patchRow])
  const etfRows = useMemo(() => allRows.filter((fund) => fund.isETF), [allRows])
  const issuanceRows = useMemo(() => allRows.filter((fund) => !fund.isETF), [allRows])
  const tradingRows = splitByTradingType
    ? (tab === 'all' ? allRows : tab === 'etf' ? etfRows : issuanceRows)
    : allRows
  const selectedGroup = groupTabs.find((item) => item.id === groupTab)
  const matchesGroup = (fund, item) => typeof item?.filter === 'function'
    ? item.filter(fund)
    : fund.rowGroup === item?.id
  const sourceRows = groupTabs.length && groupTab !== 'all'
    ? tradingRows.filter((fund) => matchesGroup(fund, selectedGroup))
    : tradingRows

  const columns = useMemo(
    () => {
      const excluded = new Set(excludeColumns)
      if (splitByTradingType && tab === 'issuance') {
        excluded.add('symbol')
        excluded.add('bubble')
      }
      const baseColumns = excluded.size ? otherFundsColumns.filter((c) => !excluded.has(c.key)) : otherFundsColumns
      if (!includeLeveragedRatio) return baseColumns
      const ratioColumn = {
        key: 'leveragedRatio',
        label: 'نسبت اهرمی کلاسیک',
        sortVal: (fund) => fund.leveragedRatio,
        exportValue: (fund) => fund.leveragedRatio,
        render: (fund) => Number.isFinite(fund.leveragedRatio) ? (
          <span className="text-sm font-dana tabular-nums text-neon-pink" style={{ fontWeight: 900 }}>
            {fund.leveragedRatio.toLocaleString('fa-IR', { maximumFractionDigits: 2 })}×
          </span>
        ) : (
          <span className="text-text-muted/40 text-xs">—</span>
        ),
      }
      const scoreIndex = baseColumns.findIndex((column) => column.key === 'score')
      return scoreIndex >= 0
        ? [...baseColumns.slice(0, scoreIndex), ratioColumn, ...baseColumns.slice(scoreIndex)]
        : [...baseColumns, ratioColumn]
    },
    [excludeColumns, splitByTradingType, tab, includeLeveragedRatio]
  )
  const marketRows = useMarketBubbles(sourceRows)
  const getTabCount = (id) => (id === 'all' ? allRows.length : id === 'etf' ? etfRows.length : issuanceRows.length)
  const getGroupCount = (id) => id === 'all'
    ? tradingRows.length
    : tradingRows.filter((fund) => matchesGroup(fund, groupTabs.find((item) => item.id === id))).length
  const visibleGroupTabs = loading
    ? groupTabs
    : groupTabs.filter((item) => item.id === 'all' || getGroupCount(item.id) > 0)

  return (
    <FundsPageLayout
      badge={badge}
      accentColor={accentColor}
      title={title}
      highlight={highlight}
      titleTail={titleTail}
      subtitle={subtitle}
      loading={loading}
      rangePending={rangePending}
      startDate={startDate}
      endDate={endDate}
      startISO={startISO}
      endISO={endISO}
      setStartISO={setStartISO}
      setEndISO={setEndISO}
      floatAsset={floatAsset}
      coverage={coverage}
    >
      {topContent}
      {splitByTradingType && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="flex flex-wrap gap-2 mb-6"
        >
          {[
            { id: 'all', label: 'همه صندوق‌ها', badge: 'ETF و غیر ETF' },
            { id: 'etf', label: 'ETF', badge: 'قابل معامله در بازار' },
            { id: 'issuance', label: 'غیر ETF', badge: 'صدور/ابطالی یا غیرقابل معامله' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-start px-4 py-2 rounded-lg text-sm font-dana cursor-pointer transition-all duration-200 ${
                tab === item.id
                  ? 'bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/40'
                  : 'bg-surface/60 text-text-muted border border-neon-cyan/10 hover:border-neon-cyan/30 hover:text-text-primary'
              }`}
              style={{ fontWeight: 600 }}
            >
              <span className="flex items-center gap-1.5">
                {item.label}
                {!loading && <span className="text-xs opacity-70">({faNum(getTabCount(item.id))})</span>}
              </span>
              <span className="text-[0.65rem] opacity-50 mt-0.5" style={{ fontWeight: 400 }}>{item.badge}</span>
            </button>
          ))}
        </motion.div>
      )}

      {splitByTradingType && tab === 'all' && (
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-amber-300/30 bg-amber-300/[0.08] px-4 py-3 text-amber-200">
          <span aria-hidden="true" className="text-lg">⚠</span>
          <p className="text-xs leading-6 sm:text-sm" style={{ fontWeight: 700 }}>
            صندوق‌های ETF و صدور/ابطالی سازوکار معامله متفاوتی دارند؛ برای مقایسه دقیق‌تر، نوع صندوق را هم در نظر بگیرید.
          </p>
        </div>
      )}

      {groupTabs.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="flex flex-wrap gap-2 mb-6"
        >
          {visibleGroupTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setGroupTab(item.id)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-dana cursor-pointer transition-all duration-200 ${
                groupTab === item.id
                  ? 'bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/40'
                  : 'bg-surface/60 text-text-muted border border-neon-cyan/10 hover:border-neon-cyan/30 hover:text-text-primary'
              }`}
              style={{ fontWeight: 700 }}
            >
              <span>{item.label}</span>
              {!loading && <span className="text-xs opacity-70">({faNum(getGroupCount(item.id))})</span>}
            </button>
          ))}
        </motion.div>
      )}

      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <FundSummary rows={marketRows} loading={loading} />
        <FundsTable
          key={`${tab}-${groupTab}`}
          columns={columns}
          rows={marketRows}
          defaultSortKey="score"
          minWidth={900}
          loading={loading}
          error={error}
          onRetry={() => setStartISO((d) => d)}
          emptyText="صندوقی یافت نشد."
          exportFileName={splitByTradingType ? `funds-${typeId}-${tab}-${groupTab}` : `funds-${typeId}-${groupTab}`}
        />
      </motion.div>

      {footnote && (
        <p className="text-center text-text-muted text-xs font-dana mt-5 leading-relaxed" style={{ fontWeight: 600 }}>
          {footnote}
        </p>
      )}
    </FundsPageLayout>
  )
}
