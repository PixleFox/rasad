export const READ_DELAY_MS = 20_000
export const READ_FALLBACK_MS = 35_000
export const BANNER_COOLDOWN_MS = 24 * 60 * 60 * 1000
export const DISMISS_COOLDOWN_MS = 7 * BANNER_COOLDOWN_MS

const STORAGE_KEY = 'rasad.article-risk-prompt.v1'
let fallbackUntil = 0

export function shouldShowArticleRiskPrompt({ now, openedAt, suppressedUntil = 0, markerVisible, pageVisible = true, interacting = false, activeMs }) {
  const readingTime = activeMs ?? (now - openedAt)
  return pageVisible && !interacting && readingTime >= READ_DELAY_MS &&
    (markerVisible || readingTime >= READ_FALLBACK_MS) && now >= suppressedUntil
}

export function getRiskPromptSuppression(storage) {
  try {
    const saved = Number(storage?.getItem(STORAGE_KEY))
    return Math.max(fallbackUntil, Number.isFinite(saved) && saved > 0 ? saved : 0)
  } catch {
    return fallbackUntil
  }
}

export function suppressRiskPrompt(storage, now, dismissed = false) {
  const until = Math.max(getRiskPromptSuppression(storage), now + (dismissed ? DISMISS_COOLDOWN_MS : BANNER_COOLDOWN_MS))
  fallbackUntil = until
  try {
    storage?.setItem(STORAGE_KEY, String(until))
  } catch {
    // The current tab still respects the cap when persistent storage is blocked.
  }
}

const allowedEvents = new Set(['rasad_risk_prompt_view','rasad_risk_prompt_click','rasad_risk_prompt_dismiss','rasad_risk_prompt_start','rasad_risk_prompt_lead'])
export function trackRiskPrompt(event) {
  // Fixed campaign metadata only. No answers, phone, name, age, or report data.
  if (allowedEvents.has(event) && typeof window !== 'undefined' && typeof window.gtag === 'function') {
    try { window.gtag('event', event, { placement: 'article', creative: 'rasad_allocation_v2' }) } catch { /* Analytics is optional. */ }
  }
}
