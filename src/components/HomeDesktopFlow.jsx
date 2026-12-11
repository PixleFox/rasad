import { useEffect, useState } from 'react'
import CategoryFlowChart from './CategoryFlowChart'

const endpoint = '/data/home-desktop-flow.json'
// Only this homepage panel omits venture, private, and uncategorized funds.
const hiddenHomeTypes = new Set([12, 16, null])

function loadSnapshot() {
  return fetch(endpoint, { cache: 'no-store' }).then(async response => {
    if (!response.ok) throw new Error('snapshot unavailable')
    const data = await response.json()
    if (data.version !== 1 || !Array.isArray(data.categories) || !Number.isFinite(data.summary?.net) || !Number.isFinite(Date.parse(data.receivedAt))) throw new Error('invalid snapshot')
    return data
  })
}
const fa = (n) => Math.abs(n).toLocaleString('fa-IR', { maximumFractionDigits: 1 })
const jalali = (raw) => {
  const d=new Date(raw.slice(0,4)+'-'+raw.slice(4,6)+'-'+raw.slice(6,8)+'T09:00:00Z')
  return Number.isFinite(+d) ? new Intl.DateTimeFormat('fa-IR', {year:'numeric',month:'long',day:'numeric',timeZone:'Asia/Tehran'}).format(d) : 'نامشخص'
}

export default function HomeDesktopFlow() {
  const [snapshot,setSnapshot]=useState(null)
  const [failed,setFailed]=useState(false)
  useEffect(() => {
    let active=true
    const update=(promise) => promise.then(data=>{if(active){setSnapshot(data);setFailed(false)}}).catch(()=>{if(active)setFailed(true)})
    update(window.__rasadDesktopFlowSnapshot || loadSnapshot())
    const refresh=setInterval(() => {if(document.visibilityState==='visible')update(loadSnapshot())},45000)
    return () => { active=false; clearInterval(refresh) }
  },[])
  useEffect(() => {
    if (snapshot && !performance.getEntriesByName('rasad-desktop-flow-visible').length) {
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const mark=performance.mark('rasad-desktop-flow-visible')
        const card=document.querySelector('.rasad-desktop-flow-card')
        if(card)card.dataset.flowMilliseconds=String(Math.round(mark.startTime))
      }))
    }
  },[snapshot])
  const sessions=snapshot?.sessions?.map(jalali) || []
  const timestamp=snapshot && new Date(snapshot.receivedAt)
  const age=snapshot && Date.now()-Number(timestamp)
  const sessionText = !sessions.length ? 'جلسهٔ مؤثر نامشخص' : sessions.length === 1 ? `جلسهٔ ${sessions[0]}` : `چند جلسه: ${sessions.join('، ')}`
  const dataNote = snapshot ? `${sessionText}${sessions.length && snapshot.undated ? ' (بخشی بدون تاریخ جلسه)' : ''} · ${failed || age > 180000 ? 'آخرین دادهٔ ذخیره‌شده' : 'دریافت'}: ${timestamp.toLocaleString('fa-IR', { timeZone:'Asia/Tehran', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' })} تهران` : null
  const coverageNote = snapshot ? `پوشش: ${fa(snapshot.available)} از ${fa(snapshot.requested)} نماد` : null
  const formatNumber = (value) => {
    const digits = Math.abs(value) >= 100 ? 0 : 1
    return value.toLocaleString('fa-IR', { maximumFractionDigits: digits, minimumFractionDigits: digits })
  }
  const categories = snapshot?.categories.filter(({ type }) => !hiddenHomeTypes.has(type)) ?? []
  const summary = categories.reduce((total, item) => ({
    inflow: total.inflow + item.inflow,
    outflow: total.outflow + item.outflow,
    net: total.net + item.net,
  }), { inflow: 0, outflow: 0, net: 0 })
  return (
    <section dir="rtl" className="rasad-desktop-flow-card font-dana text-right" aria-labelledby="rasad-desktop-flow-title">
      <div className="mb-2 flex items-end justify-between gap-3">
        <h2 id="rasad-desktop-flow-title" className="text-2xl font-black text-white">جریان پول <span className="text-neon-cyan">زنده</span> صندوق‌ها</h2>
        <a href="/live-flow" className="text-xs font-bold text-neon-cyan hover:text-white">دیدن جدول جریان پول ←</a>
      </div>
      {snapshot ? (
        <div className="rasad-desktop-full-chart">
          <CategoryFlowChart categories={categories} summary={summary} dataNote={dataNote} coverageNote={coverageNote} compactHome instant maxBarHeight={75} formatNumber={formatNumber} />
        </div>
      ) : <p role="status" className="rounded-2xl border border-white/10 p-6 text-sm text-text-muted">{failed?'دادهٔ جریان پول فعلاً در دسترس نیست.':'در حال دریافت دادهٔ بازار…'}</p>}
    </section>
  )
}
