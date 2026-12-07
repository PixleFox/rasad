import { useEffect, useState } from 'react'
import { comparableRangeReturn } from '../lib/fundUnitAdjustments.js'
import { fetchFundList, fundIdentityKey, monthsBeforeISO, todayISO } from '../lib/fipiran'
import { useLiveFundRefresh } from './useLiveFundRefresh'

export function useLightRangeFunds() {
  const [startISO, setStartISO] = useState(() => monthsBeforeISO(todayISO(), 1))
  const [endISO, setEndISO] = useState(() => todayISO())
  const [state, setState] = useState({ funds: [], startDate: null, endDate: null, loading: true, error: null })
  const liveVersion = useLiveFundRefresh(endISO === todayISO())

  useEffect(() => {
    const controller = new AbortController()
    setState((current) => ({ ...current, loading: current.funds.length === 0, error: null }))
    const load = async () => {
      try {
        const end = await fetchFundList(endISO, { signal: controller.signal })
        if (controller.signal.aborted) return
        setState({ funds: end.funds, startDate: startISO, endDate: end.date, loading: false, error: null })
        const start = await fetchFundList(startISO, { signal: controller.signal })
        if (controller.signal.aborted) return
        const starts = new Map(start.funds.map((fund) => [fundIdentityKey(fund), fund]))
        const funds = end.funds.map((fund) => {
          const previous = starts.get(fundIdentityKey(fund))
          const startValue = Number(previous?.returnValue)
          const endValue = Number(fund.returnValue)
          return {
            ...fund,
            rangeReturn: startValue > 0 && endValue > 0 ? comparableRangeReturn(previous, fund, fundIdentityKey(fund)) : null,
          }
        })
        setState({ funds, startDate: start.date, endDate: end.date, loading: false, error: null })
      } catch (error) {
        if (error.name !== 'AbortError') setState((current) => ({ ...current, loading: false, error: current.funds.length ? null : error.message }))
      }
    }
    load()
    return () => controller.abort()
  }, [startISO, endISO, liveVersion])

  return { ...state, startISO, endISO, setStartISO, setEndISO }
}
