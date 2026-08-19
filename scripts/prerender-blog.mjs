import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { blogPosts } from '../src/data/blogPosts.js'
import { riskSeoFaq, riskSeoKeywords, riskSeoPage, riskSeoSections } from '../src/data/riskSeo.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist')
const indexPath = path.join(dist, 'index.html')
const baseHtml = fs.readFileSync(indexPath, 'utf8')
const siteUrl = 'https://ra100.ir'
const brandTitle = 'رصد | سایت رصد برای تحلیل و مقایسه صندوق‌های سرمایه‌گذاری'
const brandDescription = 'سایت رصد ابزار فارسی تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران با داده‌های به‌روز و شاخص اختصاصی رصد است.'

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function blogTableHtml(table) {
  return `<div data-blog-table="${escapeHtml(table.caption)}" style="overflow-x:auto"><table><caption>${escapeHtml(table.caption)}</caption><thead><tr>${table.headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${table.rows.map((row) => `<tr>${row.map((cell, index) => index === 0 ? `<th scope="row">${escapeHtml(cell)}</th>` : `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}

function blogChartHtml(chart) {
  const maxValue = Math.max(...chart.items.map((item) => Math.abs(Number(item.value) || 0)), 1)
  const rows = chart.items.map((item) => {
    const value = Number(item.value) || 0
    const width = Math.max(Math.abs(value) / maxValue * 100, value === 0 ? 0 : 2)
    const color = value > 0 ? '#44e3a1' : value < 0 ? '#fb7185' : '#64748b'
    return `<li data-chart-value="${escapeHtml(value)}" style="margin:0 0 12px"><span>${escapeHtml(item.label)}</span> <strong dir="ltr">${escapeHtml(item.display)}</strong><span aria-hidden="true" style="display:block;height:10px;margin-top:4px;background:#18202d;border-radius:999px;overflow:hidden"><i style="display:block;width:${width.toFixed(2)}%;height:100%;background:${color};border-radius:999px"></i></span></li>`
  }).join('')
  return `<figure data-blog-chart><figcaption>${escapeHtml(chart.caption)}</figcaption><ol>${rows}</ol></figure>`
}

function writePage(route, { title, description, canonical, type = 'website', keywords = [], jsonLd = [], body }) {
  const outputPath = path.join(dist, ...route.split('/').filter(Boolean), 'index.html')
  fs.mkdirSync(path.dirname(outputPath), { recursive: true })

  const metadata = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    keywords.length ? `<meta name="keywords" content="${escapeHtml(keywords.join('، '))}" />` : '',
    `<meta property="og:type" content="${escapeHtml(type)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    ...jsonLd.map((item) => `<script type="application/ld+json">${JSON.stringify(item)}</script>`),
  ].filter(Boolean).join('\n    ')

  const cleanHtml = baseHtml
    .replace(/<meta name="description" content="[\s\S]*?" \/>/, '')
    .replace(/<meta property="og:type" content="[\s\S]*?" \/>/, '')
    .replace(/<link rel="canonical" href="[\s\S]*?" \/>/, '')
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')

  const html = cleanHtml
    .replace(/<title>[\s\S]*?<\/title>/, metadata)
    .replace('<div id="root"></div>', `<div id="root">${body}</div>`)

  fs.writeFileSync(outputPath, html)
}

function articleJsonLd(post, canonical) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    description: post.description,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    inLanguage: 'fa-IR',
    mainEntityOfPage: canonical,
    author: { '@type': 'Organization', name: 'رصد' },
    publisher: { '@type': 'Organization', name: 'رصد', url: siteUrl },
  }
}

function faqJsonLd(post) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: post.faq.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  }
}

function faqListJsonLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  }
}

function organizationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${siteUrl}/#organization`,
    name: 'رصد',
    alternateName: ['سایت رصد', 'Rasad', 'ra100'],
    url: siteUrl,
    logo: `${siteUrl}/favicon.png`,
    description: 'رصد یا سایت رصد یک پلتفرم فارسی برای تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران است.',
  }
}

function websiteJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    name: 'رصد',
    alternateName: ['سایت رصد', 'Rasad'],
    url: siteUrl,
    inLanguage: 'fa-IR',
    publisher: { '@id': `${siteUrl}/#organization` },
  }
}

function homeBody() {
  return `
    <main dir="rtl">
      <h1>سایت رصد؛ ابزار تحلیل و مقایسه صندوق‌های سرمایه‌گذاری ایران</h1>
      <p>رصد یک سایت فارسی برای تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران است. سایت رصد داده‌های صندوق‌ها را از نظر بازدهی، دارایی تحت مدیریت، ریسک، جریان پول و شاخص‌های تحلیلی کنار هم قرار می‌دهد تا تصمیم‌گیری شفاف‌تر شود.</p>
      <p>یکی از ابزارهای اصلی رصد، <a href="/risk-assessment">آزمون ریسک پذیری</a> و تست ریسک سنجی سرمایه گذاری است؛ ابزاری برای شناخت تحمل ریسک قبل از انتخاب صندوق.</p>
      <section>
        <h2>رصد چه کمکی می‌کند؟</h2>
        <ul>
          <li>مقایسه صندوق‌های درآمد ثابت، سهامی، مختلط، طلا، اهرمی، شاخصی، بخشی، جسورانه و بازارگردانی</li>
          <li>رتبه‌بندی صندوق‌ها بر اساس داده‌های قابل مقایسه</li>
          <li>نمایش اطلاعات تجمیعی بازار صندوق‌های سرمایه‌گذاری</li>
          <li>بررسی مدیران صندوق‌ها و ابزارهای تحلیلی مرتبط با بازاریابی صندوق‌ها</li>
          <li><a href="/risk-assessment">آزمون ریسک پذیری</a> و پیشنهاد صندوق متناسب با تیپ سرمایه‌گذار</li>
        </ul>
      </section>
      <section>
        <h2>صفحه‌های مهم سایت رصد</h2>
        <ul>
          <li><a href="/compare">مقایسه صندوق‌های سرمایه‌گذاری</a></li>
          <li><a href="/ranking">رتبه‌بندی صندوق‌ها</a></li>
          <li><a href="/funds/fixed-income">صندوق‌های درآمد ثابت</a></li>
          <li><a href="/funds/commodity">صندوق‌های طلا و کالایی</a></li>
          <li><a href="/risk-assessment">آزمون ریسک پذیری و تست ریسک سنجی رصد</a></li>
          <li><a href="/about">درباره سایت رصد</a></li>
        </ul>
      </section>
    </main>
  `
}

function aboutBody() {
  return `
    <main dir="rtl">
      <h1>سایت رصد چیست؟</h1>
      <p>سایت رصد در نشانی ${siteUrl} یک پلتفرم داده‌محور برای تحلیل و مقایسه صندوق‌های سرمایه‌گذاری ایران است. رصد خودش صندوق سرمایه‌گذاری نیست؛ نقش آن نمایش، تحلیل، رتبه‌بندی و مقایسه داده‌های صندوق‌ها برای تصمیم‌گیری شفاف‌تر است.</p>
      <section>
        <h2>رصد برای چه کسانی ساخته شده است؟</h2>
        <p>رصد برای سرمایه‌گذاران، مدیران صندوق، تیم‌های بازاریابی صندوق‌ها و افرادی ساخته شده که می‌خواهند صندوق‌های سرمایه‌گذاری ایران را با داده‌های منظم‌تر بررسی کنند.</p>
      </section>
      <section>
        <h2>رصد چه داده‌هایی را نمایش می‌دهد؟</h2>
        <p>در سایت رصد می‌توان اطلاعاتی مانند بازدهی، دارایی تحت مدیریت، گروه صندوق، جریان پول، داده‌های مقایسه‌ای و شاخص‌های تحلیلی صندوق‌ها را بررسی کرد.</p>
      </section>
      <section>
        <h2>آزمون ریسک پذیری رصد</h2>
        <p>رصد علاوه بر نمایش داده صندوق‌ها، <a href="/risk-assessment">آزمون ریسک پذیری</a> و تست ریسک سنجی سرمایه گذاری هم دارد. این آزمون کمک می‌کند کاربر قبل از انتخاب صندوق، سطح تحمل ریسک و تیپ سرمایه‌گذاری خود را بهتر بشناسد.</p>
      </section>
      <section>
        <h2>نام‌های مرتبط با رصد</h2>
        <p>این سرویس با نام‌های رصد، سایت رصد، Rasad و ra100 شناخته می‌شود. دامنه رسمی رصد ${siteUrl} است.</p>
      </section>
    </main>
  `
}

