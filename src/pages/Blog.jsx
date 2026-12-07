import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, BookOpenCheck, CalendarDays, Clock3, Search, Sparkles, X } from 'lucide-react'
import { blogCategories, blogPosts } from '../data/blogPosts'

const toPersianNumber = (value) => new Intl.NumberFormat('fa-IR').format(value)

const formatDate = (value) => {
  if (!value) return ''
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${value}T12:00:00`))
}

export default function Blog() {
  const [activeCategory, setActiveCategory] = useState('همه')
  const [query, setQuery] = useState('')
  const featured = blogPosts[0]

  const filteredPosts = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('fa')
    return blogPosts.filter((post) => {
      const matchesCategory = activeCategory === 'همه' || post.category === activeCategory
      const matchesQuery = !normalizedQuery || [post.title, post.description, post.category]
        .join(' ')
        .toLocaleLowerCase('fa')
        .includes(normalizedQuery)
      return matchesCategory && matchesQuery
    })
  }, [activeCategory, query])

  const isBrowsing = activeCategory !== 'همه' || query.trim()
  const listedPosts = isBrowsing ? filteredPosts : blogPosts.slice(1)

  return (
    <main className="relative min-h-screen overflow-hidden bg-space pb-20 pt-24 font-dana" dir="rtl">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-neon-cyan/35" />
      <div className="pointer-events-none absolute right-[8%] top-32 h-40 w-px bg-neon-cyan/20" />
      <div className="pointer-events-none absolute left-[7%] top-60 h-24 w-24 rounded-full border border-neon-green/10" />

      <section className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
        <div className="grid items-end gap-8 border-b border-white/10 pb-10 pt-8 lg:grid-cols-[1fr_22rem] lg:gap-16 lg:pb-12 lg:pt-12">
          <div>
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-neon-cyan/25 bg-neon-cyan/[0.06] px-3 py-1.5 text-xs text-neon-cyan" style={{ fontWeight: 800 }}>
              <Sparkles size={14} />
              تحلیل ساده، تصمیم دقیق‌تر
            </div>
            <h1 className="max-w-4xl text-[2.05rem] leading-[1.5] text-white sm:text-5xl sm:leading-[1.35] lg:text-[3.8rem]" style={{ fontWeight: 950 }}>
              وبلاگ رصد؛ راهنمای عملی
              <span className="mr-2 text-neon-cyan sm:mr-3 sm:whitespace-nowrap">صندوق‌های سرمایه‌گذاری</span>
            </h1>
            <p className="mt-5 max-w-3xl text-sm leading-8 text-text-muted sm:text-base" style={{ fontWeight: 650 }}>
              مفاهیم پیچیده بازار را کوتاه، شفاف و کاربردی بخوانید؛ از انتخاب صندوق و سنجش ریسک تا تحلیل طلا و گزارش‌های داده‌محور.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:pb-1">
            <div className="rounded-2xl border border-white/10 bg-surface/70 p-4">
              <span className="block text-3xl text-neon-green" style={{ fontWeight: 950 }}>{toPersianNumber(blogPosts.length)}</span>
              <span className="mt-1 block text-xs text-text-muted" style={{ fontWeight: 700 }}>راهنمای کاربردی</span>
            </div>
            <div className="rounded-2xl border border-white/10 bg-surface/70 p-4">
              <span className="block text-3xl text-neon-cyan" style={{ fontWeight: 950 }}>{toPersianNumber(blogCategories.length)}</span>
              <span className="mt-1 block text-xs text-text-muted" style={{ fontWeight: 700 }}>موضوع سرمایه‌گذاری</span>
            </div>
          </div>
        </div>

        <div className="mt-7 grid gap-3 lg:grid-cols-[minmax(18rem,30rem)_1fr] lg:items-start">
          <label className="group flex h-14 items-center gap-3 rounded-2xl border border-white/10 bg-surface/80 px-4 transition-colors focus-within:border-neon-cyan/50">
            <Search size={20} className="shrink-0 text-neon-cyan" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-text-muted"
              placeholder="جست‌وجو بین راهنماها..."
              aria-label="جست‌وجو در مقالات وبلاگ"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} className="rounded-full p-1 text-text-muted hover:bg-white/5 hover:text-white" aria-label="پاک کردن جست‌وجو">
                <X size={17} />
              </button>
            )}
          </label>

          <div className="flex flex-wrap gap-2" aria-label="دسته‌بندی مقالات">
            {['همه', ...blogCategories].map((category) => {
              const isActive = category === activeCategory
              return (
                <button
                  type="button"
                  key={category}
                  onClick={() => setActiveCategory(category)}
                  className={`min-h-11 rounded-xl border px-3.5 py-2 text-xs transition-all ${isActive
                    ? 'border-neon-cyan/60 bg-neon-cyan/10 text-white shadow-[0_0_22px_rgba(0,212,255,0.10)]'
                    : 'border-white/10 bg-white/[0.025] text-text-muted hover:border-white/20 hover:text-white'}`}
                  style={{ fontWeight: 800 }}
                >
                  {category}
                </button>
              )
            })}
          </div>
        </div>

        {!isBrowsing && (
          <Link
            to={`/blog/${featured.slug}`}
            className="group relative mt-10 grid overflow-hidden rounded-[1.75rem] border border-neon-cyan/25 bg-[#08111f] shadow-[0_22px_70px_rgba(0,0,0,0.28)] transition-all duration-300 hover:-translate-y-1 hover:border-neon-cyan/55 lg:grid-cols-[1.2fr_0.8fr]"
          >
            <div className="relative p-6 sm:p-8 lg:p-10">
              <div className="mb-5 flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-neon-green/30 bg-neon-green/[0.08] px-3 py-1.5 text-xs text-neon-green" style={{ fontWeight: 850 }}>
                  <BookOpenCheck size={14} /> مقاله پیشنهادی
                </span>
                <span className="text-xs text-text-muted" style={{ fontWeight: 700 }}>{featured.category}</span>
              </div>
              <h2 className="max-w-3xl text-2xl leading-[1.55] text-white transition-colors group-hover:text-neon-cyan sm:text-3xl lg:text-[2.1rem]" style={{ fontWeight: 950 }}>
                {featured.title}
              </h2>
              <p className="mt-4 max-w-3xl text-sm leading-8 text-text-muted" style={{ fontWeight: 650 }}>{featured.description}</p>
              <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3 text-xs text-text-muted">
                <span className="inline-flex items-center gap-1.5"><Clock3 size={15} />{featured.readTime}</span>
                <span className="inline-flex items-center gap-1.5"><CalendarDays size={15} />{formatDate(featured.publishedAt)}</span>
                <span className="mr-auto inline-flex items-center gap-2 text-neon-cyan" style={{ fontWeight: 900 }}>
                  مطالعه مقاله <ArrowLeft size={17} className="transition-transform group-hover:-translate-x-1" />
                </span>
              </div>
            </div>

            <div className="relative flex min-h-64 flex-col justify-between border-t border-neon-cyan/15 bg-[#061827] p-6 sm:p-8 lg:min-h-full lg:border-r lg:border-t-0">
              <span className="self-end text-7xl text-neon-cyan/10 sm:text-8xl" style={{ fontWeight: 950 }}>۰۱</span>
              <div>
                <div className="mb-5 h-px w-16 bg-neon-green/70" />
                <p className="text-base leading-9 text-text-primary sm:text-lg" style={{ fontWeight: 850 }}>{featured.hero}</p>
              </div>
            </div>
          </Link>
        )}

        <div className="mb-5 mt-12 flex items-end justify-between gap-4">
          <div>
            <span className="text-xs text-neon-cyan" style={{ fontWeight: 850 }}>{isBrowsing ? 'نتیجه جست‌وجو' : 'تازه‌ترین مطالب'}</span>
            <h2 className="mt-1 text-2xl text-white" style={{ fontWeight: 950 }}>
              {isBrowsing ? `${toPersianNumber(filteredPosts.length)} مقاله پیدا شد` : 'راهنماهای تازه رصد'}
            </h2>
          </div>
          {isBrowsing && (
            <button
              type="button"
              onClick={() => { setActiveCategory('همه'); setQuery('') }}
              className="shrink-0 text-xs text-text-muted hover:text-neon-cyan"
              style={{ fontWeight: 800 }}
            >
              نمایش همه
            </button>
          )}
        </div>

        {listedPosts.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {listedPosts.map((post, index) => (
              <Link
                key={post.slug}
                to={`/blog/${post.slug}`}
                className="group flex min-h-[19rem] flex-col rounded-2xl border border-white/10 bg-surface/55 p-5 transition-all duration-300 hover:-translate-y-1 hover:border-neon-cyan/40 hover:bg-[#0b1626] sm:p-6"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="rounded-full border border-neon-cyan/20 bg-neon-cyan/[0.06] px-2.5 py-1 text-[0.68rem] text-neon-cyan" style={{ fontWeight: 850 }}>{post.category}</span>
                  <span className="text-xs tabular-nums text-white/20" style={{ fontWeight: 900 }}>{toPersianNumber(index + 2).padStart(2, '۰')}</span>
                </div>
                <h3 className="mt-5 text-lg leading-8 text-white transition-colors group-hover:text-neon-cyan" style={{ fontWeight: 950 }}>{post.title}</h3>
                <p className="mt-3 line-clamp-3 text-xs leading-7 text-text-muted" style={{ fontWeight: 650 }}>{post.description}</p>
                <div className="mt-auto flex items-center gap-4 border-t border-white/[0.07] pt-5 text-[0.68rem] text-text-muted">
                  <span className="inline-flex items-center gap-1.5"><Clock3 size={14} />{post.readTime}</span>
                  <span>{formatDate(post.publishedAt)}</span>
                  <ArrowLeft size={17} className="mr-auto text-neon-cyan transition-transform group-hover:-translate-x-1" />
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="rounded-3xl border border-dashed border-white/15 bg-surface/40 px-6 py-16 text-center">
            <Search className="mx-auto text-text-muted" size={30} />
            <p className="mt-4 text-white" style={{ fontWeight: 900 }}>مقاله‌ای با این عبارت پیدا نشد</p>
            <button type="button" onClick={() => { setActiveCategory('همه'); setQuery('') }} className="mt-3 text-sm text-neon-cyan" style={{ fontWeight: 800 }}>بازگشت به همه مقاله‌ها</button>
          </div>
        )}
      </section>
    </main>
  )
}
