import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { blogPosts } from '../src/data/blogPosts.js'
import { riskSeoFaq, riskSeoKeywords, riskSeoPage, riskSeoSections } from '../src/data/riskSeo.js'
import { goldBubbleFaq, goldBubbleSeo } from '../src/data/goldBubbleSeo.js'
import { datasetLicense } from '../src/data/datasetLicense.js'
import { twoXPortfolioPage } from '../src/lib/twoXPortfolio.js'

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

function normalizeText(value = '') {
  return String(value || '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim()
}

const collidingFundSlugs = new Set(['نگین'])

function fundSlug(fund) {
  const base = normalizeText(fund.symbol || fund.smallSymbolName || fund.name || fund.regNo || fund.insCode)
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  if (collidingFundSlugs.has(base)) {
    const suffix = normalizeText(fund.regNo || fund.insCode || '')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
    if (suffix) return `${base}-${suffix}`
  }
  if (encodeURIComponent(base).length <= 150) return base
  const suffix = normalizeText(fund.regNo || fund.insCode || '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  let head = ''
  for (const ch of base) {
    const next = `${head}${ch}`.replace(/-+$/g, '')
    if (encodeURIComponent(suffix ? `${next}-${suffix}` : next).length > 150) break
    head = `${head}${ch}`
  }
  return `${head.replace(/-+$/g, '')}${suffix ? `-${suffix}` : ''}`
}

function fundTypeLabel(type) {
  return ({
    4: 'درآمد ثابت',
    5: 'کالایی',
    6: 'سهامی',
    7: 'مختلط',
    11: 'بازارگردانی',
    12: 'جسورانه',
    13: 'پروژه',
    16: 'خصوصی',
    17: 'نیکوکاری',
    18: 'املاک و مستغلات',
    21: 'بخشی',
    22: 'اهرمی',
    23: 'شاخصی',
    24: 'تضمین اصل سرمایه',
    25: 'بازنشستگی',
  })[Number(type)] || 'صندوق سرمایه‌گذاری'
}

function faNumber(value) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString('fa-IR') : '—'
}

function billionToman(rial) {
  return Number.isFinite(Number(rial)) ? faNumber(Math.round(Number(rial) / 1e10)) : '—'
}

function cleanFundName(fund) {
  return normalizeText(fund.name)
    .replace(/(^|\s)رمایه\s*گذاری/g, '$1سرمایه گذاری')
    .replace(/^صندوق سرمایه گذاری\s+سرمایه گذاری\s+/g, 'صندوق سرمایه گذاری ')
}

async function loadFundPages() {
  const today = new Date().toISOString().slice(0, 10)
  try {
    const response = await fetch(`${siteUrl}/api/funds/compare?date=${today}`)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    const seen = new Set()
    return (data.funds || data.items || [])
      .map((item) => {
        const fund = {
          ...item,
          name: cleanFundName(item),
          symbol: item.symbol || item.smallSymbolName || null,
          type: item.type ?? item.fundType,
          sizeRial: item.sizeRial ?? item.fundSize ?? item.netAsset,
          manager: item.manager || item.fundManager || '',
        }
        return { ...fund, slug: fundSlug(fund), dataDate: data.date || today }
      })
      .filter((fund) => fund.slug && !seen.has(fund.slug) && seen.add(fund.slug))
  } catch (error) {
    console.warn(`Skipped fund-page prerender: ${error.message}`)
    return []
  }
}

async function loadRankingSnapshot() {
  const requestedDate = new Date().toISOString().slice(0, 10)
  try {
    const response = await fetch(`${siteUrl}/api/funds/compare?date=${requestedDate}`)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    const funds = data.items || data.funds || []
    const rows = funds.map((item, index) => ({
      ...item,
      _sourceIndex: index,
      name: cleanFundName(item),
      symbol: item.symbol || item.smallSymbolName || '',
      type: item.type ?? item.fundType,
      dataDate: item._rasadReturnDate || item._rasadDataDate || String(item.date || data.date || requestedDate).slice(0, 10),
    })).sort((a, b) => {
      const av = Number(a.annualEfficiency)
      const bv = Number(b.annualEfficiency)
      if (!Number.isFinite(av) && !Number.isFinite(bv)) return a._sourceIndex - b._sourceIndex
      if (!Number.isFinite(av)) return 1
      if (!Number.isFinite(bv)) return -1
      return bv - av
    })
    return { requestedDate, rows }
  } catch (error) {
    console.warn(`Skipped ranking-table prerender: ${error.message}`)
    return { requestedDate, rows: [] }
  }
}

async function loadGoldBubbleData() {
  const today = new Date().toISOString().slice(0, 10)
  try {
    const [fundResponse, portfolioResponse, underlyingResponse] = await Promise.all([
      fetch(`${siteUrl}/api/funds/compare?date=${today}`),
      fetch(`${siteUrl}/api/gold-portfolios/latest`),
      fetch(`${siteUrl}/api/gold-underlying-bubbles`),
    ])
    if (!fundResponse.ok) throw new Error(`funds HTTP ${fundResponse.status}`)
    const [fundData, portfolioData, underlying] = await Promise.all([
      fundResponse.json(),
      portfolioResponse.ok ? portfolioResponse.json() : Promise.resolve(null),
      underlyingResponse.ok ? underlyingResponse.json() : Promise.resolve(null),
    ])
    const listedFunds = (fundData.items || fundData.funds || [])
      .map((item) => ({
        ...item,
        name: cleanFundName(item),
        symbol: normalizeText(item.symbol || item.smallSymbolName),
        type: Number(item.type ?? item.fundType),
        isETF: item.isETF ?? item.typeOfInvest === 'Negotiable',
        slug: fundSlug({ ...item, symbol: item.symbol || item.smallSymbolName }),
      }))
      .filter((fund) => {
        if (fund.type !== 5 || !fund.isETF || !fund.symbol || !fund.insCode) return false
        const text = `${fund.name} ${fund.symbol}`
        if (/نقره|سیمین|سیلور|پلاتا|نقراط|نقرابی|نقران|نقرسا|نقرفام|نقرین/i.test(text)) return false
        if (/زعفران|سحرخیز|نهال/i.test(text)) return false
        if (/انرژی|نفت|برق|گاز|سینرژی/i.test(text)) return false
        return true
      })
    const knownCodes = new Set(listedFunds.map((fund) => String(fund.insCode)))
    const newGoldEtfs = [{
      regNo: 'tsetmc-zariran', symbol: 'زریران', name: 'صندوق سرمایه‌گذاری کالای داریوش',
      insCode: '7171962866271439', type: 5, isETF: true, isCatalogOnly: true,
      slug: 'زریران',
    }].filter((fund) => !knownCodes.has(String(fund.insCode)))
    const listedWithNew = [...listedFunds, ...newGoldEtfs]
    const listedIds = new Set(listedWithNew.map((fund) => String(fund.regNo)))
    const portfolioOnly = (portfolioData?.rows || [])
      .filter((item) => /طلا/.test(item.fundName || '') && !item.symbol && !listedIds.has(String(item.fundId)))
      .map((item) => ({
        regNo: String(item.fundId), symbol: '', name: item.fundName, type: 5, isETF: false,
        isPortfolioOnly: true, slug: fundSlug({ name: item.fundName, regNo: item.fundId }),
      }))
    const funds = [...listedWithNew, ...portfolioOnly]

    const priceEntries = await Promise.all(funds.map(async (fund) => {
      if (!fund.insCode) return [fund.insCode, null]
      try {
        const response = await fetch(`${siteUrl}/api/tsetmc-quality-cache?insCode=${encodeURIComponent(fund.insCode)}`)
        const data = response.ok ? await response.json() : null
        return [fund.insCode, data?.quality || data]
      } catch {
        return [fund.insCode, null]
      }
    }))
    const prices = new Map(priceEntries)
    const portfolios = new Map()
    for (const row of portfolioData?.rows || []) {
      if (normalizeText(row.symbol)) portfolios.set(`symbol:${normalizeText(row.symbol)}`, row)
      if (row.fundId) portfolios.set(`fund:${row.fundId}`, row)
    }
    const rows = funds.map((fund) => {
      const market = prices.get(fund.insCode)
      const portfolio = portfolios.get(`symbol:${fund.symbol}`) || portfolios.get(`fund:${fund.regNo}`)
      const usable = portfolio?.status === 'ok' && underlying
      const intrinsicBubble = usable
        ? ((portfolio.goldBarAssetPct || 0) / 100) * underlying.goldBarBubblePct + ((portfolio.goldCoinAssetPct || 0) / 100) * underlying.goldCoinBubblePct
        : null
      const marketBubble = Number.isFinite(Number(market?.bubblePct)) ? Number(market.bubblePct) : null
      return {
        ...fund,
        marketPrice: market?.pLastTrade ?? null,
        redemptionNav: market?.pRedTran ?? fund.cancelNav ?? null,
        marketBubble,
        barPct: portfolio?.goldBarAssetPct ?? null,
        coinPct: portfolio?.goldCoinAssetPct ?? null,
        reportDate: portfolio?.reportEndDate ?? null,
        intrinsicBubble,
        totalBubble: marketBubble != null && intrinsicBubble != null ? marketBubble + intrinsicBubble : null,
      }
    }).sort((a, b) => {
      if (!Number.isFinite(a.totalBubble) && !Number.isFinite(b.totalBubble)) return String(a.symbol || a.name).localeCompare(String(b.symbol || b.name), 'fa')
      if (!Number.isFinite(a.totalBubble)) return 1
      if (!Number.isFinite(b.totalBubble)) return -1
      return a.totalBubble - b.totalBubble
    })
    return { rows, date: fundData.date || today, requestedPortfolioDate: portfolioData?.requestedReportEndDate, underlying }
  } catch (error) {
    console.warn(`Skipped gold-bubble data prerender: ${error.message}`)
    return { rows: [], date: today, requestedPortfolioDate: null, underlying: null }
  }
}

function bubblePercent(value) {
  return Number.isFinite(value) ? `${value > 0 ? '+' : ''}${Number(value).toLocaleString('fa-IR', { maximumFractionDigits: 2 })}٪` : '—'
}

function goldBubbleBody(data) {
  const completeRows = data.rows.filter((row) => Number.isFinite(row.totalBubble))
  const closestToZero = [...completeRows].sort((a, b) => Math.abs(a.totalBubble) - Math.abs(b.totalBubble))[0]
  const lowestTotal = [...completeRows].sort((a, b) => a.totalBubble - b.totalBubble)[0]
  const lowestNav = data.rows.filter((row) => Number.isFinite(row.marketBubble)).sort((a, b) => a.marketBubble - b.marketBubble)[0]
  const tableRows = data.rows.map((row) => `
    <tr>
      <th scope="row">${row.insCode && !row.isCatalogOnly ? `<a href="/fund/${encodeURIComponent(row.slug)}/">${escapeHtml(row.symbol || row.name)}</a>` : `<span>${escapeHtml(row.symbol || row.name)}</span>`}<small>${escapeHtml(row.name)}${row.isPortfolioOnly ? ' · صدور و ابطالی' : row.isCatalogOnly ? ' · تازه‌وارد بازار' : ''}</small></th>
      <td>${faNumber(row.marketPrice)}</td><td>${faNumber(row.redemptionNav)}</td>
      <td>${bubblePercent(row.marketBubble)}</td><td>${bubblePercent(row.barPct)}</td><td>${bubblePercent(row.coinPct)}</td>
      <td>${bubblePercent(row.intrinsicBubble)}</td><td>${bubblePercent(row.totalBubble)}</td><td>${escapeHtml(row.reportDate || '—')}</td>
    </tr>`).join('')
  return `
    <main dir="rtl">
      <nav aria-label="مسیر صفحه"><a href="/">رصد</a> / <a href="/funds/commodity/">صندوق‌های طلا</a> / حباب صندوق طلا</nav>
      <h1>حباب صندوق‌های طلا امروز</h1>
      <p>در جدول حباب صندوق‌های طلا امروز، حباب NAV، حباب ذاتی و حباب کل ${faNumber(data.rows.length)} صندوق را همراه با نمودار مقایسه‌ای، مرتب‌سازی از کمترین حباب و تاریخ واقعی هر منبع می‌بینید. حباب صندوق طلا فاصله قیمت معامله‌شده با NAV یا ارزش دارایی‌های پشتوانه آن است.</p>
      <p>تاریخ داده صندوق‌ها: ${escapeHtml(data.date)}؛ تاریخ ترکیب دارایی مورد درخواست: ${escapeHtml(data.requestedPortfolioDate || '—')}؛ تاریخ شمش و سکه: ${escapeHtml(data.underlying?.imePrices?.GoldBar?.source_date || '—')}؛ تاریخ دلار: ${escapeHtml(data.underlying?.prices?.USD?.source_date || '—')}؛ تاریخ اونس: ${escapeHtml(data.underlying?.prices?.XAUUSD?.source_date || '—')}.</p>
      <nav aria-label="فهرست مطالب حباب صندوق طلا"><h2>راهنمای این صفحه</h2><ol><li><a href="#lowest-gold-bubble">کمترین حباب صندوق طلا امروز</a></li><li><a href="#gold-bubble-table">جدول حباب صندوق‌های طلا</a></li><li><a href="#gold-bubble-guide">حباب صندوق طلا چیست و چگونه محاسبه می‌شود؟</a></li><li><a href="#gold-bubble-types">تفاوت حباب NAV، ذاتی و کل</a></li><li><a href="#how-to-read-gold-bubble">روش استفاده از جدول حباب</a></li><li><a href="#gold-bubble-faq">سؤالات پرتکرار</a></li></ol></nav>
      <section id="lowest-gold-bubble"><h2>امروز کدام صندوق طلا کمترین حباب را دارد؟</h2><p>کمترین حباب کل: ${escapeHtml(lowestTotal?.symbol || '—')} با ${bubblePercent(lowestTotal?.totalBubble)}. کمترین حباب NAV: ${escapeHtml(lowestNav?.symbol || '—')} با ${bubblePercent(lowestNav?.marketBubble)}. نزدیک‌ترین حباب کل به صفر: ${escapeHtml(closestToZero?.symbol || '—')} با ${bubblePercent(closestToZero?.totalBubble)}.</p><p>«کمترین حباب» یعنی منفی‌ترین مقدار، اما «نزدیک‌ترین به صفر» کمترین فاصله از ارزش مبناست. این دو مفهوم یکسان نیستند و نتیجه با تغییر قیمت بازار و NAV در طول روز به‌روزرسانی می‌شود.</p></section>
      <section id="gold-bubble-table"><h2>جدول حباب صندوق‌های طلا امروز</h2><p>جدول از کمترین حباب کل مرتب شده است. هر ردیف قیمت بازار، NAV ابطال، سهم شمش و سکه، حباب ذاتی و حباب کل همان صندوق را با تاریخ واقعی گزارش نشان می‌دهد.</p><table><thead><tr><th>صندوق</th><th>آخرین قیمت</th><th>NAV ابطال</th><th>حباب NAV</th><th>درصد شمش</th><th>درصد سکه</th><th>حباب ذاتی</th><th>حباب کل</th><th>تاریخ پورتفو</th></tr></thead><tbody>${tableRows}</tbody></table></section>
      <section id="gold-bubble-guide"><h2>حباب صندوق طلا چیست و چگونه محاسبه می‌شود؟</h2><p>حباب صندوق طلا نشان می‌دهد قیمت خریدوفروش هر واحد صندوق چقدر با ارزش مبنای آن فاصله دارد. اگر قیمت بازار بالاتر از NAV باشد حباب مثبت و اگر پایین‌تر باشد حباب منفی است. این عدد برای مقایسه قیمت‌گذاری صندوق‌ها مفید است، اما به‌تنهایی بهترین زمان خرید یا فروش را تعیین نمی‌کند.</p><p><a href="/blog/how-to-calculate-gold-fund-bubble/">آموزش مرحله‌به‌مرحله محاسبه حباب صندوق طلا با مثال</a></p><p><a href="/blog/positive-negative-gold-fund-bubble/">حباب مثبت و منفی صندوق طلا چه معنایی دارد؟</a></p><p><a href="/blog/nav-intrinsic-total-gold-fund-bubble/">تفاوت حباب NAV، حباب ذاتی و حباب کل</a></p><p><a href="/blog/good-gold-fund-bubble-percentage/">حباب صندوق طلا چند درصد مناسب است؟</a></p><p><a href="/blog/is-negative-gold-fund-bubble-buy-opportunity/">آیا حباب منفی صندوق طلا فرصت خرید است؟</a></p><p><a href="/blog/why-gold-fund-bubble-changes/">چرا حباب صندوق طلا تغییر می‌کند؟</a></p><p><a href="/blog/gold-fund-bubble-impact-on-return/">تأثیر حباب صندوق طلا بر بازده چیست؟</a></p><h3>فرمول محاسبه حباب NAV صندوق طلا</h3><p>حباب NAV = (قیمت بازار منهای NAV ابطال) تقسیم بر NAV ابطال، ضرب در ۱۰۰. مثلاً اگر قیمت بازار ۱۰٬۲۰۰ ریال و NAV ابطال ۱۰٬۰۰۰ ریال باشد، حباب NAV مثبت ۲ درصد است.</p><h3>حباب صندوق طلا چند درصد مناسب است؟</h3><p>عدد ثابت و همیشگی وجود ندارد. نزدیک‌بودن حباب به صفر فقط نشان می‌دهد فاصله قیمت بازار و ارزش مبنا کمتر است. تازگی NAV، نقدشوندگی، فاصله سفارش خرید و فروش، ترکیب شمش و سکه و افق سرمایه‌گذاری نیز باید بررسی شود.</p><h3>آیا حباب منفی صندوق طلا فرصت خرید است؟</h3><p>نه لزوماً. حباب منفی می‌تواند از فشار فروش، تأخیر انتشار NAV، نقدشوندگی پایین یا تغییر سریع قیمت شمش و سکه ایجاد شود. این عدد زمانی اطلاعات مفیدتری دارد که NAV تازه، حجم معاملات مناسب و فاصله سفارش خرید و فروش عادی باشد.</p></section>
      <section id="gold-bubble-types"><h2>تفاوت حباب NAV، حباب ذاتی و حباب کل صندوق طلا</h2><h3>حباب NAV صندوق طلا</h3><p>حباب NAV از اختلاف درصدی آخرین قیمت معامله با NAV ابطال محاسبه می‌شود. حباب مثبت یعنی واحد صندوق بالاتر از NAV و حباب منفی یعنی پایین‌تر از NAV معامله می‌شود.</p><h3>حباب ذاتی صندوق طلا</h3><p>حباب ذاتی در رصد اثر وزنی حباب شمش و سکه در پورتفوی صندوق است. وزن هر دارایی از آخرین گزارش قابل‌استفاده کدال گرفته می‌شود و تاریخ واقعی گزارش در جدول باقی می‌ماند.</p><h3>حباب کل صندوق طلا</h3><p>حباب کل تقریبی از جمع حباب NAV و حباب ذاتی به دست می‌آید. این عدد برای مقایسه قیمت بازار صندوق با NAV و وضعیت دارایی‌های طلای پشتوانه در یک نما استفاده می‌شود.</p></section>
      <section id="how-to-read-gold-bubble"><h2>چطور از جدول حباب صندوق طلا استفاده کنیم؟</h2><ol><li>ابتدا تاریخ قیمت، NAV و گزارش ترکیب دارایی را کنترل کنید.</li><li>برای مقایسه قیمت‌گذاری، حباب NAV و حباب کل را از کمترین به بیشترین ببینید.</li><li>حباب منفی را به‌تنهایی سیگنال خرید ندانید و نقدشوندگی و فاصله سفارش خرید و فروش را نیز بررسی کنید.</li><li>سهم شمش و سکه را کنار حباب ذاتی بخوانید تا منشأ تفاوت صندوق‌ها روشن شود.</li></ol><p>برای بررسی بازده و نقدشوندگی در کنار حباب، از <a href="/funds/commodity/">صفحه صندوق‌های طلا</a> و <a href="/compare/">مقایسه صندوق‌ها</a> استفاده کنید.</p></section>
      <section><h2>حباب صندوق طلا چه تفاوتی با حباب سکه دارد؟</h2><p>حباب سکه فاصله قیمت بازار سکه با ارزش طلای موجود در آن است. حباب صندوق طلا فاصله قیمت واحد صندوق با NAV یا برآورد ارزش دارایی‌های پشتوانه را نشان می‌دهد. چون ترکیب شمش و سکه صندوق‌ها متفاوت است، حباب آن‌ها نیز الزاماً مانند حباب سکه رفتار نمی‌کند.</p></section>
      <section id="gold-bubble-faq"><h2>سؤالات پرتکرار حباب صندوق طلا</h2>${goldBubbleFaq.map((item) => `<article><h3>${escapeHtml(item.question)}</h3><p>${escapeHtml(item.answer)}</p></article>`).join('')}</section>
      <p>منابع: <a href="https://www.fipiran.com/">فیپیران</a>، <a href="https://www.tsetmc.com/">TSETMC</a>، <a href="https://codal.ir/">کدال</a> و <a href="https://www.ime.co.ir/">بورس کالای ایران</a>.</p>
    </main>`
}

function writePage(route, { title, description, canonical, type = 'website', keywords = [], jsonLd = [], body, bootData = null, bootHtml = null, noindex = false }) {
  const outputPath = path.join(dist, ...route.split('/').filter(Boolean), 'index.html')
  fs.mkdirSync(path.dirname(outputPath), { recursive: true })

  const metadata = [
    `<title>${escapeHtml(title)}</title>`,
    noindex ? '<meta name="robots" content="noindex, nofollow" />' : '',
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

  const bootTitle = String(title || 'رصد').replace(/\s*\|\s*رصد.*$/, '')
  const bootShell = `
    ${bootHtml || `<div data-app-boot aria-live="polite" style="min-height:100vh;background:#05070f;padding:96px 20px 40px;color:#fff;font-family:Tahoma,Arial,sans-serif;direction:rtl"><div style="max-width:1152px;margin:0 auto"><p style="font-size:30px;line-height:1.5;margin:0 0 10px;font-weight:900">${escapeHtml(bootTitle)}</p><p style="margin:0;color:#8a94a6;font-size:13px">در حال دریافت آخرین داده‌ها…</p></div></div>`}
    ${bootData ? `<script>window.__RASAD_FUND_DATA__=${JSON.stringify(bootData).replace(/</g, '\\u003c')}</script>` : ''}
    <div data-prerender-content style="display:none!important">${body}</div>
  `

  const html = cleanHtml
    .replace(/<title>[\s\S]*?<\/title>/, metadata)
    .replace('<div id="root"></div>', `<div id="root">${bootShell}</div>`)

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
          <li><a href="/ranking/">رتبه‌بندی صندوق‌ها</a></li>
          <li><a href="/funds/fixed-income">صندوق‌های درآمد ثابت</a></li>
          <li><a href="/funds/commodity">صندوق‌های طلا و کالایی</a></li>
          <li><a href="/gold-fund-bubble/">جدول حباب صندوق‌های طلا امروز</a></li>
          <li><a href="/risk-assessment">آزمون ریسک پذیری و تست ریسک سنجی رصد</a></li>
          <li><a href="/about">درباره سایت رصد</a></li>
        </ul>
      </section>
      <section>
        <h2>داده‌های رصد از کجا می‌آیند و رتبه‌بندی چگونه است؟</h2>
        <p>رصد تاریخ منبع هر صندوق را نگه می‌دارد و صندوق‌های هم‌نوع را با معیارهای قابل‌مقایسه کنار هم می‌گذارد؛ بنابراین داده قدیمی یک صندوق به‌جای حذف‌شدن، با تاریخ واقعی خودش نمایش داده می‌شود.</p>
        <h3>منابع رسمی داده</h3>
        <p>اطلاعات صندوق، معاملات و ترکیب دارایی از <a href="https://www.fipiran.com/">فیپیران</a>، <a href="https://www.tsetmc.com/">TSETMC</a>، <a href="https://codal.ir/">کدال</a> و <a href="https://www.ime.co.ir/">بورس کالای ایران</a> دریافت می‌شود.</p>
        <h3>تاریخ واقعی هر صندوق</h3>
        <p>اگر منبع یک صندوق دیرتر به‌روزرسانی شود، نزدیک‌ترین داده معتبر همان صندوق همراه تاریخ واقعی آن نمایش داده می‌شود؛ تعداد صندوق‌ها برای یکدست‌کردن جدول کم نمی‌شود.</p>
        <h3>رتبه‌بندی، نه توصیه خرید</h3>
        <p>بازه زمانی، ریسک، اندازه، نقدشوندگی و نوع صندوق باید کنار بازده خوانده شوند. جایگاه اول یک جدول به‌تنهایی بهترین انتخاب برای همه نیست. <a href="/ranking/">رتبه‌بندی صندوق‌ها</a> و <a href="/about">درباره رصد</a> را ببینید.</p>
      </section>
      <section>
        <h2>پرسش‌های پرتکرار درباره رصد</h2>
        <article><h3>سایت رصد چیست؟</h3><p>رصد یک پلتفرم فارسی برای تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران است.</p></article>
        <article><h3>داده‌های صندوق‌ها از کجا می‌آیند؟</h3><p>اطلاعات صندوق‌ها از منابع رسمی بازار سرمایه مانند فیپیران، TSETMC، کدال و بورس کالا گردآوری می‌شود و تاریخ واقعی هر منبع کنار داده حفظ می‌شود.</p></article>
        <article><h3>آیا رتبه اول رصد پیشنهاد خرید است؟</h3><p>خیر. رتبه‌بندی یک ابزار مقایسه داده است و جای بررسی ریسک، نقدشوندگی، امیدنامه و تناسب محصول با هدف سرمایه‌گذار را نمی‌گیرد.</p></article>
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
      <section id="data-license">
        <h2>شرایط استفاده از داده‌های رصد</h2>
        <p>مشاهده و ارجاع به داده‌های تجمیع‌شده و تحلیل‌های رصد با ذکر نام «رصد» و لینک به صفحه مربوط مجاز است. بازنشر انبوه، ارائه تجاری یا ساخت سرویس داده‌ای بر پایه خروجی‌های رصد نیازمند اجازه کتبی است. حقوق داده‌های خام و منابع اصلی نیز تابع شرایط همان منابع است.</p>
      </section>
    </main>
  `
}

const brandFaq = [
  {
    question: 'سایت رصد چیست؟',
    answer: 'رصد یک پلتفرم فارسی برای تحلیل، رتبه‌بندی و مقایسه صندوق‌های سرمایه‌گذاری ایران است.',
  },
  {
    question: 'داده‌های صندوق‌ها از کجا می‌آیند؟',
    answer: 'اطلاعات صندوق‌ها از منابع رسمی بازار سرمایه مانند فیپیران، TSETMC، کدال و بورس کالا گردآوری می‌شود و تاریخ واقعی هر منبع کنار داده حفظ می‌شود.',
  },
  {
    question: 'آیا رتبه اول رصد پیشنهاد خرید است؟',
    answer: 'خیر. رتبه‌بندی یک ابزار مقایسه داده است و جای بررسی ریسک، نقدشوندگی، امیدنامه و تناسب محصول با هدف سرمایه‌گذار را نمی‌گیرد.',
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
          ${section.link ? `<p>${escapeHtml(section.link.before)}<a href="${escapeHtml(section.link.to)}">${escapeHtml(section.link.label)}</a>${escapeHtml(section.link.after)}</p>` : ''}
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

function rankingPercent(value) {
  return Number.isFinite(Number(value)) ? `${Number(value).toLocaleString('fa-IR', { maximumFractionDigits: 2 })}٪` : '—'
}

function rankingBody(snapshot) {
  const tableRows = snapshot.rows.map((fund, index) => {
    const label = fund.symbol || fund.name
    const identity = [fund.symbol ? fund.name : '', fund.regNo ? `شماره ثبت ${fund.regNo}` : ''].filter(Boolean).join(' · ')
    return `<tr><td>${faNumber(index + 1)}</td><th scope="row"><a href="/fund/${encodeURIComponent(fundSlug(fund))}/">${escapeHtml(label)}</a>${identity ? `<small>${escapeHtml(identity)}</small>` : ''}</th><td>${escapeHtml(fundTypeLabel(fund.type))}</td><td>${rankingPercent(fund.annualEfficiency)}</td><td>${rankingPercent(fund.sixMonthEfficiency)}</td><td>${rankingPercent(fund.monthlyEfficiency)}</td><td>${escapeHtml(fund.dataDate || '—')}</td></tr>`
  }).join('')
  return `
    <main dir="rtl">
      <nav aria-label="breadcrumb"><a href="/">رصد</a> / <span>رتبه‌بندی صندوق‌ها بر اساس بازدهی</span></nav>
      <h1>رتبه‌بندی صندوق‌ها بر اساس بازدهی</h1>
      <p>در صفحه رتبه‌بندی صندوق‌ها بر اساس بازدهی رصد می‌توانید رتبه و بازدهی صندوق‌های سرمایه‌گذاری ایران را در بازه زمانی انتخابی ببینید. ابتدا صندوق‌های هم‌گروه را انتخاب کنید و سپس بازدهی آن‌ها را در یک بازه یکسان مقایسه کنید. این رتبه‌بندی برای غربال‌گری اولیه است و به‌تنهایی توصیه خرید یا فروش محسوب نمی‌شود.</p>
      <section id="fund-return-ranking-table">
        <h2>جدول رتبه‌بندی بازدهی صندوق‌ها</h2>
        <p>این جدول شامل هر ${faNumber(snapshot.rows.length)} صندوق دریافت‌شده از داده رصد است و هیچ صندوقی به‌دلیل نبود بازدهی حذف نشده است. ردیف‌های دارای بازدهی سالانه از بیشترین به کمترین مرتب شده‌اند و تاریخ واقعی داده هر صندوق جداگانه نمایش داده می‌شود.</p>
        <div style="overflow-x:auto"><table><caption>رتبه‌بندی صندوق‌ها بر اساس بازدهی سالانه؛ تاریخ درخواست ${escapeHtml(snapshot.requestedDate)}</caption><thead><tr><th>رتبه</th><th>صندوق</th><th>نوع صندوق</th><th>بازدهی یک‌ساله</th><th>بازدهی شش‌ماهه</th><th>بازدهی یک‌ماهه</th><th>تاریخ واقعی داده</th></tr></thead><tbody>${tableRows}</tbody></table></div>
      </section>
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

const staticSeoPages = [
  {
    route: '/aggregate',
    title: 'اطلاعات تجمیعی صندوق‌های سرمایه‌گذاری | رصد',
    description: 'نمای کلی دارایی، بازدهی، تعداد صندوق‌ها و جریان پول انواع صندوق‌های سرمایه‌گذاری ایران در رصد.',
    h1: 'اطلاعات تجمیعی صندوق‌های سرمایه‌گذاری',
    intro: 'در این صفحه نمای بازار صندوق‌های سرمایه‌گذاری ایران را به‌صورت تجمیعی می‌بینید؛ از تعداد صندوق‌ها و دارایی تحت مدیریت تا بازدهی و جریان پول هر گروه.',
    keywords: ['اطلاعات تجمیعی صندوق‌ها', 'بازار صندوق های سرمایه گذاری', 'دارایی صندوق ها', 'جریان پول صندوق ها'],
    links: [
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌ها' },
      { to: '/managers', label: 'مدیران صندوق‌ها' },
      { to: '/marketing', label: 'مارکتینگ صندوق‌ها' },
    ],
  },
  {
    route: '/aggregate/correlations',
    title: 'همبستگی جریان پول صندوق‌ها | رصد',
    description: 'تحلیل همبستگی ورود و خروج پول میان انواع صندوق‌های سرمایه‌گذاری و بررسی حرکت هم‌زمان جریان نقدی دسته‌ها.',
    h1: 'همبستگی جریان پول صندوق‌ها',
    intro: 'در این صفحه ارتباط آماری جریان روزانه پول میان دسته‌های صندوق‌ها و مقصدهای ورود هم‌زمان در روزهای خروج هر دسته بررسی می‌شود.',
    keywords: ['همبستگی جریان پول صندوق‌ها', 'ورود و خروج پول صندوق‌ها', 'چرخش پول بین صندوق‌ها'],
    links: [
      { to: '/aggregate', label: 'اطلاعات تجمیعی صندوق‌ها' },
      { to: '/live-flow', label: 'جریان پول زنده' },
    ],
  },
  {
    route: '/benchmark',
    title: 'مقایسه رشد AUM صندوق‌ها | BenchMark رصد',
    description: 'نمودار مقایسه شیب رشد دارایی تحت مدیریت ۱۰ صندوق در بازه زمانی دلخواه.',
    h1: 'مقایسه رشد AUM صندوق‌ها',
    intro: 'شیب رشد AUM صندوق‌های رشد، فردا، ثبات، آکورد، آفاق، کاج، نشان، دامون، ثمر و داریک در یک نمودار قابل مقایسه است.',
    keywords: ['نمودار AUM صندوق', 'رشد دارایی تحت مدیریت', 'مقایسه صندوق درآمد ثابت'],
    links: [
      { to: '/funds/fixed-income', label: 'صندوق‌های درآمد ثابت' },
      { to: '/compare', label: 'مقایسه صندوق‌ها' },
    ],
  },
  {
    route: '/funds/fixed-income',
    title: 'صندوق‌های درآمد ثابت؛ مقایسه نرخ و بازدهی | رصد',
    description: 'مقایسه صندوق‌های درآمد ثابت بر اساس بازدهی، دارایی تحت مدیریت، نرخ اعلامی، نقدشوندگی و شاخص رصد.',
    h1: 'صندوق‌های درآمد ثابت',
    intro: 'فهرست صندوق‌های درآمد ثابت برای مقایسه بازدهی، اندازه صندوق، وضعیت NAV و داده‌های نقدشوندگی در رصد.',
    keywords: ['صندوق درآمد ثابت', 'بهترین صندوق درآمد ثابت', 'مقایسه صندوق درآمد ثابت'],
    links: [
      { to: '/investment-fund-profit-calculator/', label: 'محاسبه آنلاین سود صندوق سرمایه گذاری' },
      { to: '/highest-bank-investment-fund-return/', label: 'بالاترین سود صندوق سرمایه گذاری بانکها' },
      { to: '/best-monthly-dividend-fixed-income-funds/', label: 'بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه' },
      { to: '/blog/highest-fixed-income-fund-return/', label: 'بالاترین سود صندوق درآمد ثابت' },
      { to: '/blog/what-is-fixed-income-fund/', label: 'صندوق ثابت چیست؟' },
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌ها' },
      { to: '/compare', label: 'مقایسه صندوق‌ها' },
      { to: '/risk-assessment', label: 'آزمون ریسک پذیری' },
    ],
  },
  {
    route: '/investment-fund-profit-calculator',
    title: 'محاسبه آنلاین سود صندوق سرمایه گذاری | رصد',
    description: 'ماشین حساب آنلاین سود صندوق سرمایه گذاری بر اساس بازده واقعی صندوق انتخاب‌شده؛ محاسبه سود برای مدت دلخواه به روش مرکب یا بانکی.',
    h1: 'محاسبه آنلاین سود صندوق سرمایه گذاری',
    schemaType: 'WebApplication',
    intro: 'مبلغ و مدت را وارد کنید، روش مرکب یا بانکی را انتخاب کنید و صندوق را جست‌وجو کنید؛ محاسبه بر اساس بازده یک‌ساله ثبت‌شده همان صندوق انجام می‌شود.',
    keywords: ['محاسبه آنلاین سود صندوق سرمایه گذاری', 'ماشین حساب سود صندوق', 'محاسبه سود مرکب صندوق', 'محاسبه سود بانکی صندوق', 'محاسبه بازده صندوق'],
    seoHtml: '<section><h2>چهار ورودی ماشین حساب سود صندوق</h2><p>برای محاسبه فقط مبلغ سرمایه‌گذاری، مدت سرمایه‌گذاری، روش سود مرکب یا بانکی و صندوق موردنظر لازم است. بازده یک‌ساله ثبت‌شده صندوق انتخابی به‌صورت خودکار مبنای محاسبه قرار می‌گیرد.</p></section><section><h2>محاسبه سود مرکب صندوق</h2><p>در روش مرکب فرض می‌شود سود دوباره سرمایه‌گذاری می‌شود. مبلغ نهایی از ضرب سرمایه اولیه در یک به‌علاوه بازده سالانه، به توان مدت سرمایه‌گذاری برحسب سال به دست می‌آید.</p></section><section><h2>محاسبه سود بانکی صندوق</h2><p>در روش بانکی، بازده یک‌ساله صندوق متناسب با تعداد ماه‌ها و بدون سود روی سود محاسبه می‌شود. بازده گذشته صندوق تضمینی برای تکرار آن در آینده نیست.</p></section>',
    links: [
      { to: '/funds/fixed-income', label: 'مقایسه صندوق‌های درآمد ثابت' },
      { to: '/best-monthly-dividend-fixed-income-funds/', label: 'صندوق‌های دارای سود ماهانه' },
      { to: '/blog/highest-fixed-income-fund-return/', label: 'بالاترین سود صندوق درآمد ثابت' },
      { to: '/compare', label: 'مقایسه مستقیم صندوق‌ها' },
    ],
  },
  {
    route: '/best-monthly-dividend-fixed-income-funds',
    title: 'بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه',
    description: 'جدول زنده بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه؛ مرتب‌شده بر اساس بازده سالانه همراه زمان پرداخت و روش خرید از کارگزاری یا سایت صندوق.',
    h1: 'بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه',
    intro: 'این صفحه صندوق‌های درآمد ثابت دارای پرداخت سود ماهانه را با داده قابل به‌روزرسانی نمایش می‌دهد و به‌صورت پیش‌فرض از بیشترین بازده سالانه مرتب می‌کند.',
    keywords: ['بهترین صندوق های درآمد ثابت با پرداخت سود ماهیانه', 'صندوق درآمد ثابت ماهانه', 'صندوق با سود ماهیانه', 'سود ماهانه صندوق درآمد ثابت'],
    links: [
      { to: '/blog/highest-fixed-income-fund-return/', label: 'راهنمای بالاترین سود صندوق درآمد ثابت' },
      { to: '/funds/fixed-income', label: 'مقایسه کامل صندوق‌های درآمد ثابت' },
      { to: '/blog/what-is-fixed-income-fund/', label: 'صندوق ثابت چیست؟' },
      { to: '/compare', label: 'مقایسه مستقیم صندوق‌ها' },
    ],
  },
  {
    route: '/highest-bank-investment-fund-return/',
    title: 'بالاترین سود صندوق سرمایه گذاری بانکها',
    description: 'جدول به‌روز صندوق‌های درآمد ثابت بانکی؛ بازده ساده و مرکب سالانه، نرخ اعلامی منبع‌دار، بانک مرتبط، مدیر، AUM و روش خرید.',
    h1: 'بالاترین سود صندوق سرمایه گذاری بانکها',
    intro: 'مقایسه زنده صندوق‌های درآمد ثابت مرتبط با بانک‌ها؛ مرتب‌سازی پیش‌فرض بر اساس بازده مرکب سالانه‌شده از عملکرد ماه اخیر. داده‌های عملکرد و دارایی از سرویس به‌روز صندوق‌های رصد دریافت می‌شوند.',
    keywords: ['بالاترین سود صندوق سرمایه گذاری بانکها', 'صندوق درآمد ثابت بانکی', 'بازده ساده و مرکب صندوق'],
    seoHtml: '<section><h2>جدول زنده صندوق‌های بانکی</h2><p>در جدول تعاملی، نام صندوق، بانک مرتبط، مدیر، سود ساده و مرکب سالانه‌شده از ماه اخیر، نرخ اعلامی دارای منبع، بازده واقعی یک‌ساله، AUM و روش خرید را مقایسه کنید. اطلاعات به‌صورت خودکار از سرویس صندوق‌ها به‌روزرسانی می‌شود.</p></section><section><h2>مبنای محاسبه سود ساده و مرکب</h2><p>ساده سالانه برابر بازده ماهانه ضرب در ۱۲، فقط برای صندوق‌های دارای پرداخت ماهانه است. مرکب سالانه با فرض تکرار بازده ماه اخیر و سرمایه‌گذاری مجدد محاسبه می‌شود؛ این نرخ تضمین آینده نیست. صندوق‌های بدون تقسیم سود، پرداخت ماهانه ندارند. نرخ اعلامی و پیش‌بینی مدیر مستقل از بازده واقعی گذشته نمایش داده می‌شوند.</p></section><section><h2>معیار صندوق بانکی</h2><p>صندوق‌های درآمد ثابت با ارتباط مستند با بانک، گروه بانکی یا شبکه عرضه بانکی در این صفحه قرار می‌گیرند؛ این ارتباط به معنی تضمین اصل سرمایه یا سود توسط بانک نیست. صندوق‌های سهامی، کالایی، ارزی و نیکوکاری حذف شده‌اند.</p></section>',
    links: [
      { to: '/funds/fixed-income/', label: 'مقایسه همه صندوق‌های درآمد ثابت' },
      { to: '/investment-fund-profit-calculator/', label: 'محاسبه آنلاین سود صندوق' },
      { to: '/best-monthly-dividend-fixed-income-funds/', label: 'صندوق‌های دارای پرداخت ماهانه' },
    ],
  },
  {
    route: '/funds/equity',
    title: 'مقایسه صندوق‌های سهامی ایران | رصد',
    description: 'رتبه‌بندی و مقایسه صندوق‌های سهامی بر اساس بازدهی، ریسک، حباب NAV، جریان پول و دارایی.',
    h1: 'صندوق‌های سهامی',
    intro: 'در این صفحه صندوق‌های سهامی ایران را کنار هم می‌بینید تا بازدهی، دارایی و شاخص‌های مقایسه‌ای آن‌ها ساده‌تر بررسی شود.',
    keywords: ['صندوق سهامی', 'مقایسه صندوق سهامی', 'بهترین صندوق سهامی'],
    links: [
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌های سهامی' },
      { to: '/compare', label: 'مقایسه چند صندوق' },
      { to: '/live-flow', label: 'جریان زنده پول' },
    ],
  },
  {
    route: '/funds/mixed',
    title: 'مقایسه صندوق‌های مختلط | رصد',
    description: 'اطلاعات و رتبه‌بندی صندوق‌های سرمایه‌گذاری مختلط ایران بر اساس بازدهی، دارایی و شاخص‌های رصد.',
    h1: 'صندوق‌های مختلط',
    intro: 'صندوق‌های مختلط ترکیبی از دارایی‌های کم‌ریسک‌تر و سهامی دارند. در رصد می‌توانید عملکرد آن‌ها را با صندوق‌های هم‌گروه مقایسه کنید.',
    keywords: ['صندوق مختلط', 'مقایسه صندوق مختلط', 'بازدهی صندوق مختلط'],
    links: [
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌ها' },
      { to: '/compare', label: 'مقایسه صندوق‌ها' },
    ],
  },
  {
    route: '/funds/commodity',
    title: 'صندوق‌های کالایی و طلا | رصد',
    description: 'مقایسه صندوق‌های کالایی و طلا بر اساس بازدهی، حباب NAV، ریسک، دارایی و شاخص رصد.',
    h1: 'صندوق‌های کالایی و طلا',
    intro: 'در این بخش صندوق‌های طلا و کالایی را از نظر بازدهی، دارایی تحت مدیریت، حباب NAV و داده‌های معاملاتی بررسی کنید.',
    keywords: ['صندوق طلا', 'صندوق کالایی', 'مقایسه صندوق طلا', 'حباب صندوق طلا'],
    links: [
      { to: '/blog/best-gold-funds-in-stock-market/', label: 'بهترین صندوق های طلا در بورس' },
      { to: '/blog/copper-fund-iran/', label: 'صندوق مس چیست؟ راهنمای صندوق مبتنی بر مس' },
      { to: '/blog/global-copper-funds-etfs/', label: 'صندوق‌های مس جهان و ETFهای مس' },
      { to: '/gold-fund-bubble/', label: 'حباب صندوق طلا امروز' },
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌های طلا' },
      { to: '/compare', label: 'مقایسه صندوق‌های کالایی' },
      { to: '/live-flow', label: 'جریان پول صندوق‌ها' },
    ],
  },
  {
    route: '/funds/leveraged',
    title: 'صندوق‌های اهرمی؛ بازدهی و حباب NAV | رصد',
    description: 'رتبه‌بندی صندوق‌های اهرمی ایران و مقایسه بازدهی، حباب NAV، دارایی و ریسک در رصد.',
    h1: 'صندوق‌های اهرمی',
    intro: 'صندوق‌های اهرمی نوسان بیشتری دارند و بهتر است با دقت بیشتری از نظر بازدهی، حباب NAV و ریسک بررسی شوند.',
    keywords: ['صندوق اهرمی', 'مقایسه صندوق اهرمی', 'حباب صندوق اهرمی'],
    links: [
      { to: '/leveraged-fund-portfolio/', label: 'پورتفوی صندوق‌های اهرمی' },
      { to: '/blog/how-to-analyze-leveraged-fund-portfolio/', label: 'راهنمای بررسی پرتفوی صندوق اهرمی' },
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌های اهرمی' },
      { to: '/compare', label: 'مقایسه صندوق‌ها' },
    ],
  },
  {
    route: '/leveraged-fund-portfolio',
    title: 'پورتفوی صندوق‌های اهرمی | سهم‌های مشترک | رصد',
    description: 'بررسی پورتفوی تجمیعی صندوق‌های اهرمی، سهم‌های مشترک، تعداد صندوق‌های دارنده و وزن هر سهم.',
    h1: 'پورتفوی صندوق‌های اهرمی',
    intro: 'پورتفوی ۹ صندوق اهرمی را تجمیع کنید، سهم‌های مشترک را ببینید و وزن هر سهم را در سبد برابروزن همه صندوق‌ها مقایسه کنید.',
    keywords: ['پورتفوی صندوق اهرمی', 'سهام مشترک صندوق اهرمی', 'ترکیب دارایی صندوق اهرمی'],
    links: [
      { to: twoXPortfolioPage.path, label: twoXPortfolioPage.title },
      { to: '/funds/leveraged', label: 'مقایسه صندوق‌های اهرمی' },
      { to: '/compare', label: 'مقایسه مستقیم صندوق‌ها' },
    ],
  },
  {
    route: twoXPortfolioPage.path,
    title: twoXPortfolioPage.title,
    description: twoXPortfolioPage.description,
    h1: twoXPortfolioPage.title,
    intro: 'ترکیب دارایی و ریز سهام صندوق سهامی اهرمی شاخصی کیان (دوایکس)، همراه با نمودار وزن سهام و تغییرات نسبت به صورت‌وضعیت قبلی کدال.',
    links: [{ to: '/leveraged-fund-portfolio/', label: 'پورتفوی صندوق‌های اهرمی' }],
  },
  {
    route: '/funds/index-fund',
    title: 'صندوق‌های شاخصی ایران | رصد',
    description: 'مقایسه عملکرد، دارایی و بازدهی صندوق‌های سرمایه‌گذاری شاخصی ایران در رصد.',
    h1: 'صندوق‌های شاخصی',
    intro: 'صندوق‌های شاخصی برای دنبال‌کردن شاخص مرجع طراحی شده‌اند. در رصد می‌توانید عملکرد آن‌ها را با هم‌گروه‌ها و شاخص مقایسه کنید.',
    keywords: ['صندوق شاخصی', 'مقایسه صندوق شاخصی', 'بازدهی صندوق شاخصی'],
    links: [
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌های شاخصی' },
      { to: '/compare', label: 'مقایسه صندوق‌ها' },
    ],
  },
  {
    route: '/funds/sector',
    title: 'صندوق‌های بخشی ایران | رصد',
    description: 'رتبه‌بندی صندوق‌های بخشی بازار سرمایه ایران بر اساس بازدهی، دارایی و شاخص رصد.',
    h1: 'صندوق‌های بخشی',
    intro: 'صندوق‌های بخشی روی یک صنعت یا بخش مشخص تمرکز دارند. در این صفحه عملکرد آن‌ها را با صندوق‌های هم‌گروه بررسی کنید.',
    keywords: ['صندوق بخشی', 'مقایسه صندوق بخشی', 'بازدهی صندوق بخشی'],
    links: [
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌های بخشی' },
      { to: '/compare', label: 'مقایسه صندوق‌ها' },
    ],
  },
  {
    route: '/funds/market-maker',
    title: 'صندوق‌های بازارگردانی | رصد',
    description: 'اطلاعات دارایی و عملکرد صندوق‌های اختصاصی بازارگردانی ایران در رصد.',
    h1: 'صندوق‌های بازارگردانی',
    intro: 'در این صفحه صندوق‌های اختصاصی بازارگردانی از نظر دارایی، مدیر و داده‌های عملکردی قابل بررسی هستند.',
    keywords: ['صندوق بازارگردانی', 'صندوق اختصاصی بازارگردانی', 'دارایی صندوق بازارگردانی'],
    links: [
      { to: '/aggregate', label: 'اطلاعات تجمیعی صندوق‌ها' },
      { to: '/managers', label: 'مدیران صندوق‌ها' },
    ],
  },
  {
    route: '/funds/venture',
    title: 'صندوق‌های جسورانه ایران | رصد',
    description: 'فهرست و مقایسه صندوق‌های سرمایه‌گذاری جسورانه و خطرپذیر ایران در رصد.',
    h1: 'صندوق‌های جسورانه',
    intro: 'صندوق‌های جسورانه یا خطرپذیر ماهیت متفاوتی نسبت به صندوق‌های قابل معامله روزانه دارند و در رصد به‌صورت جداگانه بررسی می‌شوند.',
    keywords: ['صندوق جسورانه', 'صندوق خطرپذیر', 'سرمایه گذاری جسورانه'],
    links: [
      { to: '/aggregate', label: 'اطلاعات تجمیعی صندوق‌ها' },
      { to: '/managers', label: 'مدیران صندوق‌ها' },
    ],
  },
  {
    route: '/funds/other',
    title: 'سایر صندوق‌های سرمایه‌گذاری | رصد',
    description: 'اطلاعات صندوق‌های نیکوکاری، املاک، پروژه و دیگر انواع صندوق‌های سرمایه‌گذاری در رصد.',
    h1: 'سایر صندوق‌های سرمایه‌گذاری',
    intro: 'این صفحه برای گروه‌هایی از صندوق‌هاست که در دسته‌های اصلی مثل درآمد ثابت، سهامی، طلا یا اهرمی قرار نمی‌گیرند.',
    keywords: ['سایر صندوق ها', 'صندوق نیکوکاری', 'صندوق املاک', 'صندوق پروژه'],
    links: [
      { to: '/aggregate', label: 'اطلاعات تجمیعی صندوق‌ها' },
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌ها' },
    ],
  },
  {
    route: '/managers',
    title: 'رتبه‌بندی مدیران صندوق‌های سرمایه‌گذاری | رصد',
    description: 'مقایسه شرکت‌های مدیریت دارایی بر اساس مجموع دارایی، تعداد صندوق، جذب سرمایه و تغییر رتبه در رصد.',
    h1: 'مدیران صندوق‌ها',
    intro: 'در صفحه مدیران صندوق‌ها، شرکت‌های مدیریت دارایی را بر اساس دارایی تحت مدیریت، تعداد صندوق و تغییرات رتبه بررسی کنید.',
    keywords: ['مدیران صندوق ها', 'شرکت مدیریت دارایی', 'رتبه بندی مدیر صندوق'],
    links: [
      { to: '/aggregate', label: 'اطلاعات تجمیعی صندوق‌ها' },
      { to: '/marketing', label: 'تحلیل بازاریابی صندوق‌ها' },
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌ها' },
    ],
  },
  {
    route: '/managers/rank-history',
    title: 'نمودار تغییر رتبه مدیران صندوق‌ها | رصد',
    description: 'روند تاریخی رتبه شرکت‌های مدیریت دارایی بر اساس مجموع دارایی تحت مدیریت در رصد.',
    h1: 'روند رتبه مدیران صندوق‌ها',
    intro: 'در این صفحه تغییر جایگاه مدیران صندوق‌ها بر اساس دارایی تحت مدیریت در بازه‌های زمانی مختلف نمایش داده می‌شود.',
    keywords: ['تاریخچه رتبه مدیران صندوق', 'رتبه مدیر صندوق', 'دارایی تحت مدیریت'],
    links: [
      { to: '/managers', label: 'رتبه‌بندی فعلی مدیران' },
      { to: '/aggregate', label: 'اطلاعات تجمیعی صندوق‌ها' },
    ],
  },
  {
    route: '/compare',
    title: 'مقایسه صندوق‌های سرمایه‌گذاری | رصد',
    description: 'مقایسه مستقیم عملکرد، ریسک، دارایی، جریان پول و شاخص رصد صندوق‌های سرمایه‌گذاری.',
    h1: 'مقایسه صندوق‌های سرمایه‌گذاری',
    intro: 'در ابزار مقایسه رصد می‌توانید چند صندوق را کنار هم بگذارید و بازدهی، دارایی، ریسک و داده‌های کلیدی آن‌ها را هم‌زمان ببینید.',
    keywords: ['مقایسه صندوق سرمایه گذاری', 'مقایسه صندوق ها', 'انتخاب صندوق سرمایه گذاری'],
    links: [
      { to: '/ranking/', label: 'رتبه‌بندی صندوق‌ها' },
      { to: '/funds/fixed-income', label: 'صندوق‌های درآمد ثابت' },
      { to: '/risk-assessment', label: 'آزمون ریسک پذیری' },
    ],
  },
  {
    route: '/marketing',
    title: 'تحلیل بازاریابی صندوق‌های سرمایه‌گذاری | رصد',
    description: 'تحلیل جریان پول، جذب سرمایه، بازارگردانی و عملکرد بازاریابی صندوق‌های سرمایه‌گذاری در رصد.',
    h1: 'تحلیل بازاریابی صندوق‌های سرمایه‌گذاری',
    intro: 'این صفحه برای بررسی جذب پول، خروج پول، تغییرات دارایی و عملکرد بازاریابی صندوق‌ها در گروه‌های مختلف ساخته شده است.',
    keywords: ['جذب پول صندوق ها', 'بازاریابی صندوق سرمایه گذاری', 'جریان پول صندوق ها'],
    links: [
      { to: '/aggregate', label: 'اطلاعات تجمیعی صندوق‌ها' },
      { to: '/managers', label: 'مدیران صندوق‌ها' },
      { to: '/marketing/holders/', label: 'دارندگان عمده و تغییرات مالکیت صندوق‌ها' },
      { to: '/live-flow', label: 'جریان زنده پول' },
    ],
  },
  {
    route: '/marketing/holders',
    title: 'دارندگان عمده و تغییرات مالکیت صندوق‌ها | رصد',
    description: 'تاریخچه تغییر تعداد واحد و درصد مالکیت دارندگان عمده صندوق‌های قابل معامله با داده TSETMC.',
    h1: 'دارندگان عمده صندوق‌ها',
    intro: 'گزارش‌های تاریخ‌دار دارندگان عمده TSETMC را به تفکیک صندوق، نام دارنده و نوع تغییر بررسی کنید.',
    keywords: ['دارندگان عمده صندوق‌ها', 'درصدی‌های صندوق', 'تاریخچه مالکیت صندوق'],
    links: [{ to: '/marketing/', label: 'مارکتینگ صندوق‌ها' }],
  },
  {
    route: '/live-flow',
    title: 'جریان زنده پول صندوق‌ها | رصد',
    description: 'رصد جریان ورود و خروج پول، ارزش معاملات و تغییرات لحظه‌ای صندوق‌های قابل معامله در رصد.',
    h1: 'جریان زنده پول صندوق‌ها',
    intro: 'در جریان پول زنده، داده‌های معاملاتی صندوق‌های قابل معامله برای بررسی ورود و خروج پول و ارزش معاملات نمایش داده می‌شود.',
    keywords: ['جریان زنده پول', 'ورود پول صندوق', 'خروج پول صندوق', 'ارزش معاملات صندوق'],
    links: [
      { to: '/marketing', label: 'تحلیل بازاریابی صندوق‌ها' },
      { to: '/aggregate', label: 'اطلاعات تجمیعی صندوق‌ها' },
      { to: '/funds/commodity', label: 'صندوق‌های طلا و کالایی' },
    ],
  },
  {
    route: '/options',
    title: 'محاسبه سود و زیان آپشن بورس؛ رایگان | رصد',
    description: 'قراردادهای اختیار معامله ایران را برای سناریوی صعود، ریزش و کاورد کال با هزینه واقعی، نقطه سربه‌سر و سود و زیان مقایسه کنید.',
    h1: 'محاسبه رایگان سود و زیان آپشن بورس',
    intro: 'جهت بازار را انتخاب کنید و قراردادهای اختیار معامله را با قیمت قابل معامله، هزینه ورود، نقطه سربه‌سر، حداکثر زیان و نتیجه سناریوی خود ببینید.',
    keywords: ['محاسبه سود آپشن', 'اختیار معامله', 'کاورد کال', 'اختیار خرید', 'اختیار فروش'],
    links: [
      { to: '/funds/leveraged', label: 'صندوق‌های اهرمی' },
      { to: '/live-flow', label: 'جریان زنده پول' },
      { to: '/risk-assessment', label: 'آزمون ریسک پذیری' },
    ],
  },
]

function staticPageBody(page) {
  return `
    <main dir="rtl">
      <nav aria-label="breadcrumb"><a href="/">رصد</a> / <span>${escapeHtml(page.h1)}</span></nav>
      <h1>${escapeHtml(page.h1)}</h1>
      <p>${escapeHtml(page.intro)}</p>
      ${page.seoHtml || ''}
      <section>
        <h2>این صفحه چه چیزی نشان می‌دهد؟</h2>
        <p>${escapeHtml(page.description)} داده‌ها برای مقایسه و غربال‌گری اولیه کاربرد دارند و توصیه خرید یا فروش محسوب نمی‌شوند.</p>
      </section>
      <section>
        <h2>مسیرهای مرتبط در رصد</h2>
        <ul>
          ${page.links.map((link) => `<li><a href="${escapeHtml(link.to)}">${escapeHtml(link.label)}</a></li>`).join('\n          ')}
        </ul>
      </section>
    </main>
  `
}

function staticPageJsonLd(page) {
  return {
    '@context': 'https://schema.org',
    '@type': page.schemaType || 'WebPage',
    name: page.h1,
    headline: page.title,
    description: page.description,
    url: `${siteUrl}${page.route}`,
    inLanguage: 'fa-IR',
    publisher: { '@id': `${siteUrl}/#organization` },
    ...(page.schemaType === 'WebApplication' ? {
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'IRR' },
    } : {}),
  }
}

function riskBody() {
  return `
    <main dir="rtl">
      <nav aria-label="breadcrumb">
        <a href="/">سایت رصد</a> / <span>آزمون ریسک پذیری</span>
      </nav>
      <h1>تست ریسک پذیری و آزمون ریسک سنجی سرمایه‌گذاری</h1>
      <p>تست و آزمون ریسک پذیری رایگان رصد یک ریسک سنجی سرمایه گذاری ۱۶ سؤالی است که بدون ثبت‌نام شروع می‌شود و دو موضوع متفاوت را بررسی می‌کند: تمایل رفتاری شما در برابر نوسان و ظرفیت مالی واقعی شما برای پذیرش زیان.</p>
      <p>افق زمانی، نیاز به نقدشوندگی، منبع پول و اتکای شما به سرمایه می‌توانند حتی برای یک فرد جسور، سقف ریسک پایین‌تری بسازند. به همین دلیل نتیجه رفتاری و ظرفیت مالی در رصد جدا نمایش داده می‌شوند.</p>
      <section>
        <h2>آزمون ریسک پذیری چیست؟</h2>
        <p>آزمون ریسک پذیری یا تست ریسک سنجی مجموعه‌ای از پرسش‌های رفتاری است که نشان می‌دهد فرد در برابر افت بازار، ضرر کوتاه‌مدت، سود ناگهانی، توصیه اطرافیان و تصمیم‌گیری در شرایط نامطمئن چه واکنشی دارد. شناخت این رفتارها برای انتخاب صندوق سرمایه‌گذاری اهمیت زیادی دارد.</p>
      </section>
      <section>
        <h2>تست ریسک سنجی سرمایه گذاری چه کاربردی دارد؟</h2>
        <p>نتیجه تست ریسک سنجی به شما نمی‌گوید دقیقاً چه چیزی بخرید، اما کمک می‌کند بدانید صندوق درآمد ثابت، صندوق طلا، صندوق سهامی یا صندوق اهرمی با روحیه و افق زمانی شما سازگارتر است یا نه. بعد از آزمون می‌توانید داده صندوق‌ها را در رصد دقیق‌تر مقایسه کنید.</p>
      </section>
      <section>
        <h2>چه عواملی در نتیجه تست ریسک پذیری اثر دارند؟</h2>
        <table>
          <thead><tr><th>عامل</th><th>پرسش تصمیم‌ساز</th><th>کاربرد</th></tr></thead>
          <tbody>
            <tr><td>تمایل رفتاری</td><td>در افت بازار چه واکنشی دارید؟</td><td>سنجش آرامش در برابر نوسان</td></tr>
            <tr><td>توان مالی</td><td>زیان چه اثری بر مخارج شما دارد؟</td><td>تعیین سقف واقعی ریسک</td></tr>
            <tr><td>افق زمانی</td><td>چه زمانی به پول نیاز دارید؟</td><td>زمان در دسترس برای جبران نوسان</td></tr>
            <tr><td>نقدشوندگی</td><td>ذخیره اضطراری جدا دارید؟</td><td>نیاز به دسترسی سریع به سرمایه</td></tr>
          </tbody>
        </table>
        <p>این عوامل با راهنماهای آموزشی <a href="https://www.finra.org/investors/insights/know-your-risk-tolerance">FINRA درباره تحمل ریسک</a> و <a href="https://www.investor.gov/introduction-investing/getting-started/asset-allocation">Investor.gov درباره تخصیص دارایی</a> هم‌راستا هستند.</p>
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
        <p>بعد از انجام آزمون ریسک پذیری، بهتر است صندوق‌ها را فقط بر اساس بازدهی کوتاه‌مدت انتخاب نکنید. در رصد می‌توانید وارد صفحه <a href="/compare">مقایسه صندوق‌ها</a> یا <a href="/ranking/">رتبه‌بندی صندوق‌ها</a> شوید و داده‌ها را کنار نتیجه تست ریسک سنجی ببینید.</p>
      </section>
      <section>
        <h2>روش و اعتبار آزمون ریسک سنجی</h2>
        <p>این ابزار ۱۶ پرسش را در دو محور تمایل رفتاری و ظرفیت مالی بررسی می‌کند. نتیجه آموزشی است، تضمین بازده یا توصیه قطعی خرید و فروش نیست.</p>
        <p><a href="/risk-assessment/methodology/">روش طراحی، امتیازدهی، منابع و محدودیت‌های آزمون رصد</a></p>
        <p>آخرین به‌روزرسانی: ۶ شهریور ۱۴۰۵</p>
        <p><a href="/blog/investor-risk-profile/">راهنمای پروفایل ریسک سرمایه‌گذار</a> · <a href="/blog/investment-fund-risk/">ریسک صندوق‌های سرمایه‌گذاری</a></p>
      </section>
      <p><a href="/risk-assessment/">شروع تست ریسک پذیری رایگان</a></p>
    </main>
  `
}

function riskMethodologyBody() {
  return `
    <main dir="rtl">
      <nav aria-label="breadcrumb"><a href="/">رصد</a> / <a href="/risk-assessment/">آزمون ریسک‌پذیری</a> / <span>روش‌شناسی</span></nav>
      <h1>روش‌شناسی آزمون ریسک‌پذیری رصد</h1>
      <p>این صفحه توضیح می‌دهد آزمون ۱۶ سؤالی رصد چه چیزی را می‌سنجد، نتیجه چگونه ساخته می‌شود و چه محدودیت‌هایی دارد.</p>
      <section><h2>آزمون چه چیزی را می‌سنجد؟</h2><p>۱۲ سؤال، واکنش رفتاری به زیان و نوسان، استقلال در تصمیم‌گیری و خطاهای رفتاری را بررسی می‌کنند. ۴ سؤال دیگر افق زمانی، نیاز به نقدشوندگی، منبع پول و اثر زیان بر مخارج ضروری را می‌سنجند.</p></section>
      <section><h2>امتیاز چگونه محاسبه می‌شود؟</h2><p>پاسخ هر سؤال امتیازی از ۱ تا ۴ دارد. گزینه‌ها برای هر کاربر جابه‌جا می‌شوند، اما امتیاز اصلی پاسخ ثابت است. امتیاز رفتاری به یکی از ۱۰ الگو و امتیاز ظرفیت مالی به یکی از سه سطح محدود، متوسط یا بالا تبدیل می‌شود.</p><p>تمایل رفتاری و ظرفیت مالی جدا گزارش می‌شوند؛ زیرا علاقه به ریسک لزوماً به معنای توان مالی تحمل زیان نیست.</p></section>
      <section><h2>اعتبار و محدودیت آزمون</h2><p>پرسش‌های رصد با استفاده از مفاهیم مالی رفتاری و راهنماهای عمومی سنجش تحمل ریسک طراحی شده‌اند. این پرسشنامه ابزار رسمی یا مورد تأیید CFA Institute، FINRA یا Investor.gov نیست.</p><p>نتیجه آموزشی و خودارزیابی است و تشخیص روان‌شناختی، ارزیابی کامل وضعیت مالی یا توصیه شخصی خرید و فروش محسوب نمی‌شود.</p></section>
      <section><h2>اطلاعات کاربر</h2><p>برای ساخت و ذخیره گزارش اختصاصی، نام، شماره موبایل، سن، جنسیت، رضایت کاربر، پاسخ‌ها و نتیجه آزمون ثبت می‌شود و برای تهیه گزارش و بهبود خدمات رصد استفاده می‌شود.</p></section>
      <section><h2>منابع مبنایی</h2><ul><li><a href="https://rpc.cfainstitute.org/research/foundation/2017/financial-risk-tolerance">CFA Institute Research Foundation — Financial Risk Tolerance</a></li><li><a href="https://www.finra.org/investors/insights/know-your-risk-tolerance">FINRA — Know Your Risk Tolerance</a></li><li><a href="https://www.investor.gov/introduction-investing/investing-basics/save-and-invest/gauge-your-risk-tolerance">Investor.gov — Gauge Your Risk Tolerance</a></li></ul></section>
      <p>نسخه روش‌شناسی: ۱.۰ — آخرین بازبینی: ۲۶ شهریور ۱۴۰۵</p>
      <p><a href="/risk-assessment/">شروع آزمون رایگان رصد</a></p>
    </main>
  `
}

function fundBody(fund) {
  const symbol = normalizeText(fund.symbol || fund.smallSymbolName)
  const category = fundTypeLabel(fund.type)
  const commodityText = normalizeText(`${fund.name || ''} ${symbol}`)
  const isGoldFund = Number(fund.type) === 5
    && !/نقره|سیمین|سیلور|سیگلو|پلاتا|نقراط|نقرابی|نقران|نقرسا|نقرفام|نقرین|زعفران|سحرخیز|نهال|انرژی|نفت|برق|گاز|سینرژی/i.test(commodityText)
  const benchmarkText = [6, 22, 23].includes(Number(fund.type))
    ? '، شاخص کل بورس'
    : Number(fund.type) === 21
      ? '، شاخص صنعت مرتبط'
      : ''
  return `
    <main dir="rtl">
      <nav aria-label="breadcrumb"><a href="/">رصد</a> / <a href="/ranking/">رتبه‌بندی صندوق‌ها</a> / <span>${escapeHtml(symbol || fund.name)}</span></nav>
      <h1>${escapeHtml(fund.name)}</h1>
      <p>${escapeHtml(fund.name)}${symbol ? ` با نماد ${escapeHtml(symbol)}` : ''} یکی از صندوق‌های ${escapeHtml(category)} بازار سرمایه ایران است. در این صفحه می‌توانید بازدهی صندوق را کنار میانگین صندوق‌های هم‌نوع${escapeHtml(benchmarkText)}، دارایی تحت مدیریت، مدیر صندوق، NAV، جریان پول و داده‌های تابلو در رصد ببینید.</p>
      <section>
        <h2>خلاصه اطلاعات صندوق ${escapeHtml(symbol || fund.name)}</h2>
        <ul>
          <li>نام صندوق: ${escapeHtml(fund.name)}</li>
          ${symbol ? `<li>نماد صندوق: ${escapeHtml(symbol)}</li>` : ''}
          <li>نوع صندوق: ${escapeHtml(category)}</li>
          <li>مدیر صندوق: ${escapeHtml(fund.manager || 'نامشخص')}</li>
          <li>دارایی تحت مدیریت: ${billionToman(fund.sizeRial)} میلیارد تومان</li>
          <li>تاریخ آخرین داده: ${escapeHtml(fund.dataDate || '')}</li>
        </ul>
      </section>
      <section>
        <h2>تحلیل و مقایسه ${escapeHtml(symbol || fund.name)}</h2>
        <p>برای بررسی ${escapeHtml(symbol || fund.name)} فقط بازدهی کوتاه‌مدت کافی نیست. بهتر است بازدهی یک‌ماهه، سه‌ماهه، شش‌ماهه و یک‌ساله را با میانگین هم‌گروه${escapeHtml(benchmarkText)} مقایسه کنید و سپس دارایی تحت مدیریت، وضعیت NAV، جریان ورود و خروج پول و عملکرد صندوق‌های مشابه را هم کنار هم ببینید.</p>
      </section>
      ${isGoldFund ? `<section><h2>حباب صندوق ${escapeHtml(symbol || fund.name)}</h2><p>برای مقایسه حباب NAV، حباب ذاتی و حباب کل این صندوق با سایر صندوق‌های طلایی، <a href="/gold-fund-bubble/">مقایسه حباب ${escapeHtml(symbol || fund.name)} با صندوق‌های طلا</a> را ببینید. جدول از کمترین حباب مرتب می‌شود و تاریخ واقعی قیمت، NAV و ترکیب دارایی را نشان می‌دهد.</p></section>` : ''}
      <section>
        <h2>پرسش‌های پرتکرار</h2>
        <h3>مدیر صندوق ${escapeHtml(symbol || fund.name)} کیست؟</h3>
        <p>مدیر این صندوق ${escapeHtml(fund.manager || 'در داده فعلی مشخص نیست')} است.</p>
        <h3>${escapeHtml(symbol || fund.name)} چه نوع صندوقی است؟</h3>
        <p>این صندوق در گروه ${escapeHtml(category)} قرار می‌گیرد.</p>
        <h3>آیا این صفحه توصیه خرید یا فروش است؟</h3>
        <p>خیر. صفحه اختصاصی صندوق در رصد برای تحلیل و مقایسه داده‌هاست و توصیه خرید یا فروش محسوب نمی‌شود.</p>
      </section>
    </main>
  `
}

function marketingFundBody(fund) {
  const symbol = normalizeText(fund.symbol || fund.smallSymbolName)
  const category = fundTypeLabel(fund.type)
  return `
    <main dir="rtl">
      <nav aria-label="breadcrumb"><a href="/">رصد</a> / <a href="/marketing/">مارکتینگ صندوق‌ها</a> / <span>${escapeHtml(symbol || fund.name)}</span></nav>
      <h1>داشبورد بازاریابی صندوق ${escapeHtml(symbol || fund.name)}</h1>
      <p>نمای مدیریتی ${escapeHtml(fund.name)} برای بررسی جذب و خروج پول، رفتار سرمایه‌گذاران حقیقی و حقوقی، سرانه خرید و فروش، نقدشوندگی، کیفیت بازارگردانی، دارندگان عمده و مقایسه با صندوق‌های ${escapeHtml(category)} هم‌اندازه.</p>
      <section><h2>جایگاه رقابتی ${escapeHtml(symbol || fund.name)}</h2><p>صندوق با نزدیک‌ترین رقبای هم‌نوع از نظر دارایی تحت مدیریت مقایسه می‌شود تا مدیر بازاریابی بتواند قوت‌های قابل فروش، ضعف‌های محصول و اولویت اقدام را تشخیص دهد.</p></section>
      <section><h2>سنجش بازه کمپین</h2><p>با انتخاب تاریخ شروع و پایان کمپین می‌توان تغییر هم‌زمان جریان پول و حجم معاملات را دید. این مقایسه همبستگی زمانی را نشان می‌دهد و بدون داده هزینه، نمایش و کلیک، اثبات قطعی اثر تبلیغات نیست.</p></section>
      <p><a href="/fund/${encodeURIComponent(fund.slug)}">مشاهده صفحه تحلیلی صندوق ${escapeHtml(symbol || fund.name)}</a></p>
    </main>`
}

function fundJsonLd(fund, canonical) {
  const symbol = normalizeText(fund.symbol || fund.smallSymbolName)
  const benchmarkText = [6, 22, 23].includes(Number(fund.type))
    ? '، شاخص کل بورس'
    : Number(fund.type) === 21
      ? '، شاخص صنعت مرتبط'
      : ''
  return {
    '@context': 'https://schema.org',
    '@type': 'FinancialProduct',
    name: fund.name,
    alternateName: symbol ? [symbol] : undefined,
    provider: fund.manager ? { '@type': 'Organization', name: fund.manager } : undefined,
    category: fundTypeLabel(fund.type),
    url: canonical,
    inLanguage: 'fa-IR',
    description: `تحلیل و مقایسه بازدهی ${fund.name}${symbol ? ` با نماد ${symbol}` : ''} با میانگین صندوق‌های هم‌نوع${benchmarkText} در رصد.`,
  }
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

const rankingSnapshot = await loadRankingSnapshot()

writePage('/ranking', {
  title: 'رتبه‌بندی صندوق‌ها بر اساس بازدهی | رصد',
  description: 'رتبه‌بندی صندوق‌ها بر اساس بازدهی در بازه زمانی دلخواه؛ مشاهده رتبه و بازدهی صندوق‌های سرمایه‌گذاری ایران.',
  canonical: `${siteUrl}/ranking/`,
  keywords: ['رتبه بندی صندوقها', 'رتبه بندی صندوق ها بر اساس بازدهی', 'رتبه بندی بازدهی صندوق ها', 'رتبه صندوق ها', 'بازدهی صندوق ها'],
  body: rankingBody(rankingSnapshot),
  jsonLd: [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: 'رتبه‌بندی صندوق‌ها بر اساس بازدهی',
      description: 'رتبه‌بندی بازدهی صندوق‌های سرمایه‌گذاری ایران در بازه زمانی دلخواه.',
      url: `${siteUrl}/ranking/`,
      inLanguage: 'fa-IR',
    },
    breadcrumbJsonLd([
      { name: 'رصد', url: `${siteUrl}/` },
      { name: 'رتبه‌بندی صندوق‌ها', url: `${siteUrl}/ranking/` },
    ]),
  ],
})

writePage('/silver-fund-bubble', {
  title: 'حباب صندوق‌های نقره امروز | حباب NAV و ذاتی',
  description: 'مقایسه حباب NAV، حباب ذاتی، حباب کل و درصد شمش نقره صندوق‌های نقره ایران با داده پورتفوی کدال و بورس کالا.',
  canonical: `${siteUrl}/silver-fund-bubble/`,
  keywords: ['حباب صندوق نقره', 'صندوق نقره', 'قیمت شمش نقره', 'حباب NAV صندوق نقره'],
  bootHtml: `<div data-app-boot aria-busy="true" style="min-height:100vh;background:#070b12;color:#e8edf5;direction:rtl;font-family:DanaFaNum,Tahoma,Arial,sans-serif"><main style="max-width:1280px;margin:0 auto;padding:120px 24px 64px"><p style="color:#cbd5e1">داده زنده بازار و پورتفوی کدال</p><h1 style="font-size:48px;margin:16px 0">حباب صندوق‌های نقره امروز</h1><p style="color:#94a3b8;line-height:2">مقایسه حباب NAV، حباب ذاتی شمش نقره و حباب کل صندوق‌های نقره.</p></main></div>`,
  body: `<section><h1>حباب صندوق‌های نقره امروز</h1><p>جدول حباب NAV، حباب ذاتی و حباب کل صندوق‌های نقره بر اساس قیمت بازار، آخرین صورت‌وضعیت پورتفو در کدال و قیمت شمش نقره بورس کالا محاسبه می‌شود.</p><h2>روش محاسبه حباب ذاتی صندوق نقره</h2><p>حباب ذاتی برابر است با درصد شمش نقره در پورتفو ضرب‌در حباب شمش نقره. حباب کل از جمع حباب NAV و حباب ذاتی به دست می‌آید.</p></section>`,
  jsonLd: [organizationJsonLd(), breadcrumbJsonLd([{ name: 'رصد', url: `${siteUrl}/` }, { name: 'حباب صندوق‌های نقره', url: `${siteUrl}/silver-fund-bubble/` }])],
})

const goldBubbleData = await loadGoldBubbleData()
const goldBubbleCanonical = `${siteUrl}${goldBubbleSeo.path}`
writePage('/gold-fund-bubble', {
  title: goldBubbleSeo.title,
  description: goldBubbleSeo.description,
  canonical: goldBubbleCanonical,
  keywords: goldBubbleSeo.keywords,
  bootHtml: `<div data-app-boot aria-busy="true" style="min-height:100vh;background:linear-gradient(180deg,#090e15 0%,#0b111a 42%,#080d14 100%);color:#e8edf5;direction:rtl;font-family:DanaFaNum,Tahoma,Arial,sans-serif">
    <div style="height:72px;border-bottom:1px solid rgba(34,211,238,.08)"></div>
    <main style="max-width:1280px;margin:0 auto;padding:44px 24px 64px">
      <div style="height:18px;color:#8a94a6;font-size:12px">رصد / صندوق‌های طلا / حباب صندوق طلا</div>
      <header style="margin-top:28px;padding-bottom:38px;border-bottom:1px solid rgba(255,255,255,.08)">
        <div style="color:#fcd34d;font-size:12px;margin-bottom:18px">● داده به‌روز بازار</div>
        <h1 style="max-width:900px;margin:0;font-size:clamp(38px,5vw,64px);line-height:1.2;font-weight:900">حباب صندوق‌های طلا امروز</h1>
        <p style="max-width:780px;margin:20px 0 0;color:#8a94a6;font-size:16px;line-height:2">در جدول حباب صندوق‌های طلا امروز، حباب NAV، حباب ذاتی و حباب کل همه صندوق‌ها همراه با نمودار مقایسه‌ای و مرتب‌سازی از کمترین حباب نمایش داده می‌شود.</p>
        <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px;margin-top:30px;padding-top:20px;border-top:1px solid rgba(255,255,255,.06)">
          <span style="height:38px;background:rgba(255,255,255,.025);border-radius:8px"></span><span style="height:38px;background:rgba(255,255,255,.025);border-radius:8px"></span><span style="height:38px;background:rgba(255,255,255,.025);border-radius:8px"></span><span style="height:38px;background:rgba(255,255,255,.025);border-radius:8px"></span>
        </div>
      </header>
    </main>
  </div>`,
  body: goldBubbleBody(goldBubbleData),
  jsonLd: [
    organizationJsonLd(),
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${goldBubbleCanonical}#webpage`,
      name: 'حباب صندوق طلا؛ جدول حباب صندوق‌های طلا امروز',
      description: goldBubbleSeo.description,
      url: goldBubbleCanonical,
      inLanguage: 'fa-IR',
      dateModified: goldBubbleData.date,
      isPartOf: { '@id': `${siteUrl}/#website` },
      about: ['حباب صندوق طلا', 'حباب NAV', 'حباب ذاتی صندوق طلا', 'حباب کل صندوق طلا'],
      mainEntity: { '@id': `${goldBubbleCanonical}#dataset` },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      '@id': `${goldBubbleCanonical}#dataset`,
      name: 'جدول حباب صندوق‌های طلا امروز',
      description: goldBubbleSeo.description,
      url: goldBubbleCanonical,
      inLanguage: 'fa-IR',
      temporalCoverage: goldBubbleData.date,
      creator: { '@id': `${siteUrl}/#organization` },
      isAccessibleForFree: true,
      license: datasetLicense,
      keywords: goldBubbleSeo.keywords,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      '@id': `${goldBubbleCanonical}#fund-list`,
      name: 'فهرست صندوق‌های طلا بر اساس کمترین حباب کل',
      numberOfItems: goldBubbleData.rows.length,
      itemListOrder: 'https://schema.org/ItemListOrderAscending',
      itemListElement: goldBubbleData.rows.map((row, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        item: {
          '@type': 'Thing',
          name: row.symbol || row.name,
          ...(row.insCode && !row.isCatalogOnly ? { url: `${siteUrl}/fund/${encodeURIComponent(row.slug)}/` } : {}),
        },
      })),
    },
    breadcrumbJsonLd([
      { name: 'رصد', url: `${siteUrl}/` },
      { name: 'صندوق‌های طلا', url: `${siteUrl}/funds/commodity/` },
      { name: 'حباب صندوق طلا', url: goldBubbleCanonical },
    ]),
    faqListJsonLd(goldBubbleFaq),
  ],
})

