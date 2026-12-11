import { normalizeSearch, useSearchSuggestions } from '../hooks/useSearchSuggestions'
import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, useScroll, useTransform } from 'framer-motion'
import { ArrowLeft, BarChart3, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { fetchFundCompare, fundPagePath, todayISO } from '../lib/fipiran'

const stars = Array.from({ length: 34 }, (_, i) => ({
  id: i,
  x: (i * 37) % 100,
  y: (i * 61) % 100,
  size: 0.7 + (i % 3) * 0.55,
  delay: (i % 8) * 0.45,
  duration: 2.5 + (i % 5) * 0.5,
}))

const defaultSuggestions = ['کاریزما', 'عیار', 'آگاس', 'دارا یکم', 'طلا', 'کمند', 'اهرم']

function HeroSearch() {
  const [query, setQuery] = useState('')
  const [funds, setFunds] = useState([])
  const [focused, setFocused] = useState(false)
  const [suggestionIndex, setSuggestionIndex] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    fetchFundCompare(todayISO()).then((snapshot) => setFunds(snapshot.funds)).catch(() => {})
  }, [])

  const suggestions = useMemo(() => {
    const names = funds
      .filter((fund) => fund?.name || fund?.symbol)
      .slice(0, 12)
      .map((fund) => fund.symbol || fund.name)
    return names.length ? names : defaultSuggestions
  }, [funds])

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSuggestionIndex((index) => (index + 1) % suggestions.length)
    }, 2200)
    return () => window.clearInterval(timer)
  }, [suggestions.length])

  const results = useMemo(() => {
    const q = normalizeSearch(query)
    if (q.length < 2) return []
    return funds
      .filter((fund) => normalizeSearch(`${fund.name} ${fund.symbol || ''} ${fund.manager || ''}`).includes(q))
      .slice(0, 5)
  }, [funds, query])

  const popupOpen = focused && normalizeSearch(query).length >= 2
  const search = useSearchSuggestions(popupOpen, results.length, setFocused)

  const openFund = (fund) => {
    setFocused(false)
    setQuery('')
    navigate(fundPagePath(fund), { state: { fund } })
  }

  return (
    <div className="relative mx-auto w-full max-w-2xl text-right">
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault()
          if (popupOpen && results.length) openFund(results[Math.max(0, search.active)])
        }}
        className="relative"
      >
        <Search aria-hidden="true" className="rasad-home-search-icon absolute right-4 top-1/2 -translate-y-1/2 text-emerald-300" size={20} />
        <input
          {...search.input}
          value={query}
          onChange={(event) => { setQuery(event.target.value); search.reset(); setFocused(true) }}
          onFocus={() => setFocused(true)}
          onBlur={() => window.setTimeout(() => setFocused(false), 150)}
          placeholder={`مثلاً ${suggestions[suggestionIndex] || 'عیار'} را جستجو کنید`}
          aria-label="جستجوی صندوق"
          className="rasad-home-search-input h-16 w-full rounded-2xl border border-white/15 bg-[#080b10]/90 pr-12 pl-36 text-sm text-white shadow-[0_18px_60px_rgba(0,0,0,0.42)] outline-none backdrop-blur-xl transition placeholder:text-[#9aa3af] focus:border-[#55f991]/70 focus:shadow-[0_0_28px_rgba(85,249,145,0.14)] sm:text-base"
          style={{ fontWeight: 600 }}
        />
        <button
          type="submit"
          disabled={!results.length}
          className="rasad-home-search-submit absolute left-2 top-2 h-12 min-w-28 rounded-xl border border-[#55f991] bg-[#55f991] px-4 text-xs text-[#04110a] shadow-[0_0_18px_rgba(85,249,145,0.32)] transition hover:bg-[#76ffab] hover:shadow-[0_0_24px_rgba(85,249,145,0.46)] disabled:cursor-default disabled:opacity-70 sm:min-w-32 sm:text-sm"
          style={{ fontWeight: 900 }}
        >
          <span className="hidden sm:inline">یافتن صندوق</span><span className="sm:hidden">یافتن</span>
        </button>
      </form>

      {popupOpen && (
        <div {...search.popup} className="absolute right-0 left-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-white/15 bg-[#080b10]/98 shadow-2xl backdrop-blur-xl">
          {results.length ? results.map((fund, index) => (
            <button
              {...search.option(index)}
              key={`${fund.regNo || fund.name}-${fund.symbol || ''}`}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => openFund(fund)}
              className="flex w-full items-center justify-between gap-4 border-b border-white/[0.06] px-4 py-3 text-right transition last:border-0 hover:bg-emerald-400/[0.08]"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm text-white" style={{ fontWeight: 900 }}>{fund.name}</span>
                <span className="mt-1 block truncate text-xs text-[#93A1B5]">{fund.manager}</span>
              </span>
              <span className="shrink-0 rounded-lg border border-emerald-300/20 bg-emerald-400/10 px-2 py-1 text-xs text-emerald-200">
                {fund.symbol || 'بدون نماد'}
              </span>
            </button>
          )) : (
            <p className="px-4 py-5 text-center text-sm text-[#93A1B5]">صندوقی با این نام یا نماد پیدا نشد.</p>
          )}
        </div>
      )}
    </div>
  )
}

