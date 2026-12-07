export function calculateClassicLeverageRatio({ totalNetAsset, issuedUnits, premiumNav } = {}) {
  const total = Number(totalNetAsset)
  const units = Number(issuedUnits)
  const nav = Number(premiumNav)
  const premiumNetAsset = units * nav

  if (!(total > 0) || !(units > 0) || !(nav > 0) || !(premiumNetAsset > 0)) return null

  const ratio = total / premiumNetAsset
  return Number.isFinite(ratio) && ratio >= 1 ? ratio : null
}
