import { useEffect, useState } from 'react'
import { monthsBeforeISO, todayISO } from '../lib/fipiran'
import { useLiveFundRefresh } from './useLiveFundRefresh'

const cache = new Map()

export function useServerRankingData({ typeId, mode, subtype }) {
  const [startISO, setStartISO] = useState(() => monthsBeforeISO(todayISO(), 1))
  const [endISO, setEndISO] = useState(() => todayISO())
  const [state, setState] = useState({ rows: [], subtypeCounts: {}, startDate: null, endDate: null, loading: true, error: null })
  const liveVersion = useLiveFundRefresh(endISO === todayISO())

  useEffect(() => {
    const key = `${startISO}|${endISO}|${typeId}|${mode}|${subtype}`
    const cached = cache.get(key)
    if (cached && endISO !== todayISO()) {
      setState({ ...cached, loading: false, error: null })
      return undefined
    }
    const controller = new AbortController()
    setState((current) => ({ ...current, loading: current.rows.length === 0, error: null }))
    const params = new URLSearchParams({ start: startISO, end: endISO, type: String(typeId), mode, subtype })
    fetch(`/api/rankings?${params}`, { signal: controller.signal, cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('خطا در دریافت رتبه‌بندی')
        return response.json()
      })
      .then((payload) => {
        const next = { rows: payload.items || [], subtypeCounts: payload.subtypeCounts || {}, startDate: payload.startDate, endDate: payload.endDate }
        cache.set(key, next)
        setState({ ...next, loading: false, error: null })
      })
      .catch((error) => {
        if (error.name !== 'AbortError') {
          setState((current) => ({
            ...current,
            loading: false,
            error: current.rows.length ? null : error.message,
          }))
        }
      })
    return () => controller.abort()
  }, [startISO, endISO, typeId, mode, subtype, liveVersion])

  return { ...state, startISO, endISO, setStartISO, setEndISO }
}
