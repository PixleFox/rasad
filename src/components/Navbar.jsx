import { normalizeSearch, useSearchSuggestions } from '../hooks/useSearchSuggestions'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  BarChart3,
  Building2,
  ChevronLeft,
  ChevronDown,
  CircleX,
  FolderSearch,
  Home,
  Landmark,
  Menu,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { computeManagers, fetchFundCompare, fundPagePath, todayISO } from '../lib/fipiran'

const menuItems = [
  {
    label: 'صندوق‌ها',
    sub: [
      { label: 'درآمد ثابت', to: '/funds/fixed-income', keywords: 'نرخ اعلامی fixed income' },
      { label: 'سهامی', to: '/funds/equity', keywords: 'equity سهام' },
      { label: 'مختلط', to: '/funds/mixed', keywords: 'mixed' },
      { label: 'کالایی', to: '/funds/commodity', keywords: 'طلا کالا commodity' },
      { label: 'اهرمی', to: '/funds/leveraged', keywords: 'leveraged' },
      { label: 'شاخصی', to: '/funds/index-fund', keywords: 'index شاخص' },
      { label: 'بخشی', to: '/funds/sector', keywords: 'sector' },
      { label: 'بازارگردانی', to: '/funds/market-maker', keywords: 'market maker' },
      { label: 'جسورانه', to: '/funds/venture', keywords: 'venture vc' },
      { label: 'سایر', to: '/funds/other', keywords: 'other' },
    ],
  },
  {
    label: 'تحلیل بازار',
    sub: [
      { label: 'اطلاعات تجمیعی', to: '/aggregate', keywords: 'aggregate جریان پول' },
      { label: 'رتبه‌بندی صندوق‌ها', to: '/ranking/', keywords: 'ranking رتبه بازدهی دارایی' },
      { label: 'مدیران صندوق‌ها', to: '/managers', keywords: 'مدیر مدیران شرکت' },
      { label: 'BenchMark AUM', to: '/benchmark', keywords: 'مقایسه رشد دارایی صندوق نمودار' },
      { label: 'حباب صندوق طلا', to: '/gold-fund-bubble/', keywords: 'حباب صندوق طلا امروز حباب nav حباب واقعی' },
      { label: 'حباب صندوق نقره', to: '/silver-fund-bubble/', keywords: 'حباب صندوق نقره شمش نقره nav' },
      { label: 'پورتفوی صندوق‌های اهرمی', to: '/leveraged-fund-portfolio/', keywords: 'سهام مشترک پورتفو leveraged portfolio' },
    ],
  },
  { label: 'جریان پول زنده', to: '/live-flow', keywords: 'live flow tsetmc جریان پول بازار' },
  {
    label: 'ابزارها',
    sub: [
      { label: 'سامانه مقایسه', to: '/compare', keywords: 'مقایسه compare' },
      { label: 'محاسبه سود صندوق', to: '/investment-fund-profit-calculator/', keywords: 'ماشین حساب سود صندوق ytm بانکی' },
      { label: 'آپشن؛ سود از صعود و ریزش', to: '/options', keywords: 'آپشن اختیار معامله call put کاورد کال' },
      { label: 'مارکتینگ صندوق‌ها', to: '/marketing', keywords: 'marketing بازاریابی کیفیت تابلو' },
    ],
  },
  { label: 'وبلاگ', to: '/blog', keywords: 'مقاله آموزش صندوق سرمایه گذاری' },
  { label: 'درباره ما', to: '/about', keywords: 'about تماس' },
]

const quickNav = [
  { label: 'خانه', to: '/', icon: Home },
  { label: 'صندوق‌ها', to: '/funds/fixed-income', icon: Landmark },
  { label: 'جستجو', action: 'search', icon: Search },
  { label: 'جریان پول', to: '/live-flow', icon: BarChart3 },
  { label: 'مدیران', to: '/managers', icon: Users },
]

const flattenItems = (items) =>
  items.flatMap((item) => item.sub ? item.sub.map((sub) => ({ ...sub, group: item.label })) : [item])

const mobileSections = [
  { title: 'صندوق‌ها', items: menuItems[0].sub },
  { title: 'تحلیل و ابزارها', items: [...menuItems[1].sub, menuItems[2], ...menuItems[3].sub, ...menuItems.slice(4)] },
]

