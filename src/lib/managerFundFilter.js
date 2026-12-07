// Apply to both comparison dates before grouping/ranking managers.
export function filterManagerFunds(funds, excludeMarketMaking = false) {
  if (!excludeMarketMaking) return funds
  return funds.filter((fund) => Number(fund.type ?? fund.fundType) !== 11)
}
