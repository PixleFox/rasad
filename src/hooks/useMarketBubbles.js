import { useEffect, useMemo, useState } from 'react'
import { fetchTsetmcQuality } from '../lib/fipiran'

const mergeQuality = (cached, live) => {
  if (!live || typeof live !== 'object') return cached ?? null
  if (!cached || typeof cached !== 'object') return live
  return Object.fromEntries([...new Set([...Object.keys(cached), ...Object.keys(live)])]
    .map((key) => [key, live[key] === null || live[key] === undefined ? cached[key] : live[key]]))
}

export function useMarketBubbles(rows) {
  const [prices, setPrices] = useState({})
  const [refreshVersion, setRefreshVersion] = useState(0)
  const codes = useMemo(
    () => rows.filter((row) => row.isETF && row.insCode).map((row) => row.insCode).sort().join(','),
    [rows]
  )

  useEffect(() => {
    if (!codes) return undefined
    const timer = window.setInterval(() => setRefreshVersion((version) => version + 1), 60 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [codes])

  useEffect(() => {
    if (!codes) return
    let cancelled = false
    const insCodes = codes.split(',')
    const controller = new AbortController()

    // Paint from our own database in one request. Live TSETMC refresh happens
    // progressively afterwards with bounded concurrency, so a 75-row table no
    // longer creates hundreds of simultaneous requests during page load.
    fetch(`/api/tsetmc-quality-cache?insCodes=${encodeURIComponent(insCodes.join(','))}`, {
      signal: controller.signal,
    })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (!cancelled && payload?.qualities) {
          setPrices((current) => ({ ...current, ...payload.qualities }))
        }
      })
      .catch(() => {})

    const timer = window.setTimeout(() => {
      let cursor = 0
      const worker = async () => {
        while (!cancelled && cursor < insCodes.length) {
          const code = insCodes[cursor]
          cursor += 1
          try {
            const quality = await fetchTsetmcQuality(code)
            // TSETMC occasionally returns a partial intraday object. Never let
            // that erase a valid persisted NAV/price and make bubble cells jump
            // from a real number to blank after the first paint.
            if (!cancelled) {
              setPrices((current) => ({ ...current, [code]: mergeQuality(current[code], quality) }))
            }
          } catch {
            if (!cancelled) setPrices((current) => Object.hasOwn(current, code) ? current : ({ ...current, [code]: null }))
          }
        }
      }
      Promise.all(Array.from({ length: Math.min(6, insCodes.length) }, worker)).catch(() => {})
    }, 1200)

    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [codes, refreshVersion])

  return useMemo(() => rows.map((row) => {
    if (!row.isETF || !row.insCode) return { ...row, marketBubble: null, marketBubbleLoading: false }
    const market = prices[row.insCode]
    const capacity = market?.capacityValid ? market : row
    return {
      ...row,
      marketBubble: market?.bubblePct ?? null,
      marketPrice: market?.pLastTrade ?? null,
      marketRedemptionNav: market?.pRedTran ?? null,
      marketBubbleLoading: !Object.hasOwn(prices, row.insCode),
      fundAtCapacity: capacity?.fundAtCapacity === true,
      fundIssuedUnits: capacity?.issuedUnits ?? null,
      fundMaxUnits: capacity?.maxUnits ?? null,
      fundCapacityDataDate: capacity?.capacityDataDate ?? null,
    }
  }), [rows, prices])
}
