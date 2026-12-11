import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { riskSeoFaq, riskSeoKeywords, riskSeoPage } from '../data/riskSeo'
import { goldBubbleFaq, goldBubbleSeo } from '../data/goldBubbleSeo'
import { datasetLicense } from '../data/datasetLicense'
import { leveragedPortfolioSeo } from '../data/leveragedPortfolioSeo'
import { twoXPortfolioPage } from '../lib/twoXPortfolio'

const DEFAULT = {
  title: 'رصد | سایت رصد برای تحلیل و مقایسه صندوق‌های سرمایه‌گذاری',
  description: 'سایت رصد ابزار فارسی تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران با داده‌های به‌روز و شاخص اختصاصی رصد است.',
}

const pages = {
  '/': DEFAULT,
  '/aggregate': { title: 'اطلاعات تجمیعی صندوق‌های سرمایه‌گذاری | رصد', description: 'نمای کلی دارایی، بازدهی و جریان پول انواع صندوق‌های سرمایه‌گذاری ایران.' },
  '/funds/fixed-income': { title: 'صندوق‌های درآمد ثابت؛ مقایسه نرخ و بازدهی | رصد', description: 'مقایسه صندوق‌های درآمد ثابت بر اساس بازدهی، دارایی تحت مدیریت، نرخ اعلامی و شاخص رصد.' },
  '/highest-bank-investment-fund-return': {
    title: 'بالاترین سود صندوق سرمایه گذاری بانکها',
    description: 'جدول به‌روز صندوق‌های درآمد ثابت بانکی؛ مقایسه بازده ساده و مرکب، نرخ اعلامی منبع‌دار، بانک مرتبط، مدیر، AUM و روش خرید؛ مرتب‌شده بر اساس بالاترین بازده.',
    canonicalPath: '/highest-bank-investment-fund-return/',
    keywords: ['بالاترین سود صندوق سرمایه گذاری بانکها', 'صندوق درآمد ثابت بانکی', 'سود ساده صندوق بانکی', 'سود مرکب صندوق بانکی'],
  },
  '/best-monthly-dividend-fixed-income-funds': {
    title: 'بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه',
    description: 'جدول زنده بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه؛ مرتب‌شده بر اساس بازده سالانه همراه زمان پرداخت و روش خرید از کارگزاری یا سایت صندوق.',
    canonicalPath: '/best-monthly-dividend-fixed-income-funds/',
    keywords: ['بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه', 'صندوق درآمد ثابت ماهانه', 'صندوق با سود ماهیانه', 'سود ماهانه صندوق درآمد ثابت'],
  },
  '/investment-fund-profit-calculator': {
    title: 'محاسبه آنلاین سود صندوق سرمایه گذاری | رصد',
    description: 'ماشین حساب آنلاین سود صندوق سرمایه گذاری بر اساس بازده واقعی صندوق انتخاب‌شده؛ محاسبه سود برای مدت دلخواه به روش مرکب یا بانکی.',
    canonicalPath: '/investment-fund-profit-calculator/',
    keywords: ['محاسبه آنلاین سود صندوق سرمایه گذاری', 'ماشین حساب سود صندوق', 'محاسبه سود مرکب صندوق', 'محاسبه سود بانکی صندوق', 'محاسبه بازده صندوق'],
  },
  '/funds/equity': { title: 'مقایسه صندوق‌های سهامی ایران | رصد', description: 'رتبه‌بندی و مقایسه صندوق‌های سهامی بر اساس بازدهی، ریسک، حباب NAV و دارایی.' },
  '/funds/mixed': { title: 'مقایسه صندوق‌های مختلط | رصد', description: 'اطلاعات و رتبه‌بندی صندوق‌های سرمایه‌گذاری مختلط ایران.' },
  '/funds/commodity': { title: 'صندوق‌های کالایی و طلا | رصد', description: 'مقایسه صندوق‌های کالایی و طلا بر اساس بازدهی، حباب NAV، ریسک و شاخص رصد.' },
  '/gold-fund-bubble': { title: goldBubbleSeo.title, description: goldBubbleSeo.description, canonicalPath: goldBubbleSeo.path, keywords: goldBubbleSeo.keywords },
  '/silver-fund-bubble': { title: 'حباب صندوق‌های نقره امروز | حباب NAV و ذاتی', description: 'مقایسه حباب NAV، حباب ذاتی، حباب کل و درصد شمش نقره صندوق‌های نقره ایران با داده پورتفوی کدال و بورس کالا.', canonicalPath: '/silver-fund-bubble/', keywords: ['حباب صندوق نقره', 'صندوق نقره', 'قیمت شمش نقره', 'حباب NAV صندوق نقره'] },
  '/funds/leveraged': { title: 'صندوق‌های اهرمی؛ بازدهی و حباب NAV | رصد', description: 'رتبه‌بندی صندوق‌های اهرمی ایران و مقایسه بازدهی، حباب NAV و دارایی تحت مدیریت.' },
  '/leveraged-fund-portfolio': { title: leveragedPortfolioSeo.title, description: leveragedPortfolioSeo.description, canonicalPath: leveragedPortfolioSeo.path, keywords: leveragedPortfolioSeo.keywords },
  '/two-x-fund-portfolio': { title: twoXPortfolioPage.title, description: twoXPortfolioPage.description, canonicalPath: twoXPortfolioPage.path },
  '/funds/index-fund': { title: 'صندوق‌های شاخصی ایران | رصد', description: 'مقایسه عملکرد و دارایی صندوق‌های سرمایه‌گذاری شاخصی.' },
  '/funds/sector': { title: 'صندوق‌های بخشی ایران | رصد', description: 'رتبه‌بندی صندوق‌های بخشی بازار سرمایه ایران بر اساس بازدهی و شاخص رصد.' },
  '/funds/market-maker': { title: 'صندوق‌های بازارگردانی | رصد', description: 'اطلاعات دارایی و عملکرد صندوق‌های اختصاصی بازارگردانی ایران.' },
  '/funds/venture': { title: 'صندوق‌های جسورانه ایران | رصد', description: 'فهرست و مقایسه صندوق‌های سرمایه‌گذاری جسورانه و خطرپذیر ایران.' },
  '/funds/other': { title: 'سایر صندوق‌های سرمایه‌گذاری | رصد', description: 'اطلاعات صندوق‌های نیکوکاری، املاک، پروژه و دیگر انواع صندوق‌های سرمایه‌گذاری.' },
  '/managers': { title: 'رتبه‌بندی مدیران صندوق‌های سرمایه‌گذاری | رصد', description: 'مقایسه شرکت‌های مدیریت دارایی بر اساس مجموع دارایی، تعداد صندوق و تغییر رتبه.' },
  '/managers/rank-history': { title: 'نمودار تغییر رتبه مدیران صندوق‌ها | رصد', description: 'مشاهده روند تاریخی رتبه شرکت‌های مدیریت دارایی بر اساس مجموع دارایی تحت مدیریت.' },
  '/benchmark': { title: 'مقایسه رشد AUM صندوق‌ها | BenchMark رصد', description: 'نمودار مقایسه شیب رشد دارایی تحت مدیریت صندوق‌های رشد، فردا، ثبات، آکورد، آفاق، کاج، نشان، دامون، ثمر و داریک.' },
  '/benchmark/managers': { title: 'مقایسه رشد AUM شرکت‌های مدیریت دارایی | رصد', description: 'نمودار مقایسه مجموع دارایی تحت مدیریت آبان، زاگرس، ویستا، پاداش، معیار، خط ارزش، آسمان، نوویرا و آرمان آتی.' },
  '/ranking': { title: 'رتبه‌بندی صندوق‌ها بر اساس بازدهی | رصد', description: 'رتبه‌بندی صندوق‌ها بر اساس بازدهی در بازه زمانی دلخواه؛ مشاهده رتبه و بازدهی صندوق‌های سرمایه‌گذاری ایران.', canonicalPath: '/ranking/' },
  '/compare': { title: 'مقایسه صندوق‌های سرمایه‌گذاری | رصد', description: 'مقایسه مستقیم عملکرد، ریسک، دارایی و شاخص رصد صندوق‌های سرمایه‌گذاری.' },
  '/marketing': { title: 'تحلیل بازاریابی صندوق‌های سرمایه‌گذاری | رصد', description: 'تحلیل جریان پول، بازارگردانی و عملکرد بازاریابی صندوق‌های سرمایه‌گذاری.' },
  '/marketing/b2b': { title: 'داشبورد بازاریابی نهادی | رصد', description: 'فضای خصوصی روابط، پیگیری‌ها و فرصت‌های بازاریابی نهادی صندوق‌های سرمایه‌گذاری.' },
  '/marketing/holders': { title: 'دارندگان عمده و تغییرات مالکیت صندوق‌ها | رصد', description: 'تاریخچه تغییر تعداد واحد و درصد مالکیت دارندگان عمده صندوق‌های قابل معامله با داده TSETMC.' },
  '/live-flow': { title: 'جریان زنده پول صندوق‌ها | رصد', description: 'رصد جریان ورود و خروج پول و معاملات صندوق‌های قابل معامله.' },
  '/options': { title: 'محاسبه سود و زیان آپشن بورس؛ رایگان | رصد', description: 'قراردادهای اختیار معامله ایران را برای سناریوی صعود، ریزش و کاورد کال با هزینه واقعی، نقطه سربه‌سر و سود و زیان مقایسه کنید.' },
  '/recommendation': { title: riskSeoPage.title, description: riskSeoPage.description },
  '/risk-assessment': { title: riskSeoPage.title, description: riskSeoPage.description },
  '/risk-test': { title: riskSeoPage.title, description: riskSeoPage.description },
  '/risk-profile-test': { title: riskSeoPage.title, description: riskSeoPage.description },
  '/risk-assessment/methodology': { title: 'روش‌شناسی آزمون ریسک‌پذیری رصد', description: 'روش طراحی، امتیازدهی، منابع، محدودیت‌ها و نحوه استفاده از اطلاعات در آزمون ۱۶ سؤالی ریسک‌پذیری رصد.' },
  '/blog': { title: 'وبلاگ رصد | راهنمای صندوق‌های سرمایه‌گذاری', description: 'آموزش و راهنمای انتخاب، مقایسه و رتبه‌بندی صندوق‌های سرمایه‌گذاری ایران با داده‌های رصد.' },
  '/about': { title: 'درباره رصد | تحلیل صندوق‌های سرمایه‌گذاری', description: 'رصد، پلتفرم تحلیل داده و مقایسه صندوق‌های سرمایه‌گذاری ایران.' },
}

