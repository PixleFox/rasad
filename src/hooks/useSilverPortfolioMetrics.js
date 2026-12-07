import { useEffect, useMemo, useState } from 'react'

const normalize = (value) => String(value || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim()
const keyOf = (row) => normalize(row.symbol) ? `symbol:${normalize(row.symbol)}` : `fund:${String(row.fundId || row.regNo || '')}`

export function useSilverPortfolioMetrics(rows, enabled = true) {
  const [snapshot, setSnapshot] = useState(null)
  const [underlying, setUnderlying] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!enabled) return undefined
    const timer = window.setInterval(() => setVersion((value) => value + 1), 60 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [enabled])

  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    Promise.allSettled([
      fetch('/api/silver-portfolios/latest').then((response) => response.ok ? response.json() : Promise.reject()),
      fetch('/api/silver-underlying-bubble').then((response) => response.ok ? response.json() : Promise.reject()),
    ]).then(([portfolio, price]) => {
      if (cancelled) return
      setSnapshot(portfolio.status === 'fulfilled' ? portfolio.value : null)
      setUnderlying(price.status === 'fulfilled' ? price.value : null)
    }).finally(() => { if (!cancelled) setLoaded(true) })
    return () => { cancelled = true }
  }, [enabled, version])

  return useMemo(() => {
    const current = new Map()
    const previous = new Map()
    for (const item of snapshot?.rows || []) {
      current.set(keyOf(item), item)
      if (item.fundId) current.set(`fund:${item.fundId}`, item)
    }
    for (const item of snapshot?.previousRows || []) {
      previous.set(keyOf(item), item)
      if (item.fundId) previous.set(`fund:${item.fundId}`, item)
    }
    return rows.map((row) => {
      const item = current.get(keyOf(row)) || current.get(`fund:${row.regNo || ''}`)
      const prior = previous.get(keyOf(row)) || previous.get(`fund:${row.regNo || ''}`)
      const allocation = item?.silverBarAssetPct ?? null
      const priorAllocation = prior?.silverBarAssetPct ?? null
      const hasAllocation = item?.status === 'ok' && allocation != null
      const intrinsicBubble = hasAllocation && Number.isFinite(underlying?.silverBarBubblePct)
        ? allocation / 100 * underlying.silverBarBubblePct
        : null
      const totalSilverBubble = row.marketBubble != null && intrinsicBubble != null
        ? row.marketBubble + intrinsicBubble
        : null
      const usd = Number(underlying?.prices?.USD?.price)
      return {
        ...row,
        silverBarAssetPct: allocation,
        previousSilverBarAssetPct: priorAllocation,
        silverBarAssetPctChange: item?.reportEndDate && prior?.reportEndDate && item.reportEndDate !== prior.reportEndDate
          && allocation != null && priorAllocation != null ? allocation - priorAllocation : null,
        silverPortfolioReportDate: item?.reportEndDate ?? null,
        silverPortfolioRequestedDate: item?.requestedReportEndDate ?? snapshot?.requestedReportEndDate ?? null,
        previousSilverPortfolioReportDate: prior?.reportEndDate ?? null,
        silverPortfolioStatus: item?.status ?? null,
        silverPortfolioStatusDetail: item?.statusDetail ?? null,
        silverPortfolioSourceUrl: item?.sourceUrl ?? null,
        silverPortfolioLoading: !loaded,
        silverUnderlyingBubble: underlying?.silverBarBubblePct ?? null,
        silverPriceDate: underlying?.imePrice?.source_date ?? null,
        silverUsdPriceDate: underlying?.prices?.USD?.source_date ?? null,
        silverOuncePriceDate: underlying?.prices?.XAGUSD?.source_date ?? null,
        intrinsicBubble,
        totalSilverBubble,
        impliedDollarRate: Number.isFinite(usd) && Number.isFinite(totalSilverBubble) ? usd * (1 + totalSilverBubble / 100) : null,
      }
    })
  }, [loaded, rows, snapshot, underlying])
}
