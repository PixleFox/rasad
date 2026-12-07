import { useEffect, useState } from 'react'
import { isFundMarketOpen } from '../lib/marketHours'

export function useLiveFundRefresh(enabled = true) {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!enabled) return undefined
    const refresh = () => {
      if (document.visibilityState === 'visible' && isFundMarketOpen()) {
        setVersion((value) => value + 1)
      }
    }
    const timer = window.setInterval(refresh, 10000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [enabled])
  return version
}
