import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'

const ENAMAD_CODE = '8JgBL6lYWfbiFL869e0rHOmYXMd6DoUB'
const ENAMAD_QUERY = `id=7540484&Code=${ENAMAD_CODE}`
// The same official badge shown on Rasad's Enamad profile; used if the legacy logo endpoint fails.
const ENAMAD_PROFILE_LOGO = 'https://reg2.enamad.ir/rc/outResource/dist/img/logopng/110.png'

function EnamadTrustSeal() {
  const [imageFailed, setImageFailed] = useState(false)

  return (
    <a
      href={`https://trustseal.enamad.ir/?${ENAMAD_QUERY}`}
      target="_blank"
      rel="noopener"
      referrerPolicy="origin"
      aria-label="استعلام نماد اعتماد الکترونیکی رصد در سامانه اینماد (پنجره جدید)"
      className="mt-6 block w-32 rounded-xl bg-white p-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon-cyan"
      data-enamad-seal="7540484"
    >
          <img
            referrerPolicy="origin"
            src={imageFailed ? ENAMAD_PROFILE_LOGO : `https://trustseal.enamad.ir/logo.aspx?${ENAMAD_QUERY}`}
            alt="نماد اعتماد الکترونیکی رصد"
            width="125"
            height="136"
            loading="lazy"
            decoding="async"
            code={ENAMAD_CODE}
            onError={() => setImageFailed(true)}
            className="block h-auto w-full cursor-pointer object-contain"
          />
    </a>
  )
}

const links = {
  'صندوق‌ها': [
    { label: 'درآمد ثابت', to: '/funds/fixed-income' },
    { label: 'صندوق‌های درآمد ثابت بانکی', to: '/highest-bank-investment-fund-return/' },
    { label: 'سهامی', to: '/funds/equity' },
    { label: 'مختلط', to: '/funds/mixed' },
    { label: 'کالایی', to: '/funds/commodity' },
    { label: 'حباب صندوق طلا امروز', to: '/gold-fund-bubble/' },
    { label: 'اهرمی', to: '/funds/leveraged' },
  ],
  'ابزارها': [
    { label: 'سامانه مقایسه', to: '/compare' },
    { label: 'اطلاعات تجمیعی', to: '/aggregate' },
    { label: 'آزمون ریسک پذیری و ریسک سنجی', to: '/risk-assessment/' },
    { label: 'مدیران صندوق‌ها', to: '/managers' },
    { label: 'BenchMark AUM', to: '/benchmark' },
    { label: 'مارکتینگ صندوق‌ها', to: '/marketing' },
    { label: 'رتبه‌بندی صندوق‌ها', to: '/ranking/' },
  ],
  'شرکت': [
    { label: 'وبلاگ رصد', to: '/blog' },
    { label: 'درباره رصد', to: '/about' },
    { label: 'تماس با ما', to: '/about' },
  ],
}

export default function Footer() {
  const [openSection, setOpenSection] = useState(null)

  return (
    <footer className="relative overflow-hidden border-t border-neon-cyan/10 bg-surface/30 backdrop-blur-sm">
      <div className="absolute top-0 right-0 left-0 h-px bg-gradient-to-r from-transparent via-neon-cyan/50 to-transparent" />
      <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-12 lg:px-8 lg:py-16">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-5 md:gap-10">
          <div className="md:col-span-2">
            <div className="mb-3 flex items-center gap-2">
              <img src="/assets/Logo.png" alt="لوگوی سایت رصد" width="854" height="512" loading="lazy" className="h-8 w-auto object-contain" />
              <span className="text-xl text-white" style={{ fontWeight: 900 }}>رصد</span>
            </div>
            <p className="mb-4 max-w-sm text-xs leading-6 text-text-muted sm:mb-6 sm:max-w-xs sm:text-sm" style={{ fontWeight: 600 }}>
              سایت رصد، پلتفرم فارسی تحلیل و مقایسه صندوق‌های سرمایه‌گذاری ایران؛ داده‌های شفاف برای تصمیم‌های بهتر.
            </p>
            <Link to="/about" className="inline-flex text-xs text-neon-cyan transition-colors hover:text-white" style={{ fontWeight: 800 }}>
              درباره رصد و راه‌های ارتباطی
            </Link>
            <EnamadTrustSeal />
          </div>

          {Object.entries(links).map(([title, items]) => (
            <div key={title} className="hidden md:block">
              <h2 className="mb-4 text-sm text-white" style={{ fontWeight: 900 }}>{title}</h2>
              <ul className="space-y-2.5">
                {items.map((item) => <li key={item.label}><Link to={item.to} className="text-sm text-text-muted transition-colors hover:text-neon-cyan" style={{ fontWeight: 600 }}>{item.label}</Link></li>)}
              </ul>
            </div>
          ))}

          <div className="divide-y divide-neon-cyan/10 border-y border-neon-cyan/10 md:hidden">
            {Object.entries(links).map(([title, items]) => {
              const open = openSection === title
              return (
                <div key={title}>
                  <button type="button" onClick={() => setOpenSection(open ? null : title)} className="flex h-11 w-full items-center justify-between text-sm text-white" style={{ fontWeight: 800 }} aria-expanded={open}>
                    {title}<ChevronDown size={17} className={`text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  <div className={`grid overflow-hidden transition-all ${open ? 'grid-rows-[1fr] pb-3' : 'grid-rows-[0fr]'}`}>
                    <ul className="grid min-h-0 grid-cols-2 gap-x-4 gap-y-1 overflow-hidden">
                      {items.map((item) => <li key={item.label}><Link to={item.to} className="block py-1.5 text-xs text-text-muted" style={{ fontWeight: 600 }}>{item.label}</Link></li>)}
                    </ul>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-col items-center justify-between gap-2 border-t border-neon-cyan/10 pt-4 sm:mt-12 sm:flex-row sm:gap-4 sm:pt-6">
          <p className="text-center text-[0.68rem] text-text-muted sm:text-right" style={{ fontWeight: 600 }}>© ۱۴۰۵ رصد. تمامی حقوق محفوظ است.</p>
          <p className="text-center text-[0.68rem] text-text-muted sm:text-left" style={{ fontWeight: 600 }}>داده‌های رسمی برای تصمیم‌های آگاهانه‌تر</p>
        </div>
      </div>
    </footer>
  )
}