function setMeta(selector, attributes) {
  let element = document.head.querySelector(selector)
  if (!element) { element = document.createElement('meta'); document.head.appendChild(element) }
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value))
}

function setJsonLd(id, data) {
  let element = document.head.querySelector(`script[data-rasad-jsonld="${id}"]`)
  if (!data) {
    element?.remove()
    return
  }
  if (!element) {
    element = document.createElement('script')
    element.type = 'application/ld+json'
    element.setAttribute('data-rasad-jsonld', id)
    document.head.appendChild(element)
  }
  element.textContent = JSON.stringify(data)
}

function removeStaticJsonLdTypes(types) {
  document.head.querySelectorAll('script[type="application/ld+json"]:not([data-rasad-jsonld])').forEach((element) => {
    try {
      const payload = JSON.parse(element.textContent)
      if (types.has(payload?.['@type'])) element.remove()
    } catch {
      // Invalid third-party markup is left untouched for separate validation.
    }
  })
}

export default function Seo() {
  const { pathname } = useLocation()
  const [blogPost, setBlogPost] = useState(null)

  useEffect(() => {
    let active = true
    const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '')
    const match = normalizedPath.match(/^\/blog\/([^/]+)$/)
    if (!match) {
      setBlogPost(null)
      return () => { active = false }
    }
    const slug = decodeURIComponent(match[1])
    import('../data/blogPosts').then(({ getBlogPost }) => {
      if (active) setBlogPost(getBlogPost(slug) || { slug, notFound: true })
    })
    return () => { active = false }
  }, [pathname])

  useEffect(() => {
    const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '')
    const managerPage = normalizedPath.startsWith('/managers/') && normalizedPath !== '/managers/rank-history'
    const fundPage = /^\/fund\/[^/]+$/.test(normalizedPath)
    const marketingFundPage = /^\/marketing\/fund\/[^/]+$/.test(normalizedPath)
    const blogMatch = normalizedPath.match(/^\/blog\/([^/]+)$/)
    const blogSlug = blogMatch ? decodeURIComponent(blogMatch[1]) : null
    const blogResolved = blogPost?.slug === blogSlug
    const activeBlogPost = blogResolved && !blogPost.notFound ? blogPost : null
    if (blogMatch && !blogResolved) return
    const riskPage = normalizedPath === '/recommendation' || normalizedPath === '/risk-assessment' || normalizedPath === '/risk-test' || normalizedPath === '/risk-profile-test'
    const goldBubblePage = normalizedPath === '/gold-fund-bubble'
    const profitCalculatorPage = normalizedPath === '/investment-fund-profit-calculator'
    const riskMethodologyPage = normalizedPath === '/risk-assessment/methodology'
    const page = activeBlogPost
      ? { title: activeBlogPost.slug === "gold-fund-disadvantages" ? "معایب صندوق سرمایه‌گذاری طلا؛ ۵ ریسک پیش از خرید | رصد" : `${activeBlogPost.title} | رصد`, description: activeBlogPost.description, canonicalPath: ["gold-fund-disadvantages", "how-to-buy-gold-investment-fund"].includes(activeBlogPost.slug) ? `${normalizedPath}/` : undefined }
      : managerPage
      ? { title: 'اطلاعات مدیر صندوق | رصد', description: 'داشبورد دارایی، عملکرد و صندوق‌های تحت مدیریت نهاد مالی.' }
      : fundPage
      ? { title: 'تحلیل و مقایسه بازدهی صندوق سرمایه‌گذاری | رصد', description: 'صفحه اختصاصی صندوق شامل بازدهی، دارایی، جریان پول، مدیر صندوق، NAV، تابلو معاملات و مقایسه با صندوق‌های هم‌نوع.' }
      : marketingFundPage
      ? { title: 'داشبورد بازاریابی صندوق سرمایه‌گذاری | رصد', description: 'تحلیل مدیریتی جذب و خروج پول، رفتار حقیقی و حقوقی، نقدشوندگی، بازارگردانی و جایگاه رقابتی صندوق سرمایه‌گذاری.' }
      : pages[normalizedPath] || DEFAULT
    const categoryCanonical = /^\/funds\/[^/]+$/.test(normalizedPath) ? `${normalizedPath}/` : null
    const canonicalPath = riskPage ? riskSeoPage.canonicalPath : page.canonicalPath || categoryCanonical || normalizedPath
    const canonicalUrl = `https://ra100.ir${canonicalPath}`
    const noindex = normalizedPath.startsWith('/admin/') || normalizedPath === '/triggers' || normalizedPath === '/marketing/b2b'
    removeStaticJsonLdTypes(new Set([
      'Organization',
      ...(activeBlogPost ? ['Article', 'FAQPage'] : []),
      ...(riskPage ? ['FAQPage', 'WebApplication'] : []),
      ...(goldBubblePage ? ['FAQPage', 'Dataset', 'WebPage'] : []),
    ]))
    document.title = page.title
    setMeta('meta[name="description"]', { name: 'description', content: page.description })
    setMeta('meta[name="robots"]', { name: 'robots', content: noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large' })
    setMeta('meta[property="og:title"]', { property: 'og:title', content: page.title })
    setMeta('meta[property="og:description"]', { property: 'og:description', content: page.description })
    setMeta('meta[property="og:url"]', { property: 'og:url', content: canonicalUrl })
    setMeta('meta[property="og:type"]', { property: 'og:type', content: activeBlogPost ? 'article' : 'website' })
    setMeta('meta[name="keywords"]', { name: 'keywords', content: activeBlogPost ? activeBlogPost.keywords.join('، ') : riskPage ? riskSeoKeywords.join('، ') : page.keywords ? page.keywords.join('، ') : 'مقایسه صندوق سرمایه‌گذاری، صندوق درآمد ثابت، صندوق طلا، رتبه‌بندی صندوق‌ها، رصد' })
    let canonical = document.head.querySelector('link[rel="canonical"]')
    if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical) }
    canonical.href = canonicalUrl

    setJsonLd('article', activeBlogPost ? {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: activeBlogPost.title,
      description: activeBlogPost.description,
      datePublished: activeBlogPost.publishedAt,
      dateModified: activeBlogPost.updatedAt,
      inLanguage: 'fa-IR',
      mainEntityOfPage: canonicalUrl,
      author: { '@type': 'Organization', name: 'رصد' },
      publisher: { '@type': 'Organization', name: 'رصد', url: 'https://ra100.ir' },
    } : null)
    setJsonLd('faq', activeBlogPost || riskPage || goldBubblePage ? {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: (activeBlogPost ? activeBlogPost.faq : riskPage ? riskSeoFaq : goldBubbleFaq).map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    } : null)
    setJsonLd('webapp', riskPage ? {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'تست ریسک پذیری رصد',
      url: 'https://ra100.ir/risk-assessment/',
      applicationCategory: 'FinanceApplication',
      inLanguage: 'fa-IR',
      description: riskSeoPage.description,
      dateModified: riskSeoPage.updatedAt,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'IRR' },
    } : null)
    setJsonLd('profit-calculator', profitCalculatorPage ? {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'محاسبه آنلاین سود صندوق سرمایه گذاری',
      url: 'https://ra100.ir/investment-fund-profit-calculator/',
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      inLanguage: 'fa-IR',
      description: pages['/investment-fund-profit-calculator'].description,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'IRR' },
    } : null)
    setJsonLd('risk-methodology', riskMethodologyPage ? {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: 'روش‌شناسی آزمون ریسک‌پذیری رصد',
      url: 'https://ra100.ir/risk-assessment/methodology/',
      inLanguage: 'fa-IR',
      dateModified: '2026-09-17',
      isPartOf: { '@id': 'https://ra100.ir/#website' },
      about: { '@id': 'https://ra100.ir/risk-assessment/' },
    } : null)
    setJsonLd('gold-bubble', goldBubblePage ? {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      '@id': `${canonicalUrl}#dataset`,
      name: 'جدول حباب صندوق طلا امروز',
      description: goldBubbleSeo.description,
      url: canonicalUrl,
      inLanguage: 'fa-IR',
      creator: { '@id': 'https://ra100.ir/#organization' },
      temporalCoverage: new Date().toISOString().slice(0, 10),
      isAccessibleForFree: true,
      license: datasetLicense,
      keywords: goldBubbleSeo.keywords,
    } : null)
    setJsonLd('gold-bubble-page', goldBubblePage ? {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${canonicalUrl}#webpage`,
      name: 'حباب صندوق طلا؛ جدول حباب صندوق‌های طلا امروز',
      description: goldBubbleSeo.description,
      url: canonicalUrl,
      inLanguage: 'fa-IR',
      dateModified: new Date().toISOString().slice(0, 10),
      isPartOf: { '@id': 'https://ra100.ir/#website' },
      about: ['حباب صندوق طلا', 'حباب NAV', 'حباب ذاتی صندوق طلا', 'حباب کل صندوق طلا'],
      mainEntity: { '@id': `${canonicalUrl}#dataset` },
    } : null)
    setJsonLd('organization', {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': 'https://ra100.ir/#organization',
      name: 'رصد',
      alternateName: ['سایت رصد', 'Rasad', 'ra100'],
      url: 'https://ra100.ir',
      logo: 'https://ra100.ir/favicon.png',
      description: 'رصد یا سایت رصد یک پلتفرم فارسی برای تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران است که داده‌های صندوق‌ها را برای تصمیم‌گیری شفاف‌تر نمایش می‌دهد.',
    })
    setJsonLd('website', {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': 'https://ra100.ir/#website',
      name: 'رصد',
      alternateName: ['سایت رصد', 'Rasad'],
      url: 'https://ra100.ir',
      inLanguage: 'fa-IR',
      publisher: { '@id': 'https://ra100.ir/#organization' },
    })
    if (!fundPage) {
      document.head.querySelectorAll('script[data-fund-jsonld]').forEach((el) => el.remove())
    }
  }, [pathname, blogPost])
  return null
}
