import { useState, useEffect, useRef } from 'react'
import { fetchRangeReturns, fetchFundCompare, todayISO, monthsBeforeISO, shiftISO, daysBetween } from '../lib/fipiran'
import { useLiveFundRefresh } from './useLiveFundRefresh'

export function useRankingData(options = {}) {
  const initialEndISO = options.endISO || todayISO()
  const initialStartISO = options.startISO || monthsBeforeISO(initialEndISO, 1)
  const [startISO, setStartISOState] = useState(() => initialStartISO)
  const [endISO, setEndISOState]     = useState(() => initialEndISO)
  const [requestVersion, setRequestVersion] = useState(0)

  const [currentFunds, setCurrentFunds] = useState([])
  const [priorFunds, setPriorFunds]     = useState([])
  const [startDate, setStartDate]       = useState(null)
  const [endDate, setEndDate]           = useState(null)
  const [coverage, setCoverage]         = useState(null)
  const [loading, setLoading]           = useState(true)
  const [error, setError]               = useState(null)
  const hasLoadedRef = useRef(false)
  const storedOnly = Boolean(options.storedOnly)
  const rankSnapshotOnly = Boolean(options.rankSnapshotOnly)
  const requestedRange = `${startISO}/${endISO}`
  const [settledRange, setSettledRange] = useState(null)
  const rangePending = hasLoadedRef.current && settledRange !== requestedRange
  const liveVersion = useLiveFundRefresh(endISO === todayISO() && !rangePending)

  useEffect(() => {
    let cancelled = false
    if (!hasLoadedRef.current) setLoading(true)
    setError(null)

    const n = daysBetween(startISO, endISO)
    const priorEndISO   = startISO
    const priorStartISO = shiftISO(startISO, -n)

    Promise.all([
      fetchRangeReturns(startISO, endISO, { storedOnly, reuseLive: rangePending }),
      rankSnapshotOnly
        ? fetchFundCompare(startISO, { storedOnly, reuseLive: true })
        : fetchRangeReturns(priorStartISO, priorEndISO, { storedOnly }),
    ])
      .then(([curr, prior]) => {
        if (cancelled) return
        setCurrentFunds(curr.funds)
        setPriorFunds(prior.funds)
        setStartDate(curr.startDate)
        setEndDate(curr.endDate)
        setCoverage(curr.coverage)
        hasLoadedRef.current = true
      })
      .catch((e) => {
        if (cancelled) return
        setError(e.message || 'خطا در دریافت داده')
      })
      .finally(() => {
        if (cancelled) return
        setSettledRange(requestedRange)
        setLoading(false)
      })

    return () => { cancelled = true }
  }, [startISO, endISO, requestVersion, liveVersion, storedOnly, rankSnapshotOnly])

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

  return { currentFunds, priorFunds, startDate, endDate, coverage, loading, error, rangePending, startISO, endISO, setStartISO, setEndISO }
}
