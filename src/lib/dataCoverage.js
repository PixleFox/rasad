const DATA_SOURCE_LABELS = {
  fipiran: 'فیپیران',
  tsetmc: 'TSETMC',
  codal: 'کدال',
  rasad: 'محاسبه رصد',
}

const sourceLabel = (value) => {
  const normalized = String(value || '').trim().toLowerCase()
  if (!normalized) return null
  if (normalized.includes('tsetmc')) return DATA_SOURCE_LABELS.tsetmc
  if (normalized.includes('codal') || normalized.includes('کدال')) return DATA_SOURCE_LABELS.codal
  if (normalized.includes('rasad')) return DATA_SOURCE_LABELS.rasad
  if (normalized.includes('fipiran') || normalized.includes('فیپیران')) return DATA_SOURCE_LABELS.fipiran
  return null
}

// Count permanent fund identities, never names. Missing observations stay in
// the catalog and are reported as undated instead of being filtered out.
export function buildDataCoverage({
  funds = [],
  requestedDate = null,
  dataDate = null,
  lastReceivedAt = null,
  sources = [],
  calculated = false,
} = {}) {
  const rows = Array.isArray(funds) ? funds : []
  const effectiveDate = dataDate || rows.reduce(
    (latest, fund) => fund?.dataDate && fund.dataDate > latest ? fund.dataDate : latest,
    ''
  ) || null
  let current = 0
  let fallback = 0
  let undated = 0
  const sourceSet = new Set(sources.map(sourceLabel).filter(Boolean))

  for (const fund of rows) {
    const rowDate = fund?.returnValueSource === 'tsetmc-market'
      ? (fund?.returnValueDate || fund?.dataDate || null)
      : (fund?.dataDate || null)
    if (!rowDate) undated += 1
    else if (effectiveDate && rowDate === effectiveDate) current += 1
    else fallback += 1

    ;[
      fund?.identitySource,
      fund?.unitsSource,
      fund?.navSource,
      fund?.aumSource,
      fund?.returnValueSource,
      fund?.rangeSource,
    ].forEach((source) => {
      const label = sourceLabel(source)
      if (label) sourceSet.add(label)
    })
  }
  if (rows.length && sourceSet.size === 0) sourceSet.add(DATA_SOURCE_LABELS.fipiran)
  if (calculated) sourceSet.add(DATA_SOURCE_LABELS.rasad)

  const total = rows.length
  return {
    requestedDate,
    dataDate: effectiveDate,
    lastReceivedAt,
    total,
    current,
    fallback,
    undated,
    sources: [...sourceSet],
    valid: total === current + fallback + undated,
  }
}
