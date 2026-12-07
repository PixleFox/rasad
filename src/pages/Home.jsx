import { lazy, Suspense } from 'react'
import Hero from '../components/Hero'
import Features from '../components/Features'
import HomeTrust from '../components/HomeTrust'
import Stats from '../components/Stats'
import TopFunds from '../components/TopFunds'
import CTA from '../components/CTA'

const HomeLiveFlow = lazy(() => import('./LiveFlow'))

export default function Home() {
  return (
    <main>
      <Hero />
      <Suspense fallback={null}><HomeLiveFlow chartOnly /></Suspense>
      <Stats />
      <TopFunds />
      <Features />
      <HomeTrust />
      <CTA />
    </main>
  )
}
