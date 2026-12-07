const tehranParts = (date = new Date()) => Object.fromEntries(
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value])
)

export const isFundMarketOpen = (date = new Date()) => {
  const parts = tehranParts(date)
  if (!['Sat', 'Sun', 'Mon', 'Tue', 'Wed'].includes(parts.weekday)) return false
  const minute = Number(parts.hour) * 60 + Number(parts.minute)
  return minute >= 8 * 60 + 30 && minute < 18 * 60
}
