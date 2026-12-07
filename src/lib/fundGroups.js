import { commoditySubtype } from './commodity'

export const normalizeFundText = (value) => String(value || '')
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/\s+/g, ' ')
  .trim()

const canonicalBoardSymbol = (value) => normalizeFundText(value).replace(/[۲۴24]$/, '')

export const SECTOR_LABELS = {
  financial: 'بانک و بیمه',
  petrochemical: 'شیمیایی و پترو',
  metals: 'فلزات',
  mining: 'معدنی',
  auto: 'خودرو',
  food: 'غذایی',
  cement: 'سیمان',
  pharma: 'دارویی',
  energy: 'انرژی',
  transport: 'حمل و نقل',
  unknown: 'نامشخص',
}

const sectorBySymbol = {
  آلکان: 'petrochemical', آذرین: 'metals', آلیاژ: 'metals', استیل: 'metals', اتوآگاه: 'auto',
  اتوکار: 'auto', اتوداریوش: 'auto', اکتان: 'petrochemical', امگا: 'energy', بانکا: 'financial',
  بانکدار: 'financial', بانکو: 'financial', بانکیا: 'financial', بانکپاد: 'financial', بازبیمه: 'financial',
  بنکر: 'financial', بنکوداریوش: 'financial', 'بهین رو': 'auto', پالایش: 'petrochemical',
  پتروآبان: 'petrochemical', پتروآگاه: 'petrochemical', پتروپاداش: 'petrochemical',
  پتروداریوش: 'petrochemical', پتروسورین: 'petrochemical', پتروصبا: 'petrochemical',
  پتروفارس: 'petrochemical', پتروما: 'petrochemical', پناه: 'financial', پولاد: 'metals',
  'تخت گاز': 'auto', تراست: 'financial', چاشنی: 'food', چتر: 'financial', خودران: 'auto',
  'دارا یکم': 'financial', دارونو: 'pharma', دلتا: 'financial', رسانا: 'mining', رویین: 'metals',
  سمان: 'cement', سورنافود: 'food', سیمانا: 'cement', سیمانو: 'cement', سیمانیا: 'cement',
  سیمان: 'cement', طعام: 'food', 'فارما کیان': 'pharma', فارمانی: 'pharma', 'فرا الگوریتم': 'food',
  سمنتوداریوش: 'cement', ولیوبانک: 'financial',
  فلزا: 'metals', فلزفارابی: 'metals', لذیذ: 'food', متال: 'metals', مسگون: 'metals', مزه: 'food',
  معدن: 'mining', ناوگان: 'transport', نبات: 'food', نفتوداریوش: 'petrochemical', نمک: 'food',
  نیروانا: 'energy', ولتاژ: 'energy', یوتیلیتی: 'energy',
}

export function sectorGroup(fund) {
  const symbol = canonicalBoardSymbol(fund?.symbol)
  const name = normalizeFundText(fund?.name)
  if (sectorBySymbol[symbol]) return sectorBySymbol[symbol]
  if (name.includes('صنایع تمدن')) return 'financial'
  return 'unknown'
}

const COMMODITY_LABELS = {
  gold: 'طلا',
  silver: 'نقره',
  saffron: 'زعفران',
  energy: 'انرژی',
}

const TYPE_LABELS = {
  4: 'درآمد ثابت', 5: 'کالایی', 6: 'سهامی', 7: 'مختلط',
  11: 'بازارگردانی', 12: 'جسورانه', 21: 'بخشی', 22: 'اهرمی', 23: 'شاخصی',
}

export function detailedFundGroup(fund) {
  const type = Number(fund?.type)
  if (type === 5) {
    const subtype = commoditySubtype(fund)
    return { key: `commodity:${subtype}`, label: `کالایی · ${COMMODITY_LABELS[subtype] || 'سایر'}` }
  }
  if (type === 21) {
    const subtype = sectorGroup(fund)
    return { key: `sector:${subtype}`, label: `بخشی · ${SECTOR_LABELS[subtype] || 'نامشخص'}` }
  }
  return { key: `type:${type || 'other'}`, label: TYPE_LABELS[type] || 'سایر' }
}
