export const isoDate = (day) => String(day).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
export const inRange = (date, start, end) => date >= start && date <= end

function valueBT(units, price) {
  return units != null && Number.isFinite(price) && price > 0 ? units * price / 1e10 : null
}

export function holderChanges(fund, { days, snapshots, prices = {} }, onlyHolder, mode) {
  const rows = []
  const comparableDays = []
  for (const [index, day] of days.entries()) {
    const current = snapshots[day]
    if (!current) continue
    const priorDay = days[index + 1]
    const prior = snapshots[priorDay]
    if (mode === 'holdings' || prior) {
      if (prior && prices[day] > 0) comparableDays.push(isoDate(day))
      const keys = onlyHolder ? [onlyHolder] : new Set([...Object.keys(current), ...Object.keys(prior || {})])
      for (const key of keys) {
        const after = current[key]
        const before = prior?.[key]
        if (!after && !before) continue
        const identity = { fund, key, day, name: (after || before)[0], ownership: after?.[2] ?? null }
        const afterValue = valueBT(after?.[1], prices[day])
        if (mode === 'holdings') {
          if (after) rows.push({ ...identity, afterValue, type: 'holding' })
          continue
        }
        const units = after && before ? after[1] - before[1] : null
        const percent = after && before ? Number((after[2] - before[2]).toFixed(6)) : null
        if (units === 0 && percent === 0) continue
        const type = !before ? 'enter' : !after ? 'exit' : units > 0 ? 'up' : units < 0 ? 'down' : 'percent'
        rows.push({
          ...identity, priorDay, afterValue, percent, type,
          beforeValue: valueBT(before?.[1], prices[priorDay]),
          changeValue: units === 0 ? 0 : valueBT(units, prices[day]),
        })
      }
    }
    if (mode === 'holdings') break
  }
  return { rows, comparableDays, missingDays: days.filter((day) => !snapshots[day]).map(isoDate) }
}

export function sumHolderChanges(rows) {
  let increases = 0
  let decreases = 0
  let valued = 0
  let unknown = 0
  for (const row of rows) {
    if (row.changeValue == null) {
      unknown += 1
      continue
    }
    valued += 1
    if (row.changeValue > 0) increases += row.changeValue
    if (row.changeValue < 0) decreases -= row.changeValue
  }
  return { increases, decreases, net: valued ? increases - decreases : null, valued, unknown }
}

export function compareValues(left, right, direction, collator) {
  if (left == null) return right == null ? 0 : 1
  if (right == null) return -1
  return direction * (typeof left === 'string' ? collator.compare(left, right) : left - right)
}

export function marketContext(clientType, flowPoints, dates) {
  let buys = 0
  let sells = 0
  let days = 0
  const matchedDates = new Set()
  for (const row of clientType || []) {
    const date = isoDate(row.recDate)
    if (!dates.has(date) || !Number.isFinite(row.buy_N_Value) || !Number.isFinite(row.sell_N_Value)) continue
    buys += row.buy_N_Value / 1e10
    sells += row.sell_N_Value / 1e10
    days += 1
    matchedDates.add(date)
  }
  const freshFlows = (flowPoints || []).filter((point) =>
    dates.has(point.date) && point.sourceDate === point.date && Number.isFinite(point.flowBT),
  )
  return {
    buys: days ? buys : null,
    sells: days ? sells : null,
    net: days ? buys - sells : null,
    days,
    matchedDates,
    flowDays: freshFlows.length,
    fundFlow: freshFlows.length ? freshFlows.reduce((sum, point) => sum + point.flowBT, 0) : null,
  }
}

export function holderFlowSeries(rows, weekly) {
  const buckets = new Map()
  for (const row of rows) {
    if (row.changeValue == null || row.changeValue === 0) continue
    const date = new Date(isoDate(row.day))
    if (weekly) date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 1) % 7)
    const time = date.getTime()
    const bucket = buckets.get(time) || { time, buy: 0, sell: 0 }
    if (row.changeValue > 0) bucket.buy += row.changeValue
    else bucket.sell += row.changeValue
    buckets.set(time, bucket)
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time)
    .map((bucket) => ({ ...bucket, net: bucket.buy + bucket.sell }))
}
