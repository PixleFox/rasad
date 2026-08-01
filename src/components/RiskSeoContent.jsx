import { Link } from 'react-router-dom'
import { CheckCircle2, HelpCircle, SearchCheck } from 'lucide-react'
import { riskResultBands, riskSeoFaq, riskSeoSections, riskSeoSources } from '../data/riskSeo'

export default function RiskSeoContent({ onStart }) {
  return (
    <section className="mx-auto mt-16 max-w-5xl text-right">
      <div className="rounded-3xl border border-neon-cyan/10 bg-surface/35 p-5 sm:p-8">
        <div className="mb-6 flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-neon-cyan/10 text-neon-cyan"><SearchCheck size={22} /></span>
          <div>
            <h2 className="text-2xl leading-10 text-white" style={{ fontWeight: 900 }}>پاسخ سریع: این تست چه نتیجه‌ای می‌دهد؟</h2>
            <p className="mt-2 text-sm leading-8 text-text-muted" style={{ fontWeight: 600 }}>
              در ۱۲ موقعیت واقعی، تحمل نوسان، استقلال تصمیم و انضباط رفتاری شما سنجیده می‌شود. در پایان امتیاز ۱۲ تا ۴۸، تیپ رفتاری و نکات قابل‌اقدام خود را می‌بینید؛ نتیجه توصیه خرید یا تضمین بازده نیست.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {riskSeoSections.map((section) => (
            <article key={section.title} className="rounded-2xl border border-white/10 bg-space/45 p-5">
              <CheckCircle2 className="mb-3 text-neon-green" size={20} />
              <h3 className="text-base leading-7 text-white" style={{ fontWeight: 900 }}>{section.title}</h3>
              <p className="mt-3 text-xs leading-7 text-text-muted" style={{ fontWeight: 600 }}>{section.body}</p>
            </article>
          ))}
        </div>

        <div className="mt-7 overflow-hidden rounded-2xl border border-neon-green/15 bg-neon-green/5">
          <div className="p-5 pb-3">
            <h2 className="text-lg text-white" style={{ fontWeight: 900 }}>جدول تفسیر امتیاز تست ریسک پذیری</h2>
            <p className="mt-2 text-xs leading-7 text-text-muted">این بازه‌ها خلاصه‌اند؛ نتیجه کامل یکی از ۱۰ تیپ رفتاری را نمایش می‌دهد.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-right text-xs">
              <thead className="bg-space/55 text-white"><tr><th className="p-4">امتیاز</th><th className="p-4">برداشت اولیه</th><th className="p-4">معنا</th><th className="p-4">اقدام بعدی</th></tr></thead>
              <tbody>{riskResultBands.map((band) => <tr key={band.score} className="border-t border-white/10 align-top text-text-muted"><td className="p-4 text-neon-green" style={{ fontWeight: 900 }}>{band.score}</td><td className="p-4 text-white" style={{ fontWeight: 800 }}>{band.label}</td><td className="p-4 leading-6">{band.meaning}</td><td className="p-4 leading-6">{band.action}</td></tr>)}</tbody>
            </table>
          </div>
        </div>

        <div className="mt-7 grid gap-4 md:grid-cols-2">
          {riskSeoFaq.map((item) => (
            <details key={item.question} className="group rounded-2xl border border-white/10 bg-space/45 p-5">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm text-white" style={{ fontWeight: 900 }}>
                <HelpCircle size={18} className="text-neon-cyan" />
                {item.question}
              </summary>
              <p className="mt-3 text-xs leading-7 text-text-muted" style={{ fontWeight: 600 }}>{item.answer}</p>
            </details>
          ))}
        </div>

        <div className="mt-7 rounded-2xl border border-white/10 bg-space/45 p-5">
          <h2 className="text-base text-white" style={{ fontWeight: 900 }}>روش و منابع</h2>
          <p className="mt-2 text-xs leading-7 text-text-muted">رصد میان تمایل رفتاری به ریسک و توان مالی پذیرش زیان تفاوت می‌گذارد. برای تصمیم واقعی، نتیجه را کنار افق زمانی، نیاز نقدینگی و هدف سرمایه‌گذاری ببینید.</p>
          <ul className="mt-3 space-y-2 text-xs">{riskSeoSources.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer" className="text-neon-cyan hover:underline">{source.title}</a></li>)}</ul>
          <p className="mt-3 text-[0.68rem] text-text-muted/75">بازبینی محتوای صفحه: ۱۰ مرداد ۱۴۰۵</p>
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-4 rounded-2xl border border-neon-cyan/15 bg-neon-cyan/5 p-5 sm:flex-row">
          <p className="text-sm leading-7 text-text-primary" style={{ fontWeight: 700 }}>
            برای شروع، آزمون را انجام دهید و بعد نتیجه را با صفحه مقایسه صندوق‌های رصد کامل‌تر بررسی کنید.
          </p>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={onStart} className="rounded-xl bg-neon-green px-5 py-3 text-xs text-space" style={{ fontWeight: 900 }}>شروع تست ریسک پذیری</button>
            <Link to="/compare" className="rounded-xl border border-white/10 px-5 py-3 text-xs text-text-muted transition-colors hover:text-neon-cyan" style={{ fontWeight: 800 }}>مقایسه صندوق‌ها</Link>
          </div>
        </div>
      </div>
    </section>
  )
}
