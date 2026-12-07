import { useEffect, useState } from 'react'

let cachedRate = null
let inflight = null

const loadRate = (force = false) => {
  if (cachedRate && !force) return Promise.resolve(cachedRate)
  if (!inflight) {
    inflight = fetch('/api/exchange-rate')
      .then((response) => {
        if (!response.ok) throw new Error('exchange rate unavailable')
        return response.json()
      })
      .then((data) => { cachedRate = data; return data })
      .finally(() => { inflight = null })
  }
  return inflight
}

export function useExchangeRate() {
  const [rate, setRate] = useState(cachedRate)
  useEffect(() => {
    let active = true
    loadRate().then((data) => active && setRate(data)).catch(() => {})
    const timer = window.setInterval(() => {
      loadRate(true).then((data) => active && setRate(data)).catch(() => {})
    }, 60 * 60 * 1000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])
  return rate
}
