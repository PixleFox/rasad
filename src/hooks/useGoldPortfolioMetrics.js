import { useEffect, useMemo, useState } from 'react'

const normalize = (value) => String(value || '')
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/\s+/g, ' ')
  .trim()

const metricKey = (row) => normalize(row.symbol)
  ? `symbol:${normalize(row.symbol)}`
  : `fund:${String(row.fundId || row.regNo || '')}`

export function useGoldPortfolioMetrics(rows, enabled = true) {
  const [snapshot, setSnapshot] = useState(null)
  const [underlying, setUnderlying] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    if (!enabled) return undefined
    const timer = window.setInterval(() => setRefreshVersion((version) => version + 1), 60 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [enabled])

  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    Promise.allSettled([
      fetch('/api/gold-portfolios/latest', { headers: { Accept: 'application/json' } })
        .then((response) => response.ok ? response.json() : Promise.reject(new Error('gold portfolio unavailable'))),
      fetch('/api/gold-underlying-bubbles', { headers: { Accept: 'application/json' } })
        .then((response) => response.ok ? response.json() : Promise.reject(new Error('gold underlying unavailable'))),
    ])
      .then(([portfolio, prices]) => {
        if (!cancelled) {
          setSnapshot(portfolio.status === 'fulfilled' ? portfolio.value : null)
          setUnderlying(prices.status === 'fulfilled' ? prices.value : null)
        }
      })
      .finally(() => { if (!cancelled) setLoaded(true) })
    return () => { cancelled = true }
  }, [enabled, refreshVersion])

  return useMemo(() => {
    if (!enabled) return rows
    const byKey = new Map()
    const previousByKey = new Map()
    for (const item of snapshot?.rows || []) {
      byKey.set(metricKey(item), item)
      if (item.fundId) byKey.set(`fund:${String(item.fundId)}`, item)
    }
    for (const item of snapshot?.previousRows || []) {
      previousByKey.set(metricKey(item), item)
      if (item.fundId) previousByKey.set(`fund:${String(item.fundId)}`, item)
    }
    return rows.map((row) => {
      const item = byKey.get(metricKey(row)) || byKey.get(`fund:${String(row.regNo || '')}`)
      const previousItem = previousByKey.get(metricKey(row)) || previousByKey.get(`fund:${String(row.regNo || '')}`)
      const barPct = item?.goldBarAssetPct ?? null
      const coinPct = item?.goldCoinAssetPct ?? null
      const previousBarPct = previousItem?.goldBarAssetPct ?? null
      const previousCoinPct = previousItem?.goldCoinAssetPct ?? null
      const hasNewPortfolioReport = Boolean(
        item?.status === 'ok' && previousItem?.status === 'ok' && item?.reportEndDate
        && previousItem?.reportEndDate && item.reportEndDate !== previousItem.reportEndDate
      )
      const hasAllocation = item?.status === 'ok' && (barPct != null || coinPct != null)
      const intrinsicBubble = hasAllocation && underlying
        ? ((barPct || 0) / 100) * underlying.goldBarBubblePct + ((coinPct || 0) / 100) * underlying.goldCoinBubblePct
        : null
      const totalGoldBubble = row.marketBubble != null && intrinsicBubble != null
        ? row.marketBubble + intrinsicBubble
        : null
      const usdToman = Number(underlying?.prices?.USD?.price)
      const impliedDollarRate = Number.isFinite(usdToman) && Number.isFinite(totalGoldBubble)
        ? usdToman * (1 + totalGoldBubble / 100)
        : null
      return {
        ...row,
        goldBarAssetPct: barPct,
        goldCoinAssetPct: coinPct,
        previousGoldBarAssetPct: previousBarPct,
        previousGoldCoinAssetPct: previousCoinPct,
        goldBarAssetPctChange: hasNewPortfolioReport && barPct != null && previousBarPct != null ? barPct - previousBarPct : null,
        goldCoinAssetPctChange: hasNewPortfolioReport && coinPct != null && previousCoinPct != null ? coinPct - previousCoinPct : null,
        goldPortfolioReportDate: item?.reportEndDate ?? null,
        goldPortfolioRequestedDate: item?.requestedReportEndDate ?? snapshot?.requestedReportEndDate ?? null,
        previousGoldPortfolioReportDate: previousItem?.reportEndDate ?? null,
        previousGoldPortfolioRequestedDate: previousItem?.requestedReportEndDate ?? snapshot?.previousRequestedReportEndDate ?? null,
        goldPortfolioHasNewReport: hasNewPortfolioReport,
        goldPortfolioStatus: item?.status ?? null,
        goldPortfolioStatusDetail: item?.statusDetail ?? null,
        goldPortfolioSourceUrl: item?.sourceUrl ?? null,
        goldPortfolioLoading: !loaded,
        goldBarUnderlyingBubble: underlying?.goldBarBubblePct ?? null,
        goldCoinUnderlyingBubble: underlying?.goldCoinBubblePct ?? null,
        goldBarPriceDate: underlying?.imePrices?.GoldBar?.source_date ?? null,
        goldCoinPriceDate: underlying?.imePrices?.GoldCoin?.source_date ?? null,
        goldUsdPriceDate: underlying?.prices?.USD?.source_date ?? null,
        goldOuncePriceDate: underlying?.prices?.XAUUSD?.source_date ?? null,
        intrinsicBubble,
        totalGoldBubble,
        impliedDollarRate,
        impliedDollarSourceDate: underlying?.prices?.USD?.source_date ?? null,
        goldAssetImpliedDollars: underlying?.impliedDollarAssets ?? null,
      }
    })
  }, [enabled, loaded, rows, snapshot, underlying])
}
