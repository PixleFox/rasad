import ArticleComments from '../components/ArticleComments'
import { Fragment } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, CheckCircle2, Clock, ExternalLink, List, Sparkles } from 'lucide-react'
import { blogPosts, getBlogPost } from '../data/blogPosts'
import ArticleRiskPrompt from '../components/ArticleRiskPrompt'

function formatDate(date) {
  return new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(date))
}

function BarChart({ chart }) {
  const maxValue = Math.max(...chart.items.map((item) => Math.abs(Number(item.value) || 0)), 1)
  return (
    <figure className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-5" aria-label={chart.caption}>
      <figcaption className="mb-5 text-xs leading-6 text-slate-500">{chart.caption}</figcaption>
      <div className="space-y-4">
        {chart.items.map((item) => {
          const value = Number(item.value) || 0
          const width = `${Math.max(Math.abs(value) / maxValue * 100, value === 0 ? 0 : 2)}%`
          return (
            <div key={`${item.label}-${item.display}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
              <span className="truncate text-sm font-bold text-slate-700" title={item.label}>{item.label}</span>
              <span className={value >= 0 ? 'text-emerald-600' : 'text-rose-600'} dir="ltr" style={{ fontWeight: 900 }}>{item.display}</span>
              <div className="col-span-2 h-2.5 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
                <div className={`h-full rounded-full ${value > 0 ? 'bg-emerald-500' : value < 0 ? 'bg-rose-400' : 'bg-slate-400'}`} style={{ width }} />
              </div>
            </div>
          )
        })}
      </div>
    </figure>
  )
}

export default function BlogPost() {
  const { slug } = useParams()
  const post = getBlogPost(slug)
  if (!post) return <Navigate to="/blog" replace />

  const sameCategory = blogPosts.filter((item) => item.slug !== post.slug && item.category === post.category)
  const otherPosts = blogPosts.filter((item) => item.slug !== post.slug && item.category !== post.category)
  const relatedPosts = [...sameCategory, ...otherPosts].slice(0, 3)

  return (
    <main className="blog-article min-h-screen overflow-x-clip bg-[#F4F7F9] pb-14 pt-20 font-dana text-slate-800 sm:pb-20 sm:pt-24" dir="rtl">
      <article className="mx-auto min-w-0 max-w-7xl px-3 sm:px-6 lg:px-8">
        <Link to="/blog" className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-slate-500 transition-colors hover:text-cyan-700">
          <ArrowRight size={17} />بازگشت به وبلاگ
        </Link>

        <header className="relative overflow-hidden rounded-[1.35rem] border border-cyan-100 bg-white px-5 py-6 shadow-[0_16px_45px_rgba(15,23,42,0.07)] sm:rounded-[2rem] sm:px-10 sm:py-12 lg:px-14">
          <div className="pointer-events-none absolute -left-24 -top-28 h-72 w-72 rounded-full bg-violet-200/45 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 right-12 h-72 w-72 rounded-full bg-cyan-200/45 blur-3xl" />
          <div className="relative max-w-4xl">
            <div className="mb-4 flex flex-wrap items-center gap-1.5 text-[0.68rem] sm:mb-5 sm:gap-2 sm:text-xs">
              <span className="rounded-full bg-cyan-50 px-3 py-1.5 font-extrabold text-cyan-700">{post.category}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-slate-500"><Clock size={14} />{post.readTime}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-slate-500"><CalendarDays size={14} />{formatDate(post.updatedAt)}</span>
            </div>
            <h1 className="break-words text-[1.65rem] leading-[1.6] text-slate-950 sm:text-5xl sm:leading-[1.45]" style={{ fontWeight: 900 }}>{post.title}</h1>
            <p className="mt-4 max-w-3xl text-[0.94rem] leading-8 text-slate-600 sm:mt-5 sm:text-lg sm:leading-9" style={{ fontWeight: 600 }}>{post.hero}</p>
          </div>
        </header>

        <div className="mt-8 grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_270px]">
          <div className="min-w-0 rounded-[1.35rem] border border-slate-200 bg-white px-4 py-6 shadow-[0_18px_55px_rgba(15,23,42,0.05)] sm:rounded-[2rem] sm:p-10 lg:p-12">
            <details className="mb-8 rounded-2xl border border-cyan-100 bg-cyan-50/60 p-4 lg:hidden">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-black text-slate-900">
                <List size={18} className="text-cyan-700" /> فهرست این مقاله
              </summary>
              <ol className="mt-3 border-t border-cyan-100 pt-3">{post.sections.map((section, index) => <li key={section.heading}><a href={`#section-${index + 1}`} className="block py-2 text-xs leading-6 text-slate-600">{section.heading}</a></li>)}</ol>
            </details>
            {post.sections.map((section, sectionIndex) => (
              <Fragment key={section.heading}>
              <section id={`section-${sectionIndex + 1}`} className="mb-10 min-w-0 scroll-mt-24 sm:mb-12 sm:scroll-mt-28 last:mb-0">
                <div className="mb-5 flex items-start gap-3">
                  <span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-cyan-50 text-xs font-black text-cyan-700">{(sectionIndex + 1).toLocaleString('fa-IR')}</span>
                  <h2 className="break-words text-lg leading-8 text-slate-950 sm:text-2xl sm:leading-9" style={{ fontWeight: 900 }}>{section.heading}</h2>
                </div>
                {section.link && (
                  <p className="mb-5 text-[0.96rem] leading-9 text-slate-600 sm:text-base">
                    {section.link.before}<Link to={section.link.to} className="font-black text-cyan-700 underline decoration-cyan-200 decoration-2 underline-offset-4 hover:text-emerald-600">{section.link.label}</Link>{section.link.after}
                  </p>
                )}
                {section.body?.map((paragraph) => <p key={paragraph} className="mb-5 text-[0.96rem] leading-9 text-slate-600 sm:text-base">{paragraph}</p>)}
                {section.list && (
                  <ul className="space-y-3">
                    {section.list.map((item) => <li key={item} className="flex gap-3 rounded-xl bg-slate-50 p-4 text-sm leading-8 text-slate-600"><CheckCircle2 size={18} className="mt-1.5 shrink-0 text-emerald-500" /><span>{item}</span></li>)}
                  </ul>
                )}
                {section.table && (
                  <div className="mt-6 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 shadow-[0_8px_25px_rgba(15,23,42,0.05)] sm:rounded-2xl" dir="rtl">
                    <table className="w-full border-collapse text-right text-sm" style={{ minWidth: section.table.minWidth || 640 }}>
                      <caption className="caption-top bg-slate-50 px-4 py-3 text-right text-xs leading-6 text-slate-500">{section.table.caption}</caption>
                      <thead className="bg-slate-900 text-white"><tr>{section.table.headers.map((header) => <th key={header} className="whitespace-nowrap px-4 py-3 font-black">{header}</th>)}</tr></thead>
                      <tbody>{section.table.rows.map((row, rowIndex) => <tr key={`${rowIndex}-${row[0]}`} className="border-t border-slate-200 text-slate-600 even:bg-slate-50/70">{row.map((cell, cellIndex) => <td key={`${rowIndex}-${cellIndex}`} className={`px-4 py-3 leading-7 ${cellIndex === 0 ? 'font-extrabold text-slate-800' : ''}`}>{cell}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                )}
                {section.chart && <BarChart chart={section.chart} />}
                {section.note && <div className="mt-6 rounded-2xl border-r-4 border-amber-400 bg-amber-50 p-5">{section.note.map((paragraph) => <p key={paragraph} className="mb-3 text-sm leading-8 text-amber-950/75 last:mb-0">{paragraph}</p>)}</div>}
              </section>
              {sectionIndex === Math.max(0, Math.ceil(post.sections.length * .45) - 1) && <ArticleRiskPrompt key={post.slug} />}
              </Fragment>
            ))}

            <section className="mt-12 border-t border-slate-200 pt-10">
              <h2 className="mb-5 text-xl text-slate-950" style={{ fontWeight: 900 }}>پرسش‌های پرتکرار</h2>
              <div className="space-y-3">{post.faq.map((item) => <details key={item.question} className="group rounded-xl border border-slate-200 bg-slate-50 p-4"><summary className="cursor-pointer list-none text-sm font-extrabold leading-7 text-slate-800">{item.question}</summary><p className="mt-3 border-t border-slate-200 pt-3 text-sm leading-8 text-slate-600">{item.answer}</p></details>)}</div>
            </section>

            <section className="mt-9 rounded-2xl bg-gradient-to-l from-cyan-700 to-blue-700 p-6 text-white">
              <h2 className="text-lg font-black">قدم بعدی را با داده بردارید</h2>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">{post.relatedLinks.map((link) => <Link key={link.to} to={link.to} className="flex items-center justify-between rounded-xl bg-white/10 px-4 py-3 text-sm font-extrabold transition hover:bg-white/20">{link.label}<ArrowLeft size={16} /></Link>)}</div>
            </section>

            {post.sources?.length > 0 && (
              <section className="mt-9 rounded-2xl border border-slate-200 bg-slate-50 p-5">
                <h2 className="text-lg font-black text-slate-900">منابع</h2>
                <ul className="mt-4 min-w-0 space-y-3">{post.sources.map((source) => <li key={source.href} className="min-w-0"><a href={source.href} target="_blank" rel="noreferrer" className="flex min-w-0 items-start gap-2 text-xs leading-6 text-cyan-700 hover:text-emerald-600"><ExternalLink size={14} className="mt-1 shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]">{source.label}</span></a></li>)}</ul>
              </section>
            )}
          </div>

          <aside className="min-w-0 space-y-4 lg:sticky lg:top-28">
            <nav className="hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_12px_35px_rgba(15,23,42,0.04)] lg:block" aria-label="فهرست مطالب">
              <h2 className="flex items-center gap-2 text-sm font-black text-slate-900"><List size={18} className="text-cyan-700" />در این مقاله</h2>
              <ol className="mt-4 space-y-1.5">{post.sections.map((section, index) => <li key={section.heading}><a href={`#section-${index + 1}`} className="block rounded-lg px-2 py-2 text-xs leading-6 text-slate-500 transition hover:bg-cyan-50 hover:text-cyan-700">{section.heading}</a></li>)}</ol>
            </nav>
            <Link to="/risk-assessment/" className="block rounded-2xl bg-slate-950 p-5 text-white shadow-lg">
              <Sparkles size={22} className="text-emerald-400" />
              <div className="mt-3 text-sm font-black">ریسک‌پذیری خودت را بسنج</div>
              <p className="mt-2 text-xs leading-6 text-slate-300">۱۶ سؤال کوتاه و نتیجه اختصاصی</p>
              <span className="mt-4 inline-flex items-center gap-2 text-xs font-extrabold text-emerald-400">شروع تست<ArrowLeft size={14} /></span>
            </Link>
          </aside>
        </div>

        <section className="mt-10">
          <h2 className="mb-5 text-xl font-black text-slate-900">مطالب پیشنهادی</h2>
          <div className="grid gap-4 sm:grid-cols-3">{relatedPosts.map((item) => <Link key={item.slug} to={`/blog/${item.slug}`} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_10px_30px_rgba(15,23,42,0.04)] transition hover:-translate-y-1 hover:border-cyan-300"><span className="text-[0.65rem] font-extrabold text-cyan-700">{item.category}</span><h3 className="mt-2 text-sm font-black leading-7 text-slate-900">{item.title}</h3></Link>)}</div>
        </section>
        <ArticleComments key={post.slug} slug={post.slug} />
      </article>
    </main>
  )
}
