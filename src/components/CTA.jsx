import { motion } from 'framer-motion'
import { ArrowLeft, BarChart3, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function CTA() {
  return (
    <section className="relative overflow-hidden px-4 py-16 sm:py-20">
      <div className="pointer-events-none absolute top-1/2 left-1/2 h-[360px] w-[700px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-neon-violet/[0.08] blur-[120px]" />

      <div className="relative z-10 mx-auto max-w-5xl">
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ duration: 0.6 }}
          className="relative overflow-hidden rounded-3xl border border-neon-cyan/20 bg-[linear-gradient(135deg,rgba(10,17,31,0.96),rgba(124,58,237,0.11))] px-6 py-10 shadow-[0_24px_90px_rgba(0,0,0,0.24)] sm:px-12 sm:py-14"
        >
          <div className="absolute -top-24 -right-24 h-64 w-64 rounded-full bg-neon-cyan/[0.08] blur-3xl" />
          <div className="absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-neon-violet/[0.12] blur-3xl" />

          <div className="relative grid items-center gap-9 lg:grid-cols-[1fr_auto] lg:text-right">
            <div className="text-center lg:text-right">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-neon-cyan/25 bg-neon-cyan/[0.06] px-4 py-1.5 text-xs text-neon-cyan" style={{ fontWeight: 800 }}>
                قدم بعدی را با داده بردارید
              </div>
              <h2 className="text-3xl leading-tight text-white sm:text-4xl lg:text-5xl" style={{ fontWeight: 900 }}>
                صندوق‌ها را مقایسه کنید، بعد تصمیم بگیرید
              </h2>
              <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-[#93A1B5] sm:text-base lg:mx-0" style={{ fontWeight: 600 }}>
                بازده، ریسک و اندازه صندوق‌ها را کنار هم ببینید؛ یا با آزمون ریسک، نقطه شروع مناسب‌تری پیدا کنید.
              </p>
            </div>

            <div className="flex min-w-56 flex-col gap-3">
              <Link
                to="/compare"
                className="group inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-neon-cyan to-[#4F8CFF] px-6 py-4 text-sm text-space shadow-[0_0_34px_rgba(0,212,255,0.24)] transition hover:-translate-y-0.5 hover:brightness-110"
                style={{ fontWeight: 900 }}
              >
                <BarChart3 size={19} /> مقایسه صندوق‌ها <ArrowLeft size={16} className="transition-transform group-hover:-translate-x-1" />
              </Link>
              <Link
                to="/risk-assessment/"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-6 py-4 text-sm text-white transition hover:border-neon-cyan/40 hover:bg-neon-cyan/[0.07]"
                style={{ fontWeight: 800 }}
              >
                <ShieldCheck size={19} className="text-neon-cyan" /> انجام تست ریسک‌پذیری
              </Link>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  )
}
