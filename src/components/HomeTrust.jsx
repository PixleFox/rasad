const sources = [['فیپیران','https://www.fipiran.com/'],['TSETMC','https://www.tsetmc.com/'],['کدال','https://codal.ir/'],['بورس کالا','https://www.ime.co.ir/']]
export default function HomeTrust() {
  return (
    <section className="border-y border-white/[0.06] bg-[#070b13] px-4 py-8 sm:px-6" aria-labelledby="home-methodology-title">
      <div className="mx-auto max-w-7xl">
        <h2 id="home-methodology-title" className="mb-3 text-xl font-bold text-white">راهنمای داده‌ها</h2>
        <details className="rounded-xl border border-white/10 px-3 py-2 text-sm text-text-primary">
          <summary className="cursor-pointer font-bold">منابع داده کدام‌اند؟</summary>
          <ul className="mt-2 flex flex-wrap gap-3">
            {sources.map(([title,href]) => <li key={href}><a href={href} target="_blank" rel="noreferrer" className="text-neon-cyan hover:text-white">{title}</a></li>)}
          </ul>
        </details>
        <details className="mt-2 rounded-xl border border-white/10 px-3 py-2 text-sm text-text-primary">
          <summary className="cursor-pointer font-bold">آیا رتبهٔ اول پیشنهاد خرید است؟</summary>
          <p className="mt-2 text-xs leading-6 text-[#A4B7CC]">نه. در کنار بازده، ریسک و نقدشوندگی صندوق و تناسب آن با هدفتان را بررسی کنید.</p>
        </details>
      </div>
    </section>
  )
}
