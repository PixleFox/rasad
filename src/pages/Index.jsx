import FundCategoryPage from '../components/FundCategoryPage'

export default function Index() {
  return (
    <FundCategoryPage
      typeId={23}
      routePath="/funds/index-fund"
      badge="صندوق‌های شاخصی"
      accentColor="#00D4FF"
      title="صندوق‌های"
      highlight="شاخصی"
      subtitle="دنباله‌رو شاخص بورس — تنوع‌سازی با هزینه‌ی پایین"
      floatAsset="/assets/satelite.png"
      footnote="منابع: فیپیران و محاسبه رصد · سطح ریسک از ترکیب دارایی (۰ تا ۱۰۰) · شاخص رصد امتیاز اختصاصی ۱۰ تا ۱۰۰ است."
    />
  )
}
