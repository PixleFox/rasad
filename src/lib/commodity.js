const normalizeText = (value) => String(value || '')
  .replace(/[يى]/g, 'ی')
  .replace(/ك/g, 'ک')
  .replace(/\s+/g, ' ')
  .trim()

const subtypeBySymbol = {
  سینرژی: 'energy',
  سیگلو: 'silver',
  سیمین: 'silver',
  سیلور: 'silver',
  نقرابی: 'silver',
  نقران: 'silver',
  نقرسا: 'silver',
  نقرفام: 'silver',
  نقرین: 'silver',
  پلاتا: 'silver',
  نقراط: 'silver',
  سیان: 'silver',
  سیوان: 'silver',
  آرژان: 'silver',
  سیلوا: 'silver',
  یاس: 'silver',
  نقرآمد: 'silver',
  نقراتی: 'silver',
  آتش: 'gold',
  درنا: 'gold',
  لیان: 'gold',
  درخشان: 'gold',
  نهال: 'saffron',
  ناب: 'gold',
  رز: 'gold',
  زمرد: 'gold',
  امرالد: 'gold',
  تابش: 'gold',
  ریتون: 'gold',
}

export function commoditySubtype(fund) {
  const symbol = normalizeText(fund?.symbol)
  if (subtypeBySymbol[symbol]) return subtypeBySymbol[symbol]
  const text = normalizeText(`${fund?.name || ''} ${fund?.symbol || ''}`)
  if (/نقر|سیمین|سیلور|پلاتا/i.test(text)) return 'silver'
  if (/زعفران|سحرخیز/i.test(text)) return 'saffron'
  if (/انرژی|نفت|برق|گاز/i.test(text)) return 'energy'
  if (/طلا|سکه|زر|زرد|گلد|گلدیس|گوهر|جواهر|کهربا|مثقال|قیراط|دفینه|زروان|آلتون|زرفام|زرگر|رزگلد|گلدا|گنج|نگین|میراث|همیان|نفیس|قلک گلد/i.test(text)) {
    return 'gold'
  }
  return 'gold'
}
