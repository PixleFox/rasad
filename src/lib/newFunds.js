const isoDay = (value) => {
  const day = String(value || '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null
}

const shiftDay = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

const identity = (fund) => String(
  fund?.fundKey || fund?.id || fund?.insCode ||
  (fund?.regNo ? `${fund.regNo}:${fund.symbol || ''}` : '') ||
  `${fund?.name || ''}:${fund?.manager || ''}`
)

export function selectRecentlyInitiatedFunds(funds, today, windowDays = 45) {
  const end = isoDay(today)
  if (!end) return []
  const start = shiftDay(end, -Math.max(0, windowDays))
  const seen = new Set()
  return (funds || [])
    .filter((fund) => !fund?.isCharity)
    .filter((fund) => {
      const initiated = isoDay(fund?.initiationDate)
      return initiated && initiated >= start && initiated <= end
    })
    .sort((a, b) => String(b.initiationDate).localeCompare(String(a.initiationDate)))
    .filter((fund) => {
      const key = identity(fund)
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
}

export const newFundIdentity = identity
