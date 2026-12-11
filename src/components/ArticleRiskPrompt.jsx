import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { getRiskPromptSuppression, shouldShowArticleRiskPrompt, suppressRiskPrompt, trackRiskPrompt } from '../lib/articleRiskPrompt'

import chartSvg from './riskRevolveChart.svg?raw'
import envelopeSvg from './riskRevolveEnvelope.svg?raw'
import { startRiskRevolve } from './riskRevolve'
import './riskRevolve.css'

function browserStorage() {
  try { return window.localStorage } catch { return undefined }
}

export default function ArticleRiskPrompt() {
  const marker = useRef(null)
  const close = useRef(null)
  const dialog = useRef(null)
  const preview = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('preview-risk') === '1'
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (preview) { setShown(true); return }
    const storage = browserStorage()
    const node = marker.current
    if (!node || getRiskPromptSuppression(storage) > Date.now()) return
    let visibleSince = document.visibilityState === 'visible' ? performance.now() : null
    let active = 0
    let reached = false
    let claimed = false
    const tick = () => {
      const pageVisible = document.visibilityState === 'visible'
      const p = performance.now()
      if (pageVisible && visibleSince === null) visibleSince = p
      if (!pageVisible && visibleSince !== null) { active += p - visibleSince; visibleSince = null }
      if (!pageVisible || claimed) return
      reached ||= node.getBoundingClientRect().top < window.innerHeight * .76
      const focused = document.activeElement
      const interacting = !!focused?.closest('form, [contenteditable="true"], [role="dialog"], dialog')
      if (!shouldShowArticleRiskPrompt({ now: Date.now(), activeMs: active + (visibleSince === null ? 0 : p - visibleSince),
        suppressedUntil: getRiskPromptSuppression(storage), markerVisible: reached, pageVisible, interacting })) return
      claimed = true
      suppressRiskPrompt(storage, Date.now())
      trackRiskPrompt('rasad_risk_prompt_view')
      setShown(true)
    }
    const interval = window.setInterval(tick, 500)
    document.addEventListener('visibilitychange', tick)
    tick()
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', tick) }
  }, [preview])

  useEffect(() => {
    const node = dialog.current
    if (!shown || !node || node.open) return
    node.showModal()
    close.current?.focus({ preventScroll: true })
    return startRiskRevolve(node)
  }, [shown])

  function dismiss() {
    if (!preview) {
      suppressRiskPrompt(browserStorage(), Date.now(), true)
      trackRiskPrompt('rasad_risk_prompt_dismiss')
    }
    if (dialog.current?.open) dialog.current.close()
    setShown(false)
  }

  return (
    <>
      <div ref={marker} tabIndex={-1} className="h-px outline-none" />
      {shown && (
        <dialog ref={dialog} dir="rtl" aria-labelledby="article-risk-title" aria-describedby="article-risk-description"
          className="rasad-revolve-dialog"
          onCancel={(event) => { event.preventDefault(); dismiss() }}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return
            const rect = event.currentTarget.getBoundingClientRect()
            if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss()
          }}>
          <div aria-hidden="true" dangerouslySetInnerHTML={{ __html: envelopeSvg }} />
          <section className="message-panel">
          <div className="toolbar">
            <button ref={close} type="button" onClick={dismiss} className="icon-action" aria-label="بستن پیام">
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <h2 id="article-risk-title">همین الان <strong>تست ریسک‌پذیری بده</strong></h2>
          <p id="article-risk-description" className="promise">و <strong>پرتفوی پیشنهادی</strong> سرمایه‌گذاری‌ات رو دریافت کن.</p>
          <div dangerouslySetInnerHTML={{ __html: chartSvg }} />
          <p className="free-note">ترکیب سبدت بعد از تست مشخص می‌شه. <span>رایگان · ۱۶ سؤال</span></p>
          <Link to={preview ? '/risk-assessment/' : '/risk-assessment/?from=article-risk'}
            onClick={() => {
              if (!preview) trackRiskPrompt('rasad_risk_prompt_click')
              dialog.current?.close()
              setShown(false)
            }}
            className="cta">شروع تست</Link>
          </section>
        </dialog>
      )}
    </>
  )
}
