import { Link } from 'react-router-dom'

const faqs = [
  ['سایت رصد چیست؟', 'رصد یک پلتفرم فارسی برای تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران است.'],
  ['داده‌های صندوق‌ها از کجا می‌آیند؟', 'اطلاعات صندوق‌ها از منابع رسمی بازار سرمایه مانند فیپیران، TSETMC، کدال و بورس کالا گردآوری می‌شود و تاریخ واقعی هر منبع کنار داده حفظ می‌شود.'],
  ['آیا رتبه اول رصد پیشنهاد خرید است؟', 'خیر. رتبه‌بندی یک ابزار مقایسه داده است و جای بررسی ریسک، نقدشوندگی، امیدنامه و تناسب محصول با هدف سرمایه‌گذار را نمی‌گیرد.'],
]

export default function HomeTrust() {
  return (
    <section className="border-y border-white/[0.06] bg-[#070b13] px-4 py-14 sm:px-6 sm:py-20" aria-labelledby="home-methodology-title">
      <div className="mx-auto max-w-7xl">
        <div className="mx-auto max-w-3xl text-center">
          <span className="text-xs text-neon-cyan" style={{ fontWeight: 900 }}>شفافیت داده و روش تحلیل</span>
          <h2 id="home-methodology-title" className="mt-3 text-2xl leading-10 text-white sm:text-4xl" style={{ fontWeight: 900 }}>
            داده‌های رصد از کجا می‌آیند و رتبه‌بندی چگونه است؟
          </h2>
          <p className="mt-4 text-sm leading-8 text-text-muted sm:text-base">
            رصد تاریخ منبع هر صندوق را نگه می‌دارد و صندوق‌های هم‌نوع را با معیارهای قابل‌مقایسه کنار هم می‌گذارد؛ بنابراین داده قدیمی یک صندوق به‌جای حذف‌شدن، با تاریخ واقعی خودش نمایش داده می‌شود.
          </p>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <article className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-5">
            <h3 className="text-base text-white" style={{ fontWeight: 900 }}>منابع رسمی</h3>
            <p className="mt-3 text-xs leading-7 text-text-muted">داده‌های صندوق، معامله و ترکیب دارایی از منابع رسمی دریافت و با تاریخ انتشار همان منبع نمایش داده می‌شوند.</p>
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <a href="https://www.fipiran.com/" target="_blank" rel="noreferrer" className="text-neon-cyan hover:text-white">فیپیران</a>
              <a href="https://www.tsetmc.com/" target="_blank" rel="noreferrer" className="text-neon-cyan hover:text-white">TSETMC</a>
              <a href="https://codal.ir/" target="_blank" rel="noreferrer" className="text-neon-cyan hover:text-white">کدال</a>
              <a href="https://www.ime.co.ir/" target="_blank" rel="noreferrer" className="text-neon-cyan hover:text-white">بورس کالا</a>
            </div>
          </article>
          <article className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-5">
            <h3 className="text-base text-white" style={{ fontWeight: 900 }}>تاریخ واقعی هر صندوق</h3>
            <p className="mt-3 text-xs leading-7 text-text-muted">اگر منبع یک صندوق دیرتر به‌روزرسانی شود، نزدیک‌ترین داده معتبر همان صندوق همراه تاریخ واقعی آن نمایش داده می‌شود؛ تعداد صندوق‌ها برای یکدست‌کردن جدول کم نمی‌شود.</p>
            <Link to="/compare" className="mt-4 inline-flex text-xs text-emerald-300 hover:text-white" style={{ fontWeight: 850 }}>مقایسه صندوق‌ها ←</Link>
          </article>
          <article className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-5">
            <h3 className="text-base text-white" style={{ fontWeight: 900 }}>رتبه‌بندی، نه توصیه خرید</h3>
            <p className="mt-3 text-xs leading-7 text-text-muted">بازه زمانی، ریسک، اندازه، نقدشوندگی و نوع صندوق باید کنار بازده خوانده شوند. جایگاه اول یک جدول به‌تنهایی بهترین انتخاب برای همه نیست.</p>
            <div className="mt-4 flex flex-wrap gap-3 text-xs">
              <a href="#home-ranking-method" className="text-emerald-300 hover:text-white" style={{ fontWeight: 850 }}>روش رتبه‌بندی</a>
              <Link to="/about" className="text-emerald-300 hover:text-white" style={{ fontWeight: 850 }}>درباره رصد</Link>
            </div>
          </article>
        </div>

        <div className="mx-auto mt-12 max-w-4xl">
          <h2 className="text-center text-xl text-white sm:text-2xl" style={{ fontWeight: 900 }}>پرسش‌های پرتکرار درباره رصد</h2>
          <div className="mt-5 space-y-3">
            {faqs.map(([question, answer]) => (
              <details key={question} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-4">
                <summary className="cursor-pointer text-sm text-white" style={{ fontWeight: 850 }}>{question}</summary>
                <p className="mt-3 border-t border-white/[0.06] pt-3 text-xs leading-7 text-text-muted">{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