const brandFaq = [
  {
    question: 'سایت رصد چیست؟',
    answer: 'سایت رصد یک پلتفرم فارسی برای تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران است.',
  },
  {
    question: 'آدرس رسمی سایت رصد چیست؟',
    answer: 'آدرس رسمی سایت رصد https://ra100.ir/ است.',
  },
  {
    question: 'آیا رصد خودش صندوق سرمایه‌گذاری است؟',
    answer: 'خیر. رصد صندوق سرمایه‌گذاری نیست و داده‌های صندوق‌ها را برای تحلیل، مقایسه و تصمیم‌گیری شفاف‌تر نمایش می‌دهد.',
  },
]

function blogIndexBody() {
  return `
    <main dir="rtl">
      <h1>وبلاگ رصد؛ راهنمای انتخاب و مقایسه صندوق‌های سرمایه‌گذاری</h1>
      <p>رصد یک ابزار مقایسه صندوق‌های سرمایه‌گذاری در ایران است. در وبلاگ رصد، مفاهیم مهم صندوق‌ها ساده و کاربردی توضیح داده می‌شود.</p>
      <ul>
        ${blogPosts.map((post) => `<li><a href="/blog/${post.slug}">${escapeHtml(post.title)}</a><p>${escapeHtml(post.description)}</p></li>`).join('\n        ')}
      </ul>
    </main>
  `
}

function postBody(post) {
  return `
    <article dir="rtl">
      <h1>${escapeHtml(post.title)}</h1>
      <p>${escapeHtml(post.hero)}</p>
      ${post.sections.map((section) => `
        <section>
          <h2>${escapeHtml(section.heading)}</h2>
          ${section.body ? section.body.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('\n') : ''}
          ${section.list ? `<ul>${section.list.map((item) => `<li>${escapeHtml(item)}</li>`).join('\n')}</ul>` : ''}
          ${section.table ? blogTableHtml(section.table) : ''}
          ${section.chart ? blogChartHtml(section.chart) : ''}
          ${section.note ? `<aside>${section.note.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('\n')}</aside>` : ''}
        </section>
      `).join('\n')}
      <section>
        <h2>پرسش‌های پرتکرار</h2>
        ${post.faq.map((item) => `<h3>${escapeHtml(item.question)}</h3><p>${escapeHtml(item.answer)}</p>`).join('\n')}
      </section>
      <section>
        <h2>مسیرهای مرتبط در رصد</h2>
        <ul>${post.relatedLinks.map((link) => `<li><a href="${escapeHtml(link.to)}">${escapeHtml(link.label)}</a></li>`).join('\n')}</ul>
      </section>
      ${post.sources?.length ? `
        <section>
          <h2>منابع رسمی</h2>
          <ul>${post.sources.map((source) => `<li><a href="${escapeHtml(source.href)}">${escapeHtml(source.label)}</a></li>`).join('\n')}</ul>
        </section>
      ` : ''}
    </article>
  `
}

