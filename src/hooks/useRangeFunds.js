import { useState, useEffect, useRef } from 'react'
import { fetchRangeReturns, todayISO, monthsBeforeISO } from '../lib/fipiran'
import { useLiveFundRefresh } from './useLiveFundRefresh'

// Shared loader for the range-based fund pages: fetches the [start, end]
// snapshot pair and exposes the enriched END funds plus range state.
export function useRangeFunds(options = {}) {
  const {
    useEtfMarketReturns = false,
    etfMarketTypes = null,
    marketPriceField = 'pDrCotVal',
    storedOnly = false,
    fundType = null,
  } = options
  const etfMarketTypesKey = Array.isArray(etfMarketTypes) ? etfMarketTypes.join(',') : ''
  const [startISO, setStartISOState] = useState(() => monthsBeforeISO(todayISO(), 1))
  const [endISO, setEndISOState] = useState(() => todayISO())
  const [requestVersion, setRequestVersion] = useState(0)
  const [funds, setFunds] = useState([])
  const [startDate, setStartDate] = useState(null)
  const [endDate, setEndDate] = useState(null)
  const [coverage, setCoverage] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const hasLoadedRef = useRef(false)
  const requestedRange = `${startISO}/${endISO}`
  const [settledRange, setSettledRange] = useState(null)
  const rangePending = storedOnly && hasLoadedRef.current && settledRange !== requestedRange
  const liveVersion = useLiveFundRefresh(endISO === todayISO() && !rangePending)

  useEffect(() => {
    let cancelled = false
    if (!hasLoadedRef.current) setLoading(true)
    setError(null)
    fetchRangeReturns(startISO, endISO, {
      useEtfMarketReturns,
      etfMarketTypes,
      marketPriceField,
      storedOnly,
      fundType,
      reuseLive: rangePending,
    })
      .then((res) => {
        if (cancelled) return
        setFunds(res.funds)
        setStartDate(res.startDate)
        setEndDate(res.endDate)
        setCoverage(res.coverage)
        hasLoadedRef.current = true
      })
      .catch((e) => {
        if (cancelled) return
        setError(storedOnly && rangePending ? (e.message || 'خطا در دریافت داده') : funds.length ? null : (e.message || 'خطا در دریافت داده'))
      })
      .finally(() => {
        if (cancelled) return
        setSettledRange(requestedRange)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [startISO, endISO, useEtfMarketReturns, etfMarketTypesKey, marketPriceField, requestVersion, liveVersion, storedOnly, fundType])

  const setStartISO = (value) => {
    const next = typeof value === 'function' ? value(startISO) : value
    if (next === startISO) setRequestVersion((version) => version + 1)
    else setStartISOState(next)
  }
  const setEndISO = (value) => {
    const next = typeof value === 'function' ? value(endISO) : value
    if (next === endISO) setRequestVersion((version) => version + 1)
    else setEndISOState(next)
  }

  return { funds, startDate, endDate, coverage, loading, error, rangePending, startISO, endISO, setStartISO, setEndISO }
}