const recommendationItem = { label: 'تست ریسک پذیری', to: '/risk-assessment/', keywords: 'آزمون ریسک پذیری تست ریسک سنجی ریسک سنجی پیشنهاد صندوق' }

function isTehranMarketOpen(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const hour = Number(parts.find((part) => part.type === 'hour')?.value)
  const minute = Number(parts.find((part) => part.type === 'minute')?.value)
  const minutes = hour * 60 + minute
  return minutes >= 8 * 60 + 30 && minutes < 17 * 60
}

function LiveMenuPulse() {
  const [open, setOpen] = useState(() => isTehranMarketOpen())
  useEffect(() => {
    const update = () => setOpen(isTehranMarketOpen())
    update()
    const timer = setInterval(update, 30000)
    return () => clearInterval(timer)
  }, [])
  if (!open) return null
  return <span className="h-1.5 w-1.5 rounded-full bg-neon-green shadow-[0_0_10px_rgba(0,255,157,0.9)] animate-pulse" />
}

function forceNavigate(to) {
  const url = new URL(to, window.location.origin)
  url.searchParams.set('__nav', Date.now().toString())
  window.location.assign(`${url.pathname}${url.search}${url.hash}`)
}

function HardLink({ to, onClick, children, ...props }) {
  const handleClick = (event) => {
    onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    forceNavigate(to)
  }
  return <a href={to} onClick={handleClick} {...props}>{children}</a>
}

