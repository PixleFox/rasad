export function getFundCapacityStatus({ issuedUnits, maxUnits, dataDate } = {}) {
  const issued = Number(issuedUnits)
  const maximum = Number(maxUnits)
  const sourceDate = Number(dataDate)
  const valid = Number.isInteger(issued) && issued > 0 &&
    Number.isInteger(maximum) && maximum > 0 &&
    Number.isInteger(sourceDate) && sourceDate > 0 &&
    issued <= maximum

  if (!valid) {
    return {
      valid: false,
      isAtCapacity: false,
      issuedUnits: issued > 0 ? issued : null,
      maxUnits: maximum > 0 ? maximum : null,
      remainingUnits: null,
      dataDate: sourceDate > 0 ? sourceDate : null,
    }
  }

  const remainingUnits = maximum - issued
  return {
    valid: true,
    isAtCapacity: remainingUnits === 0,
    issuedUnits: issued,
    maxUnits: maximum,
    remainingUnits,
    dataDate: sourceDate,
  }
}
