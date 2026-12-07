const numeric = (value) => value != null && Number.isFinite(Number(value))

export function pearsonFlowCorrelation(points, firstKey, secondKey) {
  const pairs = points
    .map((point) => [point.values?.[firstKey], point.values?.[secondKey]])
    .filter(([first, second]) => numeric(first) && numeric(second))
    .map(([first, second]) => [Number(first), Number(second)])
  if (pairs.length < 5) return { value: null, observations: pairs.length }
  const firstMean = pairs.reduce((sum, pair) => sum + pair[0], 0) / pairs.length
  const secondMean = pairs.reduce((sum, pair) => sum + pair[1], 0) / pairs.length
  let covariance = 0
  let firstVariance = 0
  let secondVariance = 0
  for (const [first, second] of pairs) {
    const firstDelta = first - firstMean
    const secondDelta = second - secondMean
    covariance += firstDelta * secondDelta
    firstVariance += firstDelta ** 2
    secondVariance += secondDelta ** 2
  }
  const denominator = Math.sqrt(firstVariance * secondVariance)
  return {
    value: denominator > 0 ? Math.max(-1, Math.min(1, covariance / denominator)) : null,
    observations: pairs.length,
  }
}

export function buildFlowCorrelationMatrix(points, categories) {
  return categories.map((row) => ({
    ...row,
    cells: categories.map((column) => ({
      key: column.key,
      ...pearsonFlowCorrelation(points, row.key, column.key),
    })),
  }))
}

export function buildRotationTargets(points, sourceKey, categories) {
  const exitPoints = points.filter((point) => numeric(point.values?.[sourceKey]) && Number(point.values[sourceKey]) < 0)
  return categories
    .filter((category) => category.key !== sourceKey)
    .map((category) => {
      const observed = exitPoints
        .map((point) => point.values?.[category.key])
        .filter(numeric)
        .map(Number)
      const inflows = observed.filter((value) => value > 0)
      const correlation = pearsonFlowCorrelation(points, sourceKey, category.key)
      return {
        ...category,
        exitDays: exitPoints.length,
        observedDays: observed.length,
        inflowDays: inflows.length,
        hitRate: observed.length ? (inflows.length / observed.length) * 100 : null,
        totalInflow: inflows.length ? inflows.reduce((sum, value) => sum + value, 0) : 0,
        averageInflow: inflows.length ? inflows.reduce((sum, value) => sum + value, 0) / inflows.length : null,
        correlation: correlation.value,
        correlationObservations: correlation.observations,
      }
    })
    .sort((first, second) => second.totalInflow - first.totalInflow)
}