function rankingBody() {
  return `
    <main dir="rtl">
      <nav aria-label="breadcrumb"><a href="/">رصد</a> / <span>رتبه‌بندی صندوق‌های سرمایه‌گذاری</span></nav>
      <h1>رتبه‌بندی صندوق‌های سرمایه‌گذاری ایران</h1>
      <p>در صفحه رتبه‌بندی صندوق‌های سرمایه‌گذاری رصد می‌توانید جایگاه صندوق‌ها را بر اساس بازدهی یا دارایی تحت مدیریت و در بازه زمانی انتخابی بررسی کنید. رتبه‌بندی برای غربال‌گری و مقایسه اولیه است و به‌تنهایی توصیه خرید یا فروش محسوب نمی‌شود.</p>
      <section>
        <h2>رتبه‌بندی صندوق‌ها را چگونه بخوانیم؟</h2>
        <p>ابتدا گروه صندوق را مشخص کنید؛ صندوق‌های سهامی، درآمد ثابت، مختلط، طلا، اهرمی و شاخصی هدف و سطح ریسک یکسانی ندارند. سپس معیار رتبه‌بندی و بازه زمانی را کنترل کنید و عملکرد صندوق را در بیش از یک بازه ببینید.</p>
      </section>
      <section>
        <h2>چه معیارهایی کنار رتبه مهم‌اند؟</h2>
        <ul>
          <li>نوع صندوق و تناسب آن با هدف و افق زمانی سرمایه‌گذار</li>
          <li>پایداری بازدهی در بازه‌های مختلف، نه فقط رتبه یک دوره کوتاه</li>
          <li>دارایی تحت مدیریت، نقدشوندگی و شیوه صدور و ابطال یا معامله</li>
          <li>ریسک، نوسان و ویژگی‌های خاص هر گروه صندوق</li>
        </ul>
      </section>
      <section>
        <h2>بعد از رتبه‌بندی چه کنیم؟</h2>
        <p>چند صندوق هم‌گروه را انتخاب کنید و در <a href="/compare">صفحه مقایسه صندوق‌ها</a> کنار هم ببینید. اگر هنوز سطح ریسک مناسب خود را نمی‌دانید، ابتدا <a href="/risk-assessment">آزمون ریسک پذیری رصد</a> را انجام دهید.</p>
      </section>
      <p><a href="/blog/fund-ranking-guide">راهنمای کامل خواندن رتبه‌بندی صندوق‌ها</a></p>
    </main>
  `
}

