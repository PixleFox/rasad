import { motion } from 'framer-motion'
import { ArrowLeft, BarChart3, Layers3, UsersRound } from 'lucide-react'
import { Link } from 'react-router-dom'

const features = [
  {
    icon: BarChart3,
    title: 'مقایسه دقیق صندوق‌ها',
    desc: 'بازده، ریسک و اندازه صندوق‌ها را کنار هم ببینید و تفاوت‌ها را سریع‌تر پیدا کنید.',
    to: '/compare',
  },
  {
    icon: Layers3,
    title: 'رتبه‌بندی و نمای بازار',
    desc: 'از برترین‌های هر دسته تا جریان پول و اطلاعات تجمیعی بازار را در یک مسیر دنبال کنید.',
    to: '/ranking/',
  },
  {
    icon: UsersRound,
    title: 'شناخت مدیران صندوق‌ها',
    desc: 'صندوق‌های زیرمجموعه و سابقه عملکرد شرکت‌های مدیریت دارایی را شفاف‌تر بررسی کنید.',
    to: '/managers',
  },
]

const containerVariants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.09 } },
}

const cardVariants = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: 'easeOut' } },
}

export default function Features() {
  return (
    <section id="features" className="relative overflow-hidden px-4 py-16 sm:py-20">
      <div className="pointer-events-none absolute top-0 left-1/2 h-72 w-[620px] -translate-x-1/2 rounded-full bg-neon-violet/[0.07] blur-[120px]" />

      <div className="relative z-10 mx-auto max-w-7xl">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ duration: 0.5 }}
          className="mb-9 flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:text-right"
        >
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-neon-violet/30 bg-neon-violet/[0.06] px-4 py-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-neon-violet" />
              <span className="text-sm text-[#A78BFA]" style={{ fontWeight: 700 }}>ابزارهای رصد</span>
            </div>
            <h2 className="text-3xl text-white sm:text-4xl" style={{ fontWeight: 900 }}>
              از داده تا تصمیم، در یک مسیر
            </h2>
          </div>
          <p className="max-w-lg text-sm leading-7 text-[#93A1B5] sm:text-base" style={{ fontWeight: 600 }}>
            مهم‌ترین ابزارها را بدون پیچیدگی پیدا کنید؛ جزئیات بیشتر همیشه یک کلیک فاصله دارد.
          </p>
        </motion.div>

        <motion.div
          variants={containerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-70px' }}
          className="grid grid-cols-1 gap-5 lg:grid-cols-3"
        >
          {features.map(({ icon: Icon, title, desc, to }) => (
            <motion.div key={title} variants={cardVariants}>
              <Link
                to={to}
                className="group flex h-full min-h-52 flex-col rounded-2xl border border-neon-cyan/15 bg-surface/65 p-6 text-right backdrop-blur-sm transition duration-300 hover:-translate-y-1 hover:border-neon-cyan/40 hover:bg-surface"
              >
                <span className="mb-5 grid h-12 w-12 place-items-center rounded-xl border border-neon-cyan/20 bg-neon-cyan/10 text-neon-cyan transition group-hover:shadow-[0_0_24px_rgba(0,212,255,0.18)]">
                  <Icon size={24} strokeWidth={1.8} />
                </span>
                <h3 className="mb-3 text-lg text-white" style={{ fontWeight: 900 }}>{title}</h3>
                <p className="mb-5 flex-1 text-sm leading-7 text-[#93A1B5]" style={{ fontWeight: 600 }}>{desc}</p>
                <span className="inline-flex items-center gap-2 text-sm text-neon-cyan" style={{ fontWeight: 800 }}>
                  ورود به ابزار <ArrowLeft size={16} className="transition-transform group-hover:-translate-x-1" />
                </span>
              </Link>
            </motion.div>
          ))}
        </motion.div>
      </div>
    </section>
  )
}
