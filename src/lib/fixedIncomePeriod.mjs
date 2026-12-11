const DAY = 86400000
function day(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return NaN
  const n = Date.parse(v + 'T00:00:00Z')
  return Number.isFinite(n) && new Date(n).toISOString().slice(0,10) === v ? n : NaN
}
export function payoutConfirmed(fund, evidence) {
  const row = evidence[String(fund.regNo)]
  if (!row?.source?.startsWith('https://')) return false
  if (fund.isETF) return !!row.insCode && String(fund.insCode) === row.insCode
  return fund.tradeMethod === 'issuance' && !row.insCode
}
export function fixedIncomePeriod(fund, from, to) {
  const empty = (title) => ({ value: null, annualized: null, title })
  if (fund.dividendDays > 0) return empty('برای صندوق سودپرداز، بازدهی در بازه در این ستون نمایش داده نمی‌شود.')
  if (fund.isETF && (fund.rangeSource !== 'market' || fund.returnValueBasis !== 'adjusted-index')) return empty('قیمت تعدیل‌شدهٔ بورس برای هر دو تاریخ در دسترس نیست.')
  const a = fund.rangeReturnStartDate, b = fund.rangeReturnEndDate
  const days = (day(b) - day(a))/DAY, lagA = (day(from) - day(a))/DAY, lagB = (day(to) - day(b))/DAY
  if (!(days > 0 && lagA >= 0 && lagA <= 3 && lagB >= 0 && lagB <= 3)) return empty('دادهٔ معتبر نزدیک به هر دو سر این بازه موجود نیست.')
  const value = fund.rangeReturn
  if (!Number.isFinite(value) || value <= -100) return empty('بازده قابل مقایسه برای این بازه در دسترس نیست.')
  const annualized = Math.expm1(Math.log1p(value / 100) * 365 / days) * 100
  const fmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {dateStyle:'short', timeZone:'UTC'})
  return { value, annualized: Number.isFinite(annualized) ? annualized : null, title: fmt.format(day(a))+' تا '+fmt.format(day(b)) }
}
