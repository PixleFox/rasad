// Fipiran often returns a bare hostname (for example `fund.example.ir`).
// Browsers treat that value as a relative path unless we add a protocol.
export const normalizeFundWebsiteUrl = (value) => {
  const rawValue = Array.isArray(value) ? value.find(Boolean) : value
  const raw = String(rawValue || '').trim()
  if (!raw) return null

  if (/^[a-z][a-z\d+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) return null

  const candidate = /^https?:\/\//i.test(raw)
    ? raw
    : raw.startsWith('//')
      ? `https:${raw}`
      : `https://${raw}`

  try {
    const url = new URL(candidate)
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) return null
    return url.href
  } catch {
    return null
  }
}
