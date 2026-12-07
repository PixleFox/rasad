// Verified relationships survive source refreshes. Shميم -> Mehrgan was
// supplied by the site owner on 2026-11-29; never infer a mandate from a name.
const ownMarketMakers = {
  '64659064562132185': ['BFMصندوق سرمایه گذاری .ا.بازارگردانی مهرگان'],
}
const normalize = (name) => String(name || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c.\-ـ]/g, '').toLowerCase()

export function ownMarketMakerNames(fund) {
  return ownMarketMakers[String(fund?.code || fund?.insCode)] || []
}
export function isOwnMarketMaker(fund, holder) {
  return ownMarketMakerNames(fund).some((name) => normalize(name) === normalize(holder?.name))
}
export function excludeOwnMarketMakerRows(rows) {
  return rows.filter((row) => !isOwnMarketMaker(row.fund, row))
}
