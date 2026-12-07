// Extracted from the "واحدهای صندوق" sheet in the issuer's Codal workbook.
// Purchase cost (M) and closing net sale value (Y) are both in rial.
const afaqAutoKar = (end, row, boughtUnits, purchaseRial, closingRial, letter) => ({
  buyerCode: '37073830945037165', fundCode: '21731820344041381',
  buyerHolder: 'name:صندوق سرمایه گذاری نوع دوم افق آتی',
  publishedName: 'صندوق س صنایع کارآمد1-بخشی',
  end, row, boughtUnits, purchaseRial, closingRial,
  url: `https://codal.ir/Reports/Attachment.aspx?LetterSerial=${letter}%3d%3d`,
})

export const portfolioDisclosures = [
  afaqAutoKar('۱۴۰۵/۰۷/۳۰', 11, 0, 0, 56519705000, '4PLlnpmSEGEsHeJ4b0KXAg'),
  afaqAutoKar('۱۴۰۵/۰۶/۳۱', 9, 0, 0, 51710791000, '1GpSLXV84xCl81aH8B0I3g'),
  afaqAutoKar('۱۴۰۵/۰۵/۳۱', 24, 5000000, 50112250000, 49885000000, 'SuGOm8WmYyq7MDp6BigX4Q'),
]
