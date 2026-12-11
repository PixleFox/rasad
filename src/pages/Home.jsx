import { lazy, Suspense, useSyncExternalStore } from 'react'
import Hero from '../components/Hero'
import HomeDesktopFlow from '../components/HomeDesktopFlow'
import Features from '../components/Features'
import HomeTrust from '../components/HomeTrust'
import Stats from '../components/Stats'
import TopFunds from '../components/TopFunds'

const mobileHomeCss = `
.rasad-home-mobile-rank,.rasad-home-flow-brief { display:none }
@media(max-width:767px) {
  .rasad-home-hero { min-height:0; overflow:visible; z-index:2 }
  .rasad-home-hero-content { padding: 5.5rem 1rem 1.6rem; transform:none!important; opacity:1!important }
  .rasad-home-title { margin-bottom:1rem; font-size:clamp(1.5rem,6vw,2.05rem); line-height:1.42 }
  .rasad-home-search-input { height:3.4rem; padding-inline-start:2.6rem; padding-inline-end:4.55rem; font-size:16px }
  .rasad-home-search-submit { top:.4rem; left:.4rem; height:2.6rem; min-width:0; padding:0 .55rem }
  .rasad-home-search-icon { right:.8rem }
  .rasad-home-hero-actions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.5rem; margin-top:.7rem }
  .rasad-home-hero-actions a { width:100%; padding-inline:.3rem; height:2.85rem }
  .rasad-home-rank { padding:2.5rem .75rem; scroll-margin-top:4.5rem }
  .rasad-home-rank-controls { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.65rem; width:100% }
  .rasad-home-rank-controls input { width:100%; min-width:0; min-height:44px }
  .rasad-home-rank button { min-height:44px }
  .rasad-home-rank-table-data { display:none }
  .rasad-home-mobile-rank,.rasad-home-flow-brief { display:block }
  .rasad-home-mobile-rank li+li { border-top:1px solid rgba(255,255,255,.09) }
  .rasad-home-mobile-rank summary,.rasad-home-flow-brief summary { cursor:pointer; min-height:44px; padding:.6rem .75rem; color:#a4b7cc; font-size:.75rem }
  .rasad-home-mobile-rank .rasad-home-row-head { display:grid; grid-template-columns:1.65rem minmax(0,1fr) auto; gap:.45rem; align-items:start; padding:.75rem .75rem 0; }
  .rasad-home-mobile-rank .rasad-home-row-date { display:block; margin:.2rem 2.85rem 0 .75rem; color:#a4b7cc; font-size:.72rem }
  .rasad-home-mobile-rank a { line-height:1.52; overflow-wrap:anywhere }
  .rasad-home-flow-original { display:none }
  .rasad-home-flow-brief li+li { border-top:1px solid rgba(255,255,255,.08) }
}
`

const desktopFlowCss = `
@media(min-width:1024px) {
 .rasad-home-hero:has(.rasad-hero-flow-grid){min-height:690px;height:auto}
 .rasad-home-hero-content:has(.rasad-hero-flow-grid){max-width:1560px}
 .rasad-hero-flow-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(16px,2.2vw,36px);align-items:center}
 .rasad-hero-flow-search,.rasad-desktop-flow-card{min-width:0}
 .rasad-hero-flow-search h1{white-space:normal;font-size:clamp(1.65rem,2.5vw,2.8rem);line-height:1.3}
 .rasad-desktop-flow-card{width:100%}
 .rasad-desktop-full-chart{container-type:inline-size}
 .rasad-desktop-full-chart>section{width:100%;margin:0}
 .rasad-desktop-full-chart>section>div:first-child{display:grid;grid-template-columns:minmax(0,.83fr) minmax(0,1.17fr);align-items:center;gap:5px;padding:6px 7px}
 .rasad-desktop-full-chart>section>div:first-child>div:nth-child(2){width:100%;gap:5px}
 .rasad-desktop-full-chart>section>div:first-child>div:nth-child(2)>div{min-width:0;padding:3px 7px}
 .rasad-desktop-full-chart>section>div:first-child strong{font-size:clamp(14px,2.9cqi,20px);line-height:1.15}
 .rasad-desktop-full-chart>section>div:nth-child(2){padding:3px 7px 4px}
 .rasad-desktop-full-chart>section>div:nth-child(2)>div{height:auto;gap:2px}
 .rasad-desktop-full-chart>section>div:nth-child(2)>div>div{grid-template-rows:99px 1px 99px 68px}
 .rasad-desktop-full-chart [title*=" میلیارد تومان"]:not([title*="خالص"]){max-width:70%}
 .rasad-desktop-full-chart span:has(>bdi):not([aria-hidden]) bdi,
 .rasad-desktop-full-chart [title*="خالص"] strong bdi{font-size:clamp(10px,2.45cqi,16px);font-variant-numeric:tabular-nums;white-space:nowrap}
 .rasad-desktop-full-chart [title*="خالص"]{min-height:0;height:100%;padding:2px 0}
 .rasad-desktop-full-chart [title*="خالص"]>div:first-of-type{font-size:clamp(9px,1.9cqi,12px);line-height:1.08;overflow-wrap:anywhere;display:block;overflow:visible;min-height:0}
 .rasad-desktop-full-chart [title*="خالص"]>div:last-child{flex-direction:column;align-items:center;gap:0;line-height:1}
 .rasad-desktop-full-chart [title*="خالص"]>div:last-child>span{font-size:8px}
 .rasad-desktop-full-chart>section>div:first-child>div:first-child .grid{display:none}
 .rasad-desktop-full-chart>section>div:first-child h2{font-size:16px;line-height:1.2}
 .rasad-desktop-full-chart>section>div:first-child p{margin-top:1px;font-size:10px;line-height:1.3}
 .rasad-desktop-full-chart>section>div:first-child strong{margin-top:1px}
 .rasad-desktop-full-chart>section>div:nth-child(2)>div>div>div:last-child{padding-top:3px}
 .rasad-desktop-full-chart>section>details{margin:0 7px 6px;padding:3px 8px}

}
`

const mq = '(min-width: 1024px)'
const getDesktop = () => window.matchMedia(mq).matches
const watchDesktop = (notify) => {
  const match=window.matchMedia(mq)
  match.addEventListener('change',notify)
  return () => match.removeEventListener('change',notify)
}

const HomeLiveFlow = lazy(() => import('./LiveFlow'))

export default function Home() {
  const desktop=useSyncExternalStore(watchDesktop,getDesktop,()=>false)
  return (
    <main>
      <style>{mobileHomeCss + desktopFlowCss}</style>
      <Hero desktopFlow={desktop ? <HomeDesktopFlow /> : undefined} />
      {!desktop && <Suspense fallback={null}><HomeLiveFlow chartOnly /></Suspense>}
      <Stats />
      <TopFunds />
      <Features />
      <HomeTrust />
    </main>
  )
}