writePage('/marketing/b2b', {
  title: 'داشبورد بازاریابی نهادی | رصد',
  description: 'فضای خصوصی روابط و پیگیری‌های بازاریابی نهادی.',
  canonical: `${siteUrl}/marketing/b2b/`,
  body: '',
  noindex: true,
})

for (const page of staticSeoPages) {
  writePage(page.route, {
    title: page.title,
    description: page.description,
    canonical: `${siteUrl}${page.route}`,
    keywords: page.keywords,
    body: staticPageBody(page),
    jsonLd: [
      organizationJsonLd(),
      staticPageJsonLd(page),
      breadcrumbJsonLd([
        { name: 'رصد', url: `${siteUrl}/` },
        { name: page.h1, url: `${siteUrl}${page.route}` },
      ]),
    ],
  })
}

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
    url: `${siteUrl}/risk-assessment/`,
    applicationCategory: 'FinanceApplication',
    operatingSystem: 'Web',
    inLanguage: 'fa-IR',
    description: riskSeoPage.description,
    dateModified: riskSeoPage.updatedAt,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'IRR' },
  },
  breadcrumbJsonLd([
    { name: 'رصد', url: `${siteUrl}/` },
    { name: 'آزمون ریسک پذیری', url: `${siteUrl}/risk-assessment/` },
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

writePage('/risk-assessment/methodology', {
  title: 'روش‌شناسی آزمون ریسک‌پذیری رصد',
  description: 'روش طراحی، امتیازدهی، منابع، محدودیت‌ها و نحوه استفاده از اطلاعات در آزمون ۱۶ سؤالی ریسک‌پذیری رصد.',
  canonical: `${siteUrl}/risk-assessment/methodology/`,
  keywords: ['روش آزمون ریسک پذیری رصد', 'مبنای علمی آزمون رصد', 'امتیازدهی آزمون ریسک'],
  body: riskMethodologyBody(),
  jsonLd: [
    organizationJsonLd(),
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: 'روش‌شناسی آزمون ریسک‌پذیری رصد',
      url: `${siteUrl}/risk-assessment/methodology/`,
      inLanguage: 'fa-IR',
      dateModified: '2026-09-17',
      isPartOf: { '@id': `${siteUrl}/#website` },
      about: { '@id': `${siteUrl}/risk-assessment/` },
    },
    breadcrumbJsonLd([
      { name: 'رصد', url: `${siteUrl}/` },
      { name: 'آزمون ریسک‌پذیری', url: `${siteUrl}/risk-assessment/` },
      { name: 'روش‌شناسی', url: `${siteUrl}/risk-assessment/methodology/` },
    ]),
  ],
})

const fundPages = await loadFundPages()

for (const fund of fundPages) {
  const route = `/fund/${fund.slug}`
  const canonical = `${siteUrl}/fund/${encodeURIComponent(fund.slug)}`
  const symbol = normalizeText(fund.symbol || fund.smallSymbolName)
  const peers = fundPages
    .filter((peer) => peer.slug !== fund.slug && Number(peer.type) === Number(fund.type))
    .sort((a, b) => Number(b.monthlyEfficiency || b.monthlyReturn || 0) - Number(a.monthlyEfficiency || a.monthlyReturn || 0))
    .slice(0, 6)
  writePage(route, {
    title: `${symbol || fund.name} | تحلیل و مقایسه بازدهی صندوق | رصد`,
    description: `تحلیل ${fund.name}${symbol ? ` با نماد ${symbol}` : ''}: بازدهی، دارایی، NAV، جریان پول، تابلو معاملات و مقایسه با میانگین صندوق‌های هم‌نوع در رصد.`,
    canonical,
    keywords: [fund.name, symbol, `صندوق سرمایه گذاری ${symbol || fund.name}`, `بازدهی ${symbol || fund.name}`, `قیمت ${symbol || fund.name}`].filter(Boolean),
    body: fundBody(fund),
    bootData: { fund, peers },
    jsonLd: [
      fundJsonLd(fund, canonical),
      breadcrumbJsonLd([
        { name: 'رصد', url: `${siteUrl}/` },
        { name: 'رتبه‌بندی صندوق‌ها', url: `${siteUrl}/ranking/` },
        { name: symbol || fund.name, url: canonical },
      ]),
    ],
  })
  const marketingRoute = `/marketing/fund/${fund.slug}`
  const marketingCanonical = `${siteUrl}/marketing/fund/${encodeURIComponent(fund.slug)}`
  writePage(marketingRoute, {
    title: `داشبورد بازاریابی صندوق ${symbol || fund.name} | رصد`,
    description: `تحلیل بازاریابی ${fund.name}: جریان ورود و خروج پول، رفتار حقیقی و حقوقی، سرانه، نقدشوندگی، بازارگردانی و مقایسه با صندوق‌های هم‌نوع و هم‌اندازه.`,
    canonical: marketingCanonical,
    keywords: [`بازاریابی صندوق ${symbol || fund.name}`, `جریان پول ${symbol || fund.name}`, `رقبای ${symbol || fund.name}`, 'تحلیل بازاریابی صندوق سرمایه گذاری'],
    body: marketingFundBody(fund),
    bootData: { fund, peers },
    jsonLd: [breadcrumbJsonLd([
      { name: 'رصد', url: `${siteUrl}/` },
      { name: 'مارکتینگ صندوق‌ها', url: `${siteUrl}/marketing/` },
      { name: symbol || fund.name, url: marketingCanonical },
    ])],
  })
}

function refreshSitemap(funds = []) {
  const sitemapPath = path.join(root, 'public', 'sitemap.xml')
  const current = fs.readFileSync(sitemapPath, 'utf8')
  const withoutDynamicUrls = current
    .replace(/\n\s*<url><loc>https:\/\/ra100\.ir\/blog(?:\/[^<]*)?<\/loc><lastmod>[^<]+<\/lastmod><priority>[^<]+<\/priority><\/url>/g, '')
    .replace(/\n\s*<url><loc>https:\/\/ra100\.ir\/fund\/[^<]+<\/loc><lastmod>[^<]+<\/lastmod><priority>[^<]+<\/priority><\/url>/g, '')
    .replace(/\n\s*<url><loc>https:\/\/ra100\.ir\/marketing\/fund\/[^<]+<\/loc><lastmod>[^<]+<\/lastmod><priority>[^<]+<\/priority><\/url>/g, '')
  const latestBlogDate = blogPosts.reduce((latest, post) => post.updatedAt > latest ? post.updatedAt : latest, '')
  const blogUrls = [
    `  <url><loc>${siteUrl}/blog</loc><lastmod>${latestBlogDate}</lastmod><priority>0.8</priority></url>`,
    ...blogPosts.map((post) => `  <url><loc>${siteUrl}/blog/${escapeHtml(post.slug)}</loc><lastmod>${post.updatedAt}</lastmod><priority>0.8</priority></url>`),
  ].join('\n')
  const fundUrls = funds
    .flatMap((fund) => [
      `  <url><loc>${siteUrl}/fund/${encodeURIComponent(fund.slug)}</loc><lastmod>${escapeHtml(fund.dataDate || latestBlogDate)}</lastmod><priority>0.75</priority></url>`,
      `  <url><loc>${siteUrl}/marketing/fund/${encodeURIComponent(fund.slug)}</loc><lastmod>${escapeHtml(fund.dataDate || latestBlogDate)}</lastmod><priority>0.65</priority></url>`,
    ])
    .join('\n')
  const homeLastmod = blogPosts.reduce((latest, post) => {
    const linksHome = post.relatedLinks?.some((link) => link.to === '/')
      || post.sections?.some((section) => section.link?.to === '/')
    return linksHome && post.updatedAt > latest ? post.updatedAt : latest
  }, '2026-07-04')
  const withFreshHome = withoutDynamicUrls.replace(
    /(<url><loc>https:\/\/ra100\.ir\/<\/loc><lastmod>)[^<]+(<\/lastmod><priority>1\.0<\/priority><\/url>)/,
    `$1${homeLastmod}$2`,
  )
  const updated = withFreshHome.replace(/\n<\/urlset>\s*$/, `\n${blogUrls}${fundUrls ? `\n${fundUrls}` : ''}\n</urlset>\n`)

  fs.writeFileSync(sitemapPath, updated)
  fs.writeFileSync(path.join(dist, 'sitemap.xml'), updated)
}

refreshSitemap(fundPages)
console.log(`Prerendered 2 brand pages, ${staticSeoPages.length + 1} app pages, ${blogPosts.length + 1} blog pages, ${riskSeoPage.aliases.length + 1} risk pages and ${fundPages.length} fund pages.`)