function riskBody() {
  return `
    <main dir="rtl">
      <nav aria-label="breadcrumb">
        <a href="/">سایت رصد</a> / <span>آزمون ریسک پذیری</span>
      </nav>
      <h1>آزمون ریسک پذیری رایگان و تست ریسک سنجی سرمایه گذاری</h1>
      <p>آزمون ریسک پذیری رصد یک تست ریسک سنجی سرمایه گذاری است که کمک می‌کند قبل از انتخاب صندوق، میزان تحمل ریسک، واکنش شما به نوسان بازار و تیپ رفتاری سرمایه‌گذاری‌تان روشن‌تر شود.</p>
      <p>در این صفحه می‌توانید تست ریسک پذیری را انجام دهید، نتیجه آموزشی دریافت کنید و سپس صندوق‌های مناسب‌تر را در سایت رصد مقایسه کنید. این آزمون برای عبارت‌های ${riskSeoKeywords.map(escapeHtml).join('، ')} طراحی شده است.</p>
      <section>
        <h2>آزمون ریسک پذیری چیست؟</h2>
        <p>آزمون ریسک پذیری یا تست ریسک سنجی مجموعه‌ای از پرسش‌های رفتاری است که نشان می‌دهد فرد در برابر افت بازار، ضرر کوتاه‌مدت، سود ناگهانی، توصیه اطرافیان و تصمیم‌گیری در شرایط نامطمئن چه واکنشی دارد. شناخت این رفتارها برای انتخاب صندوق سرمایه‌گذاری اهمیت زیادی دارد.</p>
      </section>
      <section>
        <h2>تست ریسک سنجی سرمایه گذاری چه کاربردی دارد؟</h2>
        <p>نتیجه تست ریسک سنجی به شما نمی‌گوید دقیقاً چه چیزی بخرید، اما کمک می‌کند بدانید صندوق درآمد ثابت، صندوق طلا، صندوق سهامی یا صندوق اهرمی با روحیه و افق زمانی شما سازگارتر است یا نه. بعد از آزمون می‌توانید داده صندوق‌ها را در رصد دقیق‌تر مقایسه کنید.</p>
      </section>
      ${riskSeoSections.map((section) => `
        <section>
          <h2>${escapeHtml(section.title)}</h2>
          <p>${escapeHtml(section.body)}</p>
        </section>
      `).join('\n')}
      <section>
        <h2>پرسش‌های پرتکرار آزمون ریسک سنجی</h2>
        ${riskSeoFaq.map((item) => `<h3>${escapeHtml(item.question)}</h3><p>${escapeHtml(item.answer)}</p>`).join('\n')}
      </section>
      <section>
        <h2>بعد از شناخت ریسک چه کار کنیم؟</h2>
        <p>بعد از انجام آزمون ریسک پذیری، بهتر است صندوق‌ها را فقط بر اساس بازدهی کوتاه‌مدت انتخاب نکنید. در رصد می‌توانید وارد صفحه <a href="/compare">مقایسه صندوق‌ها</a> یا <a href="/ranking">رتبه‌بندی صندوق‌ها</a> شوید و داده‌ها را کنار نتیجه تست ریسک سنجی ببینید.</p>
      </section>
      <p><a href="/risk-assessment">شروع آزمون ریسک پذیری رایگان</a></p>
    </main>
  `
}

function breadcrumbJsonLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  }
}

writePage('/', {
  title: brandTitle,
  description: brandDescription,
  canonical: `${siteUrl}/`,
  keywords: ['سایت رصد', 'رصد', 'Rasad', 'مقایسه صندوق سرمایه گذاری', 'رتبه بندی صندوق‌ها'],
  body: homeBody(),
  jsonLd: [organizationJsonLd(), websiteJsonLd(), faqListJsonLd(brandFaq)],
})

writePage('/about', {
  title: 'سایت رصد چیست؟ | درباره رصد',
  description: 'درباره سایت رصد؛ پلتفرم فارسی تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران در نشانی ra100.ir.',
  canonical: `${siteUrl}/about`,
  keywords: ['سایت رصد چیست', 'درباره رصد', 'رصد چیست', 'Rasad'],
  body: aboutBody(),
  jsonLd: [organizationJsonLd(), faqListJsonLd(brandFaq)],
})

writePage('/blog', {
  title: 'وبلاگ رصد | راهنمای صندوق‌های سرمایه‌گذاری',
  description: 'آموزش و راهنمای انتخاب، مقایسه و رتبه‌بندی صندوق‌های سرمایه‌گذاری ایران با داده‌های رصد.',
  canonical: `${siteUrl}/blog`,
  keywords: ['وبلاگ رصد', 'صندوق سرمایه گذاری', 'مقایسه صندوق‌ها'],
  body: blogIndexBody(),
  jsonLd: [{
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'وبلاگ رصد',
    url: `${siteUrl}/blog`,
    inLanguage: 'fa-IR',
  }],
})

