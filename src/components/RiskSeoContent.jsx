import { Link } from 'react-router-dom'
import { ChevronDown, HelpCircle, SearchCheck } from 'lucide-react'
import { riskSeoFaq } from '../data/riskSeo'

export default function RiskSeoContent() {
  return (
    <section className="mx-auto mt-10 max-w-4xl text-right">
      <details className="group rounded-2xl border border-neon-cyan/10 bg-surface/30">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-neon-cyan/10 text-neon-cyan"><SearchCheck size={20} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm text-white" style={{ fontWeight: 900 }}>راهنمای تست ریسک پذیری و ریسک سنجی</h2>
            <p className="mt-1 text-[0.68rem] text-text-muted">روش آزمون، معنی نتیجه و پاسخ پرسش‌های متداول</p>
          </div>
          <ChevronDown size={18} className="shrink-0 text-text-muted transition-transform group-open:rotate-180" />
        </summary>

        <div className="border-t border-white/8 px-5 pb-6 pt-5">
          <div className="space-y-5 text-xs leading-7 text-text-muted" style={{ fontWeight: 600 }}>
            <div>
              <h3 className="text-base text-white" style={{ fontWeight: 900 }}>تست ریسک پذیری چیست؟</h3>
              <p className="mt-2">آزمون ریسک پذیری کمک می‌کند واکنش رفتاری شما به نوسان و زیان، در کنار توان مالی، افق زمانی و نیاز به نقدشوندگی سنجیده شود. رصد این دو بخش را با ۱۶ سؤال کوتاه بررسی می‌کند.</p>
            </div>
            <div>
              <h3 className="text-base text-white" style={{ fontWeight: 900 }}>نتیجه آزمون چگونه استفاده می‌شود؟</h3>
              <p className="mt-2">پس از پایان تست ریسک سنجی، تیپ سرمایه‌گذاری و ظرفیت تحمل زیان نمایش داده می‌شود و می‌توانید صندوق‌های درآمد ثابت، طلا، سهامی و اهرمی را متناسب‌تر مقایسه کنید. نتیجه آموزشی است و توصیه قطعی خرید یا فروش نیست.</p>
            </div>
          </div>

          <div className="mt-6 grid gap-2 md:grid-cols-2">
            {riskSeoFaq.map((item) => (
              <details key={item.question} className="rounded-xl border border-white/8 bg-space/40 p-4">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-xs leading-6 text-white" style={{ fontWeight: 800 }}>
                  <HelpCircle size={16} className="shrink-0 text-neon-cyan" />
                  {item.question}
                </summary>
                <p className="mt-3 text-[0.68rem] leading-6 text-text-muted">{item.answer}</p>
              </details>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/8 pt-4 text-[0.68rem]">
            <Link className="text-neon-green hover:text-white" to="/risk-assessment/methodology/">روش و مبنای علمی آزمون</Link>
            <Link className="text-neon-cyan hover:text-white" to="/blog/investor-risk-profile/">راهنمای پروفایل ریسک سرمایه‌گذار</Link>
            <Link className="text-neon-cyan hover:text-white" to="/blog/investment-fund-risk/">ریسک صندوق‌های سرمایه‌گذاری</Link>
            <Link className="text-neon-cyan hover:text-white" to="/compare">مقایسه صندوق‌ها</Link>
          </div>
        </div>
      </details>
    </section>
  )
}