function SearchBox({ funds, compact = false, autoFocus = false, onNavigate, onActivate }) {
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const ref = useRef(null)
  const pages = useMemo(() => [...flattenItems(menuItems), recommendationItem], [])
  const managers = useMemo(() => computeManagers(funds, todayISO()), [funds])

  const results = useMemo(() => {
    const q = normalizeSearch(query)
    if (!q) return pages.slice(0, compact ? 6 : 5).map((item) => ({ ...item, kind: 'page' }))

    const fundMatches = funds
      .filter((fund) => normalizeSearch(`${fund.name} ${fund.symbol || ''} ${fund.manager || ''} ${fund.typeLabel || ''}`).includes(q))
      .slice(0, 5)
      .map((fund) => ({ ...fund, kind: 'fund' }))
    const managerMatches = managers
      .filter((manager) => normalizeSearch(`${manager.name} ${manager.core}`).includes(q))
      .slice(0, 3)
      .map((manager) => ({ ...manager, kind: 'manager' }))
    const pageMatches = pages
      .filter((page) => normalizeSearch(`${page.label} ${page.group || ''} ${page.keywords || ''}`).includes(q))
      .slice(0, 3)
      .map((page) => ({ ...page, kind: 'page' }))
    return [...fundMatches, ...managerMatches, ...pageMatches].slice(0, 9)
  }, [query, funds, managers, pages, compact])

  useEffect(() => {
    const close = (event) => ref.current && !ref.current.contains(event.target) && setFocused(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const popupOpen = focused
  const search = useSearchSuggestions(popupOpen, results.length, setFocused)

  const go = (result) => {
    if (!result) return
    let target = result.to
    if (result.kind === 'manager') target = `/managers/${encodeURIComponent(result.core)}`
    else if (result.kind === 'fund') {
      target = fundPagePath(result)
    }
    setQuery('')
    setFocused(false)
    onNavigate?.()
    forceNavigate(target)
  }

  const resultMeta = (result) => {
    if (result.kind === 'fund') return `${result.symbol || 'بدون نماد'} · ${result.manager || result.typeLabel}`
    if (result.kind === 'manager') return `${result.fundCount} صندوق تحت مدیریت`
    return result.group || 'صفحه'
  }

  return (
    <div ref={ref} className="relative w-full">
      <form onSubmit={(event) => { event.preventDefault(); if (popupOpen) go(results[Math.max(0, search.active)]) }} role="search">
        <label className="relative block">
          <Search aria-hidden="true" size={17} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            aria-label="جستجوی صندوق، نماد یا مدیر"
            autoFocus={autoFocus}
            {...search.input}
          value={query}
              onFocus={() => { setFocused(true); onActivate?.() }}
            onChange={(event) => { setQuery(event.target.value); search.reset(); setFocused(true) }}
            placeholder="نام، نماد یا مدیر صندوق..."
            className={`w-full rounded-xl border border-neon-cyan/15 bg-surface/80 py-3 pr-10 pl-3 text-sm font-dana text-text-primary outline-none transition-colors placeholder:text-text-muted/60 focus:border-neon-cyan/50 ${compact ? 'h-12' : 'h-10'}`}
            style={{ fontWeight: 600 }}
          />
        </label>
      </form>

      {popupOpen && (
        <div {...search.popup} className="absolute right-0 left-0 top-full z-50 mt-2 max-h-[65vh] overflow-y-auto rounded-xl border border-neon-cyan/15 bg-surface shadow-xl">
          {results.length ? results.map((result, index) => {
            const ResultIcon = result.kind === 'fund' ? Landmark : result.kind === 'manager' ? Building2 : FolderSearch
            return (
              <button
                {...search.option(index)}
                onMouseDown={(event) => event.preventDefault()}
                key={`${result.kind}-${result.regNo || result.id || result.to || index}`}
                type="button"
                onClick={() => go(result)}
                className="flex w-full items-center gap-3 border-b border-neon-cyan/5 px-3 py-3 text-right transition-colors last:border-0 hover:bg-neon-cyan/5"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-neon-cyan/10 text-neon-cyan"><ResultIcon size={18} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-text-primary" style={{ fontWeight: 800 }}>{result.name || result.label}</span>
                  <span className="mt-0.5 block truncate text-[0.68rem] text-text-muted" style={{ fontWeight: 600 }}>{resultMeta(result)}</span>
                </span>
                <span className="rounded-md bg-white/5 px-1.5 py-1 text-[0.6rem] text-text-muted">{result.kind === 'fund' ? 'صندوق' : result.kind === 'manager' ? 'مدیر' : 'صفحه'}</span>
              </button>
            )
          }) : (
            <div className="flex flex-col items-center gap-2 px-4 py-7 text-text-muted">
              <CircleX size={24} />
              <span className="text-xs font-dana" style={{ fontWeight: 600 }}>نتیجه‌ای پیدا نشد.</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function DesktopNavItem({ item, activeMenu, setActiveMenu }) {
  const location = useLocation()

  if (!item.sub) {
    const isLiveFlow = item.to === '/live-flow'
    return (
      <HardLink
        to={item.to}
        onMouseEnter={() => setActiveMenu(null)}
        onFocus={() => setActiveMenu(null)}
        className={`whitespace-nowrap text-xs font-dana transition-all hover:text-white ${
          isLiveFlow
            ? `rounded-full border px-3 py-2 ${location.pathname === item.to ? 'border-neon-green/55 bg-neon-green/15 text-neon-green' : 'border-neon-green/25 bg-neon-green/[0.07] text-neon-green hover:border-neon-green/50'}`
            : location.pathname === item.to ? 'text-neon-cyan' : 'text-[#B8C3D4]'
        }`}
        style={{ fontWeight: 600 }}
      >
        <span className="inline-flex items-center gap-1.5">
          {item.to === '/live-flow' && <LiveMenuPulse />}
          <span>{item.label}</span>
        </span>
      </HardLink>
    )
  }

  const childActive = item.sub.some((sub) => location.pathname === sub.to)
  const open = activeMenu === item.label
  return (
    <div
      className="relative py-3 -my-3"
      onMouseEnter={() => setActiveMenu(item.label)}
      onMouseLeave={() => setActiveMenu(null)}
      onFocus={() => setActiveMenu(item.label)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setActiveMenu(null)
      }}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setActiveMenu(open ? null : item.label)}
        className={`flex items-center gap-1 whitespace-nowrap text-xs font-dana transition-colors hover:text-white ${childActive || open ? 'text-neon-cyan' : 'text-[#B8C3D4]'}`}
        style={{ fontWeight: 600 }}
      >
        {item.label}<ChevronDown size={11} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <div
        aria-hidden={!open}
        className={`absolute right-0 top-full z-50 pt-2 transition-all duration-150 ease-out ${
          open
            ? 'visible translate-y-0 opacity-100 pointer-events-auto'
            : 'invisible -translate-y-1 opacity-0 pointer-events-none'
        }`}
      >
        <div role="menu" className="grid w-72 grid-cols-2 gap-1 rounded-xl border border-neon-cyan/10 bg-surface p-2 shadow-xl">
          {item.sub.map((sub) => (
            <HardLink
              key={sub.to}
              to={sub.to}
              role="menuitem"
              className={`rounded-lg px-3 py-2 text-xs hover:bg-neon-cyan/5 hover:text-neon-cyan ${location.pathname === sub.to ? 'bg-neon-cyan/10 text-neon-cyan' : 'text-text-muted'}`}
              style={{ fontWeight: 600 }}
            >
              {sub.label}
            </HardLink>
          ))}
        </div>
      </div>
    </div>
  )
}

function MobileBottomNav({ onSearch, searchOpen }) {
  const location = useLocation()
  return (
    <nav className="fixed bottom-0 right-0 left-0 z-50 border-t border-neon-cyan/10 bg-space/95 px-2 pb-[calc(env(safe-area-inset-bottom)+0.35rem)] pt-2 shadow-[0_-12px_30px_rgba(0,0,0,0.35)] backdrop-blur-xl xl:hidden">
      <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
        {quickNav.map((item) => {
          const Icon = item.icon
          const active = item.to && (location.pathname === item.to || (item.to !== '/' && location.pathname.startsWith(item.to)))
          const classes = `flex min-w-0 flex-col items-center gap-1 rounded-xl px-1 py-2 text-[0.68rem] font-dana transition-colors ${active || (item.action === 'search' && searchOpen) ? 'text-neon-cyan' : 'text-text-muted'}`
          return item.action === 'search'
            ? <button key={item.label} type="button" onClick={onSearch} className={classes} style={{ fontWeight: 800 }}><Icon size={21} strokeWidth={2.2} />{item.label}</button>
            : <HardLink key={item.label} to={item.to} className={classes} style={{ fontWeight: 800 }}><Icon size={21} strokeWidth={2.2} />{item.label}</HardLink>
        })}
      </div>
    </nav>
  )
}

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [activeMenu, setActiveMenu] = useState(null)
  const [funds, setFunds] = useState([])
  const fundRequest = useRef(null)
  const desktopNavRef = useRef(null)
  const location = useLocation()
  const isBlogArticle = /^\/blog\/[^/]+\/?$/.test(location.pathname)

  const loadFunds = () => {
    if (funds.length || fundRequest.current) return
    fundRequest.current = fetchFundCompare(todayISO())
      .then((snapshot) => setFunds(snapshot.funds))
      .catch(() => {})
      .finally(() => { fundRequest.current = null })
  }

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.has('__nav')) {
      url.searchParams.delete('__nav')
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    }
  }, [])
  useEffect(() => {
    if (/^\/fund\//.test(window.location.pathname)) {
      const boot = window.__RASAD_FUND_DATA__
      const nearby = [boot?.fund || boot, ...(Array.isArray(boot?.peers) ? boot.peers : [])].filter(Boolean)
      setFunds(nearby)
    }
    const handler = () => setScrolled(window.scrollY > 24)
    window.addEventListener('scroll', handler, { passive: true })
    handler()
    return () => window.removeEventListener('scroll', handler)
  }, [])
  useEffect(() => { setMobileOpen(false); setSearchOpen(false); setActiveMenu(null) }, [location.pathname])
  useEffect(() => {
    const closeOutside = (event) => {
      if (desktopNavRef.current && !desktopNavRef.current.contains(event.target)) setActiveMenu(null)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setActiveMenu(null)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  return (
    <>
      <header className={`fixed top-0 right-0 left-0 z-50 transition-all ${isBlogArticle ? 'border-b border-neon-cyan/15 bg-space/95 shadow-lg backdrop-blur-xl' : scrolled ? 'border-b border-neon-cyan/10 bg-space/90 shadow-lg backdrop-blur-xl' : 'bg-space/55 backdrop-blur-md xl:bg-transparent'}`}>
        <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 xl:h-[4.5rem] xl:px-6">
          <HardLink to="/" className="flex shrink-0 items-center gap-2" aria-label="رصد - صفحه اصلی">
            <img src="/assets/Logo.png" alt="لوگوی رصد" width="854" height="512" className="h-8 w-auto object-contain sm:h-9" style={{ filter: 'drop-shadow(0 0 8px rgba(0,212,255,0.4))' }} />
            <span className="text-lg text-white sm:text-xl" style={{ fontWeight: 900 }}>رصد</span>
          </HardLink>
          <div ref={desktopNavRef} className="hidden flex-1 items-center justify-center gap-5 xl:flex">{menuItems.map((item) => <DesktopNavItem key={item.label} item={item} activeMenu={activeMenu} setActiveMenu={setActiveMenu} />)}</div>
          <HardLink
            to="/risk-assessment/"
            className="group relative hidden h-10 shrink-0 items-center gap-1.5 overflow-hidden rounded-xl border border-neon-green/60 bg-neon-green px-3 text-xs text-space shadow-[0_0_18px_rgba(0,255,157,0.2)] transition-all hover:-translate-y-0.5 hover:bg-white xl:flex"
            style={{ fontWeight: 900 }}
          >
            <span className="absolute inset-y-0 -left-8 w-5 skew-x-[-18deg] bg-white/60 blur-sm transition-transform duration-700 group-hover:translate-x-44" />
            <Sparkles size={14} className="relative" />
            <span className="relative whitespace-nowrap">تست ریسک پذیری</span>
          </HardLink>
          <div className="hidden w-52 shrink-0 xl:block"><SearchBox funds={funds} onActivate={loadFunds} /></div>
          <div className="flex items-center gap-1 xl:hidden">
            <button type="button" onClick={() => setSearchOpen(true)} className="grid h-11 w-11 place-items-center rounded-xl border border-neon-cyan/10 bg-surface/70 text-neon-cyan" aria-label="جستجو"><Search size={21} /></button>
            <button type="button" onClick={() => setMobileOpen(!mobileOpen)} className="grid h-11 w-11 place-items-center rounded-xl border border-neon-cyan/10 bg-surface/70 text-text-primary" aria-label={mobileOpen ? 'بستن منو' : 'باز کردن منو'}>{mobileOpen ? <X size={22} /> : <Menu size={22} />}</button>
          </div>
        </nav>
        <div className={`overflow-hidden border-t border-neon-cyan/10 bg-space/96 transition-all xl:hidden ${mobileOpen ? 'max-h-[calc(100vh-4rem)] opacity-100' : 'max-h-0 opacity-0'}`}>
          <div className="max-h-[calc(100vh-5rem)] overflow-y-auto px-4 pb-24 pt-3">
            <SearchBox funds={funds} compact onActivate={loadFunds} onNavigate={() => setMobileOpen(false)} />
            <HardLink to="/risk-assessment/" onClick={() => setMobileOpen(false)} className="mt-3 flex h-11 items-center justify-center gap-2 rounded-lg bg-neon-green text-sm text-space shadow-[0_0_20px_rgba(0,255,157,0.22)]" style={{ fontWeight: 900 }}>
              <Sparkles size={17} />تست ریسک پذیری
            </HardLink>
            <div className="mt-3 divide-y divide-neon-cyan/10 rounded-lg border border-neon-cyan/10 bg-surface/35 px-3">
              {mobileSections.map((section) => (
                <section key={section.title} className="py-2.5">
                  <p className="mb-1 px-1 text-[0.65rem] text-text-muted" style={{ fontWeight: 700 }}>{section.title}</p>
                  <div className="grid grid-cols-2 gap-x-2">
                    {section.items.map((item) => (
                      <HardLink key={item.to} to={item.to} onClick={() => setMobileOpen(false)} className="flex min-h-9 items-center justify-between gap-1 border-b border-white/[0.04] px-1 py-1.5 text-xs text-text-primary" style={{ fontWeight: 700 }}>
                        <span className="flex min-w-0 items-center gap-1.5">
                          {item.to === '/live-flow' && <LiveMenuPulse />}
                          <span className="truncate">{item.label}</span>
                        </span>
                        <ChevronLeft size={13} className="shrink-0 text-text-muted/50" />
                      </HardLink>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </div>
      </header>
      {searchOpen && <div className="fixed inset-0 z-[60] bg-space/95 px-4 pt-20 backdrop-blur-xl xl:hidden"><button type="button" onClick={() => setSearchOpen(false)} className="absolute left-4 top-4 grid h-11 w-11 place-items-center rounded-xl border border-neon-cyan/10 bg-surface/80 text-text-primary" aria-label="بستن جستجو"><X size={22} /></button><SearchBox funds={funds} compact autoFocus onActivate={loadFunds} onNavigate={() => setSearchOpen(false)} /></div>}
      <MobileBottomNav onSearch={() => setSearchOpen(true)} searchOpen={searchOpen} />
    </>
  )
}
