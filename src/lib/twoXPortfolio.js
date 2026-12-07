export const twoXPortfolioPage = {
  path: '/two-x-fund-portfolio/',
  title: 'پورتفوی صندوق دو ایکس',
  description: 'آخرین پورتفوی صندوق اهرمی دوایکس (سهامی اهرمی شاخصی کیان)؛ نمودار ترکیب دارایی، جدول نمادها، ارزش بازار، وزن سهام و تغییر وزن نسبت به گزارش قبلی کدال.',
}

export const normalizeHoldingText = (value) => String(value ?? '')
  .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c]+/g, '').toLowerCase()

function number(value) {
  return value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null
}

function holdingMap(holdings) {
  return new Map(holdings.map((holding) => [normalizeHoldingText(holding.symbol || holding.name), {
    ...holding,
    assetPct: number(holding.assetPct),
    quantity: number(holding.quantity),
    marketValue: number(holding.marketValue),
  }]).filter(([key]) => key))
}

export function buildTwoXPortfolio(payload) {
  const isTwoX = (row) => String(row.fundId) === '12433'
  const report = payload?.rows?.find(isTwoX)
  if (report?.status !== 'ok' || !report.reportEndDate || !report.holdings?.length) return null
  const previousReport = [payload.previousDistinctRows, payload.previousRows].flatMap((rows) => rows || [])
    .find((row) => isTwoX(row) && row.status === 'ok' && row.holdings?.length && row.reportEndDate && row.reportEndDate < report.reportEndDate)
  const current = holdingMap(report.holdings)
  const previous = holdingMap(previousReport?.holdings || [])
  const holdings = [...current].map(([key, row]) => {
    const old = previous.get(key)
    const previousWeight = previousReport ? (old ? old.assetPct : 0) : null
    return {
      ...row, key, previousWeight,
      delta: row.assetPct != null && previousWeight != null ? row.assetPct - previousWeight : null,
      change: previousReport && !old ? 'added' : null,
    }
  }).sort((a, b) => (b.assetPct ?? -1) - (a.assetPct ?? -1))
  const exits = [...previous].filter(([key]) => !current.has(key)).map(([key, row]) => ({
    ...row, key, previousWeight: row.assetPct, assetPct: 0, quantity: 0, marketValue: null,
    delta: row.assetPct == null ? null : -row.assetPct, change: 'exited',
  }))
  const stockWeight = number(report.stockAssetPct)
  const topFive = holdings.slice(0, 5)
  return {
    report, previousReport, holdings, exits, stockWeight,
    otherWeight: stockWeight != null && stockWeight >= 0 && stockWeight <= 100 ? 100 - stockWeight : null,
    topFiveWeight: topFive.length && topFive.every((row) => row.assetPct != null) ? topFive.reduce((sum, row) => sum + row.assetPct, 0) : null,
  }
}
