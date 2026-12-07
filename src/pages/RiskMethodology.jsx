import { Link } from 'react-router-dom'
import { ArrowLeft, BookOpenCheck, BrainCircuit, Calculator, Database, ShieldCheck } from 'lucide-react'

const dimensions = [
  { icon: BrainCircuit, title: 'رفتار در برابر ریسک', text: '۱۲ سؤال درباره واکنش به زیان و نوسان، استقلال در تصمیم‌گیری و خطاهای رفتاری.' },
  { icon: ShieldCheck, title: 'ظرفیت مالی', text: '۴ سؤال درباره افق زمانی، نیاز به نقدشوندگی، منبع پول و اثر زیان بر مخارج ضروری.' },
]

const sources = [
  { label: 'CFA Institute Research Foundation — Financial Risk Tolerance: A Psychometric Review', href: 'https://rpc.cfainstitute.org/research/foundation/2017/financial-risk-tolerance' },
  { label: 'FINRA — Know Your Risk Tolerance', href: 'https://www.finra.org/investors/insights/know-your-risk-tolerance' },
  { label: 'Investor.gov — Gauge Your Risk Tolerance', href: 'https://www.investor.gov/introduction-investing/investing-basics/save-and-invest/gauge-your-risk-tolerance' },
]

export default function RiskMethodology() {
  return (
    <main className="relative min-h-screen overflow-hidden px-4 pb-24 pt-24 sm:pt-28" dir="rtl">
      <div className="pointer-events-none absolute inset-0 opacity-[0.03]" style={{ backgroundImage: 'linear-gradient(rgba(0,212,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(0,212,255,1) 1px, transparent 1px)', backgroundSize: '54px 54px' }} />
      <article className="relative mx-auto max-w-4xl">
        <header className="rounded-2xl border border-neon-cyan/15 bg-surface/55 p-6 sm:p-10">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-neon-cyan/20 bg-neon-cyan/10 px-3 py-1 text-xs text-neon-cyan"><BookOpenCheck size={15} /> روش آزمون رصد</div>
          <h1 className="text-3xl leading-relaxed text-white sm:text-5xl" style={{ fontWeight: 900 }}>روش‌شناسی آزمون ریسک‌پذیری رصد</h1>
          <p className="mt-4 max-w-3xl text-sm leading-8 text-text-muted sm:text-base">این صفحه توضیح می‌دهد آزمون ۱۶ سؤالی رصد چه چیزی را می‌سنجد، نتیجه چگونه ساخته می‌شود و چه محدودیت‌هایی دارد.</p>
          <Link to="/risk-assessment/" className="mt-6 inline-flex h-11 items-center gap-2 rounded-lg bg-neon-green px-5 text-sm text-space transition-colors hover:bg-white" style={{ fontWeight: 900 }}>شروع آزمون رایگان <ArrowLeft size={17} /></Link>
        </header>

        <section className="mt-6 grid gap-4 sm:grid-cols-2">
          {dimensions.map(({ icon: Icon, title, text }) => <div key={title} className="rounded-2xl border border-white/8 bg-surface/40 p-6"><Icon className="text-neon-cyan" size={24} /><h2 className="mt-4 text-lg text-white" style={{ fontWeight: 900 }}>{title}</h2><p className="mt-2 text-sm leading-7 text-text-muted">{text}</p></div>)}
        </section>

        <section className="mt-6 rounded-2xl border border-white/8 bg-surface/40 p-6 sm:p-8">
          <div className="flex items-center gap-3"><Calculator className="text-neon-green" size={24} /><h2 className="text-xl text-white" style={{ fontWeight: 900 }}>امتیاز چگونه محاسبه می‌شود؟</h2></div>
          <div className="mt-5 space-y-4 text-sm leading-8 text-text-muted">
            <p>پاسخ هر سؤال امتیازی از ۱ تا ۴ دارد. جای گزینه‌ها برای هر کاربر جابه‌جا می‌شود، اما امتیاز اصلی هر پاسخ ثابت می‌ماند.</p>
            <p>۱۲ پاسخ رفتاری یک امتیاز بین ۱۲ تا ۴۸ می‌سازند و به یکی از ۱۰ الگوی رفتاری تبدیل می‌شوند. چهار پاسخ ظرفیت مالی نیز جداگانه جمع می‌شوند و نتیجه «محدود»، «متوسط» یا «بالا» می‌سازند.</p>
            <p>این دو نتیجه عمداً با هم ادغام نمی‌شوند؛ ممکن است فرد از نظر رفتاری ریسک‌پذیر باشد، اما به‌دلیل نیاز کوتاه‌مدت به پول، ظرفیت مالی پذیرش زیان او پایین باشد.</p>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-amber-300/15 bg-amber-300/[0.04] p-6 sm:p-8">
          <h2 className="text-xl text-white" style={{ fontWeight: 900 }}>اعتبار و محدودیت آزمون</h2>
          <div className="mt-4 space-y-3 text-sm leading-8 text-text-muted">
            <p>پرسش‌های رصد با استفاده از مفاهیم مالی رفتاری و راهنماهای عمومی سنجش تحمل ریسک طراحی شده‌اند. این پرسشنامه ابزار رسمی یا مورد تأیید CFA Institute، FINRA یا Investor.gov نیست.</p>
            <p>این آزمون یک ابزار آموزشی و خودارزیابی است؛ تشخیص روان‌شناختی، ارزیابی کامل وضعیت مالی یا توصیه شخصی خرید و فروش محسوب نمی‌شود. نتیجه می‌تواند با تغییر درآمد، بدهی، هدف، افق زمانی و تجربه سرمایه‌گذاری تغییر کند.</p>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-white/8 bg-surface/40 p-6 sm:p-8">
          <div className="flex items-center gap-3"><Database className="text-neon-cyan" size={24} /><h2 className="text-xl text-white" style={{ fontWeight: 900 }}>اطلاعات کاربر</h2></div>
          <p className="mt-4 text-sm leading-8 text-text-muted">برای ساخت و ذخیره گزارش اختصاصی، نام، شماره موبایل، سن، جنسیت، رضایت کاربر، پاسخ‌ها و نتیجه آزمون ثبت می‌شود. این اطلاعات برای تهیه گزارش و بهبود خدمات رصد استفاده می‌شود و فروش آن به‌عنوان داده بازاریابی به اشخاص ثالث جزو هدف این آزمون نیست.</p>
        </section>

        <section className="mt-6 rounded-2xl border border-white/8 bg-surface/40 p-6 sm:p-8">
          <h2 className="text-xl text-white" style={{ fontWeight: 900 }}>منابع مبنایی</h2>
          <ul className="mt-4 space-y-3 text-sm leading-7">
            {sources.map((source) => <li key={source.href}><a className="text-neon-cyan hover:text-white" href={source.href} target="_blank" rel="noreferrer">{source.label}</a></li>)}
          </ul>
          <p className="mt-5 border-t border-white/8 pt-4 text-xs leading-6 text-text-muted">نسخه روش‌شناسی: ۱.۰ — آخرین بازبینی: ۲۶ شهریور ۱۴۰۵</p>
        </section>
      </article>
    </main>
  )
}
