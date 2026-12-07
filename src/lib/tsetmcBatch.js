let currentRequest = null

export async function fetchTsetmcLiveBatch(insCodes, timeoutMs = 45000) {
  const codes = [...new Set((insCodes || []).map(String).filter(Boolean))].sort()
  if (!codes.length) return {}
  const key = codes.join(',')
  const now = Date.now()
  if (currentRequest?.key === key && (currentRequest.pending || now - currentRequest.at < 8000)) return currentRequest.promise
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const promise = fetch('/api/tsetmc/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ insCodes: codes, view: 'flow' }),
    signal: controller.signal,
    cache: 'no-store',
  }).then(async (response) => {
    if (!response.ok) throw new Error(`TSETMC batch ${response.status}`)
    const payload = await response.json()
    return payload.items || {}
  }).catch((error) => {
    if (currentRequest?.promise === promise) currentRequest = null
    throw error
  }).finally(() => {
    clearTimeout(timer)
    if (currentRequest?.promise === promise) currentRequest.pending = false
  })
  currentRequest = { key, at: now, promise, pending: true }
  return promise
}
