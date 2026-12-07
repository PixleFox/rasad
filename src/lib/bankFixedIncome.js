// Membership is explicit and source-linked: a name containing «بانک» or a
// bank deposit in the portfolio is not evidence of bank affiliation.
export const BANK_PAGE_TITLE = 'بالاترین سود صندوق سرمایه گذاری بانکها'
export const BANK_PAGE_PATH = '/highest-bank-investment-fund-return/'

const groups = [
  ['ملت', ['10895', '11014', '11075', '12314'], 'https://mellatib.ir/'],
  ['پارسیان', ['11098', '11158', '11315'], 'https://lotusib.ir/'],
  ['اقتصاد نوین', ['10639', '10748', '10765', '10920', '10923'], 'https://novinib.com/'],
  ['صادرات / گروه سپهر', ['11145', '11239', '11416'], 'https://apsepehr.ir/'],
  ['مسکن', ['10766', '11142'], 'https://maskanib.com/'],
  ['شهر / توسعه صادرات ـ گروه تمدن', ['10919', '11367', '11405', '11521'], 'https://www.tamadonib.com/'],
  ['تجارت / سامان / خاورمیانه ـ گروه کاردان', ['11310', '11500', '12558'], 'https://www.kardan.ir/'],
  ['پاسارگاد', ['11168', '12365'], 'https://ipasargad.ir/'],
  ['کارآفرین', ['10581', '10845'], 'https://karafarinfunds.ir/'],
  ['صنعت و معدن', ['10720'], 'https://smfund.ir/'],
  ['کشاورزی', ['10837'], 'https://fund1.bkisecurities.com/'],
  ['گردشگری', ['10883'], 'https://gbifund.ir/'],
  ['دی', ['10911'], 'https://afdayfund.ir/'],
  ['ایران زمین', ['11008'], 'https://izfund.ir/'],
  ['رفاه کارگران', ['11090'], 'https://nrfund.ir/'],
  ['خاورمیانه', ['11338'], 'https://ofoghfund.mebbco.com/'],
  ['ملی ایران', ['11517'], 'https://etemadbmifund.com/'],
  ['توسعه تعاون', ['11385'], 'https://stts.sababroker.com/'],
]

export const bankFundAffiliations = Object.fromEntries(groups.flatMap(([bank, codes, source]) =>
  codes.map(code => [code, { bank, source, checkedAt: '2026-11-08' }])
))

export function finite(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function annualizeMonthly(monthlyReturn, distributesMonthly) {
  const monthly = finite(monthlyReturn)
  if (monthly == null || monthly <= -100) return { simple: null, compound: null }
  return {
    simple: distributesMonthly ? monthly * 12 : null,
    compound: ((1 + monthly / 100) ** 12 - 1) * 100,
  }
}

function ageInDays(sourceDate, today) {
  const a = Date.parse(String(sourceDate || '').slice(0, 10))
  const b = Date.parse(today)
  return Number.isFinite(a) && Number.isFinite(b) ? (b - a) / 86400000 : Infinity
}

const persianMonth = value => new Intl.DateTimeFormat('en-US-u-ca-persian', {
  year: 'numeric', month: 'numeric', timeZone: 'Asia/Tehran',
}).format(new Date(`${value}T12:00:00Z`))

export function currentAnnouncement(audit, regNo, today) {
  const entry = audit?.rates?.[String(regNo)]
  const checkedAt = entry?.[3] || audit?.checkedAt
  const age = ageInDays(checkedAt, today)
  if (!entry || finite(entry[0]) == null || !/^https?:\/\//.test(entry[1] || '') || age < 0 || age > 31) return null
  const note = String(entry[2] || '')
  // Monthly forecasts expire at the month boundary, not 31 days later.
  const forecastMonth = note.match(/پیش‌بینی.*?(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی‌ماه|بهمن|اسفند)/)?.[1]
  if (forecastMonth) {
    const months = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی‌ماه','بهمن','اسفند']
    if (Number(persianMonth(today).split('/')[0]) !== months.indexOf(forecastMonth) + 1) return null
  }
  return { rate: Number(entry[0]), source: entry[1], note, checkedAt,
    forecast: /پیش‌بینی/.test(note), effective: /مؤثر|موثر/.test(note) }
}

export function bankFundRows(items, audit, today) {
  return (items || []).flatMap(fund => {
    const affiliation = bankFundAffiliations[String(fund.regNo)]
    if (Number(fund.fundType) !== 4 || !affiliation || /نیکوکاری|ارزی/.test(fund.name || '')) return []
    const dataDate = String(fund.date || fund._rasadDataDate || '').slice(0, 10)
    const fresh = ageInDays(dataDate, today) >= 0 && ageInDays(dataDate, today) <= 14
    const monthly = fresh ? finite(fund.monthlyEfficiency) : null
    const dividendMonths = finite(fund.dividendIntervalPeriod)
    const annualReturn = fund.initiationDate && ageInDays(fund.initiationDate, today) < 365
      ? null : fresh ? finite(fund.annualEfficiency) : null
    return [{ ...fund, affiliation, dataDate, fresh, dividendMonths,
      monthlyReturn: monthly,
      annualReturn,
      ...annualizeMonthly(monthly, dividendMonths === 1),
      announcement: currentAnnouncement(audit, fund.regNo, today),
      aum: finite(fund.netAsset ?? fund.fundSize),
      aumDate: fund._rasadAumDate || fund._rasadDataDate || dataDate,
      isETF: fund.typeOfInvest === 'Negotiable',
    }]
  })
}

export function sortBankFunds(rows, key = 'compound', direction = 'desc') {
  return [...rows].sort((a, b) => {
    const av = finite(key === 'declared' ? a.announcement?.rate : a[key])
    const bv = finite(key === 'declared' ? b.announcement?.rate : b[key])
    if (av == null && bv == null) return String(a.name).localeCompare(String(b.name), 'fa')
    if (av == null) return 1
    if (bv == null) return -1
    return (direction === 'desc' ? bv - av : av - bv) || String(a.name).localeCompare(String(b.name), 'fa')
  })
}