writePage('/ranking', {
  title: 'رتبه‌بندی صندوق‌های سرمایه‌گذاری ایران | رصد',
  description: 'رتبه‌بندی صندوق‌های سرمایه‌گذاری ایران بر اساس بازدهی و دارایی در بازه دلخواه، همراه با مسیر مقایسه صندوق‌های هم‌گروه در رصد.',
  canonical: `${siteUrl}/ranking`,
  keywords: ['رتبه بندی صندوق های سرمایه گذاری', 'مقایسه رتبه صندوق ها', 'رتبه صندوق های درآمد ثابت', 'رتبه صندوق های سهامی'],
  body: rankingBody(),
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: 'رتبه‌بندی صندوق‌های سرمایه‌گذاری ایران',
      description: 'رتبه‌بندی صندوق‌های سرمایه‌گذاری ایران بر اساس بازدهی و دارایی در بازه دلخواه.',
      url: `${siteUrl}/ranking`,
      inLanguage: 'fa-IR',
    },
    breadcrumbJsonLd([
      { name: 'رصد', url: `${siteUrl}/` },
      { name: 'رتبه‌بندی صندوق‌ها', url: `${siteUrl}/ranking` },
    ]),
  ],
})

for (const post of blogPosts) {
  const canonical = `${siteUrl}/blog/${post.slug}`
  writePage(`/blog/${post.slug}`, {
    title: `${post.title} | رصد`,
    description: post.description,
    canonical,
    type: 'article',
    keywords: post.keywords,
    body: postBody(post),
    jsonLd: [articleJsonLd(post, canonical), faqJsonLd(post)],
  })
}

const riskJsonLd = [
  {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'آزمون ریسک پذیری رصد',
    alternateName: ['تست ریسک پذیری', 'تست ریسک سنجی', 'آزمون ریسک سنجی سرمایه گذاری'],
    url: `${siteUrl}/risk-assessment`,
    applicationCategory: 'FinanceApplication',
    operatingSystem: 'Web',
    inLanguage: 'fa-IR',
    description: riskSeoPage.description,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'IRR' },
  },
  breadcrumbJsonLd([
    { name: 'رصد', url: `${siteUrl}/` },
    { name: 'آزمون ریسک پذیری', url: `${siteUrl}/risk-assessment` },
  ]),
  faqListJsonLd(riskSeoFaq),
]

for (const route of [riskSeoPage.canonicalPath, ...riskSeoPage.aliases]) {
  writePage(route, {
    title: riskSeoPage.title,
    description: riskSeoPage.description,
    canonical: `${siteUrl}${riskSeoPage.canonicalPath}`,
    type: 'website',
    keywords: riskSeoKeywords,
    body: riskBody(),
    jsonLd: riskJsonLd,
  })
}

function refreshSitemap() {
  const sitemapPath = path.join(root, 'public', 'sitemap.xml')
  const current = fs.readFileSync(sitemapPath, 'utf8')
  const withoutBlogUrls = current.replace(/\n\s*<url><loc>https:\/\/ra100\.ir\/blog(?:\/[^<]*)?<\/loc><lastmod>[^<]+<\/lastmod><priority>[^<]+<\/priority><\/url>/g, '')
  const latestBlogDate = blogPosts.reduce((latest, post) => post.updatedAt > latest ? post.updatedAt : latest, '')
  const blogUrls = [
    `  <url><loc>${siteUrl}/blog</loc><lastmod>${latestBlogDate}</lastmod><priority>0.8</priority></url>`,
    ...blogPosts.map((post) => `  <url><loc>${siteUrl}/blog/${escapeHtml(post.slug)}</loc><lastmod>${post.updatedAt}</lastmod><priority>0.8</priority></url>`),
  ].join('\n')
  const updated = withoutBlogUrls.replace(/\n<\/urlset>\s*$/, `\n${blogUrls}\n</urlset>\n`)

  fs.writeFileSync(sitemapPath, updated)
  fs.writeFileSync(path.join(dist, 'sitemap.xml'), updated)
}

refreshSitemap()
console.log(`Prerendered 2 brand pages, 1 ranking page, ${blogPosts.length + 1} blog pages and ${riskSeoPage.aliases.length + 1} risk pages.`)
