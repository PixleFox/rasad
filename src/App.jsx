import { BrowserRouter, Routes, Route, Outlet, useLocation } from 'react-router-dom'
import { Component, lazy, Suspense } from 'react'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import ScrollToTop from './components/ScrollToTop'
import Seo from './components/Seo'

const Home = lazy(() => import('./pages/Home'))
const Aggregate = lazy(() => import('./pages/Aggregate'))
const FlowCorrelations = lazy(() => import('./pages/FlowCorrelations'))
const FixedIncome = lazy(() => import('./pages/FixedIncome'))
const MonthlyDividendFixedIncome = lazy(() => import('./pages/MonthlyDividendFixedIncome'))
const BankFixedIncome = lazy(() => import('./pages/BankFixedIncome'))
const InvestmentFundProfitCalculator = lazy(() => import('./pages/InvestmentFundProfitCalculator'))
const Equity = lazy(() => import('./pages/Equity'))
const Mixed = lazy(() => import('./pages/Mixed'))
const Commodity = lazy(() => import('./pages/Commodity'))
const GoldFundBubble = lazy(() => import('./pages/GoldFundBubble'))
const SilverFundBubble = lazy(() => import('./pages/SilverFundBubble'))
const Leveraged = lazy(() => import('./pages/Leveraged'))
const LeveragedPortfolio = lazy(() => import('./pages/LeveragedPortfolio'))
const TwoXPortfolio = lazy(() => import('./pages/TwoXPortfolio'))
const Index = lazy(() => import('./pages/Index'))
const Sector = lazy(() => import('./pages/Sector'))
const Managers = lazy(() => import('./pages/Managers'))
const ManagerDashboard = lazy(() => import('./pages/ManagerDashboard'))
const ManagerRankHistory = lazy(() => import('./pages/ManagerRankHistory'))
const Benchmark = lazy(() => import('./pages/Benchmark'))
const Marketing = lazy(() => import('./pages/Marketing'))
const B2BMarketing = lazy(() => import('./pages/B2BMarketing'))
const FundHolders = lazy(() => import('./pages/FundHolders'))
const MarketingFund = lazy(() => import('./pages/MarketingFund'))
const Comparison = lazy(() => import('./pages/Comparison'))
const About = lazy(() => import('./pages/About'))
const Blog = lazy(() => import('./pages/Blog'))
const BlogPost = lazy(() => import('./pages/BlogPost'))
const Ranking = lazy(() => import('./pages/Ranking'))
const Triggers = lazy(() => import('./pages/Triggers'))
const LiveFlow = lazy(() => import('./pages/LiveFlow'))
const MarketMakerFunds = lazy(() => import('./pages/MarketMakerFunds'))
const VentureFunds = lazy(() => import('./pages/VentureFunds'))
const OtherFunds = lazy(() => import('./pages/OtherFunds'))
const FundDetail = lazy(() => import('./pages/FundDetail'))
const AdminLeads = lazy(() => import('./pages/AdminLeads'))
const AdminData = lazy(() => import('./pages/AdminData'))
const Recommendation = lazy(() => import('./pages/Recommendation'))
const RiskMethodology = lazy(() => import('./pages/RiskMethodology'))
const Options = lazy(() => import('./pages/Options'))

function PageLoader() {
  return (
    <main className="min-h-[65vh] grid place-items-center px-4">
      <div className="flex items-center gap-3 text-neon-cyan font-dana" style={{ fontWeight: 800 }}>
        <span className="h-4 w-4 rounded-full border-2 border-neon-cyan/30 border-t-neon-cyan animate-spin" />
        در حال بارگذاری...
      </div>
    </main>
  )
}

class RouteErrorBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <main className="grid min-h-[65vh] place-content-center gap-4 px-4 text-center text-white">
      <p role="alert">بارگذاری صفحه انجام نشد.</p>
      <button type="button" className="rounded border border-neon-cyan/40 px-4 py-2" onClick={() => window.location.reload()}>بارگذاری دوباره</button>
    </main>
  }
}

function MainLayout() {
  const location = useLocation()
  return (
    <div className="min-h-screen min-w-0 overflow-x-clip bg-space pb-[calc(5rem+env(safe-area-inset-bottom))] font-dana xl:pb-0" dir="rtl">
      <Navbar />
      <RouteErrorBoundary key={location.pathname}>
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </RouteErrorBoundary>
      <Footer />
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Seo />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          {/* Standalone pages — no navbar/footer */}
          <Route path="/triggers" element={<Triggers />} />
          <Route path="/marketing/b2b" element={<B2BMarketing />} />

          {/* Main layout pages */}
          <Route element={<MainLayout />}>
            <Route path="/" element={<Home />} />
            <Route path="/aggregate" element={<Aggregate />} />
            <Route path="/aggregate/correlations" element={<FlowCorrelations />} />
            <Route path="/funds/fixed-income" element={<FixedIncome />} />
            <Route path="/best-monthly-dividend-fixed-income-funds" element={<MonthlyDividendFixedIncome />} />
            <Route path="/highest-bank-investment-fund-return" element={<BankFixedIncome />} />
            <Route path="/investment-fund-profit-calculator" element={<InvestmentFundProfitCalculator />} />
            <Route path="/funds/equity" element={<Equity />} />
            <Route path="/funds/mixed" element={<Mixed />} />
            <Route path="/funds/commodity" element={<Commodity />} />
            <Route path="/gold-fund-bubble" element={<GoldFundBubble />} />
            <Route path="/silver-fund-bubble" element={<SilverFundBubble />} />
            <Route path="/funds/leveraged" element={<Leveraged />} />
            <Route path="/leveraged-fund-portfolio" element={<LeveragedPortfolio />} />
            <Route path="/two-x-fund-portfolio" element={<TwoXPortfolio />} />
            <Route path="/funds/index-fund" element={<Index />} />
            <Route path="/funds/sector" element={<Sector />} />
            <Route path="/funds/market-maker" element={<MarketMakerFunds />} />
            <Route path="/funds/venture" element={<VentureFunds />} />
            <Route path="/funds/other" element={<OtherFunds />} />
            <Route path="/fund/:fundSlug" element={<FundDetail />} />
            <Route path="/live-flow" element={<LiveFlow />} />
            <Route path="/options" element={<Options />} />
            <Route path="/managers" element={<Managers />} />
            <Route path="/managers/rank-history" element={<ManagerRankHistory />} />
            <Route path="/benchmark" element={<Benchmark />} />
            <Route path="/benchmark/managers" element={<Benchmark variant="manager" />} />
            <Route path="/managers/:managerId" element={<ManagerDashboard />} />
            <Route path="/marketing" element={<Marketing />} />
            <Route path="/marketing/holders" element={<FundHolders />} />
            <Route path="/marketing/fund/:fundSlug" element={<MarketingFund />} />
            <Route path="/compare" element={<Comparison />} />
            <Route path="/about" element={<About />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<BlogPost />} />
            <Route path="/ranking" element={<Ranking />} />
            <Route path="/admin/leads" element={<AdminLeads />} />
            <Route path="/admin/data" element={<AdminData />} />
            <Route path="/recommendation" element={<Recommendation />} />
            <Route path="/risk-assessment" element={<Recommendation />} />
            <Route path="/risk-assessment/methodology" element={<RiskMethodology />} />
            <Route path="/risk-test" element={<Recommendation />} />
            <Route path="/risk-profile-test" element={<Recommendation />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