export default function Hero({ desktopFlow }) {
  const ref = useRef(null)
  const [videoEnabled, setVideoEnabled] = useState(false)
  const { scrollY } = useScroll()
  const opacity = useTransform(scrollY, [0, 520], [1, 0])
  const contentY = useTransform(scrollY, [0, 520], [0, 44])

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)')
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let ready = false
    let timer
    const update = () => setVideoEnabled(ready && desktop.matches && !reducedMotion.matches)
    const deferVideo = () => {
      timer = window.setTimeout(() => { ready = true; update() }, 4500)
    }
    if (document.readyState === 'complete') deferVideo()
    else window.addEventListener('load', deferVideo, { once: true })
    desktop.addEventListener('change', update)
    reducedMotion.addEventListener('change', update)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('load', deferVideo)
      desktop.removeEventListener('change', update)
      reducedMotion.removeEventListener('change', update)
    }
  }, [])

  return (
    <section ref={ref} className="rasad-home-hero relative flex min-h-[690px] items-center justify-center overflow-hidden sm:min-h-[760px] lg:min-h-[820px] lg:h-[88svh]">
      <div className="absolute inset-0 z-0">
        {videoEnabled ? (
          <video
            className="h-full w-full object-cover"
            style={{ objectPosition: '30% center' }}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            poster="/assets/grok-3c3a8163-10d9-429c-8d68-49574bc2ff3a.jpg"
          >
            <source src="/assets/grok-f50e1a24-4cc4-4f36-8ced-d1d26b81ab54-720p.mp4" type="video/mp4" />
          </video>
        ) : (
          <img
            src="/assets/grok-3c3a8163-10d9-429c-8d68-49574bc2ff3a.jpg"
            alt="پس‌زمینه ابزار تحلیل صندوق‌های سرمایه‌گذاری رصد"
            width="1792"
            height="1008"
            fetchPriority="high"
            decoding="async"
            className="h-full w-full object-cover"
            style={{ objectPosition: '30% center' }}
          />
        )}
        <div className="absolute inset-0 bg-[#07050e]/65" />
        <div className="absolute inset-x-0 top-0 h-36 bg-[#05080f]/55" />
        <div className="absolute inset-x-0 bottom-0 h-44 bg-[#05080f]/65" />
      </div>

      <div className="pointer-events-none absolute inset-0 z-[1]">
        {stars.map((star) => (
          <span
            key={star.id}
            className="absolute rounded-full bg-white animate-twinkle"
            style={{
              left: `${star.x}%`,
              top: `${star.y}%`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              animationDelay: `${star.delay}s`,
              animationDuration: `${star.duration}s`,
            }}
          />
        ))}
      </div>

      <motion.div style={{ opacity, y: contentY }} className="rasad-home-hero-content relative z-10 mx-auto w-full max-w-7xl px-3 pb-14 pt-20 text-center sm:px-6 sm:pb-20 sm:pt-24">
        <div className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[22rem] w-[min(82vw,54rem)] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border border-[#55f991]/10 shadow-[0_0_90px_rgba(85,249,145,0.1)]" />
        <div className={desktopFlow ? 'rasad-hero-flow-grid' : undefined}>
          <div className="rasad-hero-flow-search">
        <motion.h1
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.08 }}
          className="rasad-home-title hero-title-accent relative mb-7 text-[2.2rem] leading-[1.25] text-white sm:text-5xl lg:whitespace-nowrap lg:text-[clamp(2.55rem,3.55vw,3.55rem)]"
          style={{ fontWeight: 950, textShadow: '0 4px 34px rgba(5,3,12,0.98)' }}
        >
          <span className="text-[#55f991] [text-shadow:0_0_18px_rgba(85,249,145,.38)]">رصد</span> <span className="text-white/45">|</span> صفر تا صد صندوق‌های سرمایه‌گذاری
        </motion.h1>
        <p className="mx-auto mb-4 max-w-lg text-sm leading-7 text-[#B9C7D9]">
          اسم یا نماد صندوق را جست‌وجو کنید. اگر هنوز انتخاب نکرده‌اید، صندوق‌های هم‌نوع را از نظر بازده، ریسک و اندازه مقایسه کنید.
        </p>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
        >
          <HeroSearch />
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.32 }}
          className="rasad-home-hero-actions mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row"
        >
          <Link to="/compare" className="inline-flex h-12 w-48 items-center justify-center gap-2 rounded-xl border border-[#55f991]/45 bg-[#55f991]/10 px-4 text-xs text-[#d8ffe6] backdrop-blur-md transition hover:border-[#55f991]/75 hover:bg-[#55f991]/15 sm:text-sm" style={{ fontWeight: 850 }}>
            <BarChart3 size={17} /> مقایسه صندوق‌ها
          </Link>
          <a href="#funds" className="inline-flex h-12 w-48 items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/20 px-4 text-xs text-[#c7cbd1] backdrop-blur-md transition hover:border-white/30 hover:text-white sm:text-sm" style={{ fontWeight: 800 }}>
            برترین بازده‌ها <ArrowLeft size={16} />
          </a>
        </motion.div>
          </div>
          {desktopFlow}
        </div>
      </motion.div>
    </section>
  )
}
