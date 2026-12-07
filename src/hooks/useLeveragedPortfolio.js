import { useEffect, useMemo, useState } from 'react'

const normalize = (value) => String(value || '')
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/\s+/g, ' ')
  .trim()

export function useLeveragedPortfolio(fund, enabled = true) {
  const [snapshot, setSnapshot] = useState(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!enabled || loaded) return
    let cancelled = false
    fetch('/api/leveraged-portfolios/latest', { headers: { Accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('leveraged portfolio unavailable')))
      .then((payload) => { if (!cancelled) setSnapshot(payload) })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoaded(true) })
    return () => { cancelled = true }
  }, [enabled, loaded])

  return useMemo(() => {
    if (!enabled || !fund) return null
    const symbol = normalize(fund.symbol || fund.smallSymbolName)
    const fundId = String(fund.regNo || fund.fundId || '')
    const item = (snapshot?.rows || []).find((row) =>
      (symbol && normalize(row.symbol) === symbol) || (fundId && String(row.fundId) === fundId)
    )
    const previousCandidates = snapshot?.previousDistinctRows?.length
      ? snapshot.previousDistinctRows
      : (snapshot?.previousRows || [])
    const previousItem = previousCandidates.find((row) =>
      (symbol && normalize(row.symbol) === symbol) || (fundId && String(row.fundId) === fundId)
    )
    const hasNewReport = Boolean(
      item?.status === 'ok' && previousItem?.status === 'ok' && item?.reportEndDate
      && previousItem?.reportEndDate && item.reportEndDate !== previousItem.reportEndDate
    )
    const previousByHolding = new Map((previousItem?.holdings || []).map((holding) => [normalize(holding.name), holding]))
    const currentKeys = new Set((item?.holdings || []).map((holding) => normalize(holding.name)))
    const holdings = (item?.holdings || []).map((holding) => {
      const previousHolding = previousByHolding.get(normalize(holding.name))
      return {
        ...holding,
        previousQuantity: hasNewReport ? previousHolding?.quantity ?? 0 : null,
        previousAssetPct: hasNewReport ? previousHolding?.assetPct ?? 0 : null,
        quantityChange: hasNewReport ? Number(holding.quantity || 0) - Number(previousHolding?.quantity || 0) : null,
        assetPctChange: hasNewReport ? Number(holding.assetPct || 0) - Number(previousHolding?.assetPct || 0) : null,
        changeStatus: hasNewReport && !previousHolding ? 'new' : null,
      }
    })
    if (hasNewReport) {
      for (const previousHolding of previousItem?.holdings || []) {
        if (currentKeys.has(normalize(previousHolding.name))) continue
        holdings.push({
          ...previousHolding,
          quantity: 0,
          assetPct: 0,
          marketValue: null,
          previousQuantity: previousHolding.quantity,
          previousAssetPct: previousHolding.assetPct,
          quantityChange: -Number(previousHolding.quantity || 0),
          assetPctChange: -Number(previousHolding.assetPct || 0),
          changeStatus: 'exited',
        })
      }
    }
    holdings.sort((a, b) => Number(b.assetPct || 0) - Number(a.assetPct || 0) || Math.abs(Number(b.assetPctChange || 0)) - Math.abs(Number(a.assetPctChange || 0)))
    return {
      loading: !loaded,
      requestedReportEndDate: item?.requestedReportEndDate ?? snapshot?.requestedReportEndDate ?? null,
      reportEndDate: item?.reportEndDate ?? null,
      previousRequestedReportEndDate: previousItem?.requestedReportEndDate ?? snapshot?.previousRequestedReportEndDate ?? null,
      previousReportEndDate: previousItem?.reportEndDate ?? null,
      hasNewReport,
      isDateFallback: Boolean(item?.isDateFallback),
      status: item?.status ?? null,
      statusDetail: item?.statusDetail ?? null,
      holdingCount: item?.holdingCount ?? null,
      stockAssetPct: item?.stockAssetPct ?? null,
      sourceUrl: item?.sourceUrl ?? null,
      holdings,
    }
  }, [enabled, fund, loaded, snapshot])
}
