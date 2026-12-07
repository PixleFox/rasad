import FundCategoryPage from '../components/FundCategoryPage'
import { Link } from 'react-router-dom'

export default function Leveraged() {
  return (
    <FundCategoryPage
      typeId={22}
      badge="صندوق‌های اهرمی"
      accentColor="#FF3B6B"
      title="صندوق‌های"
      highlight="اهرمی"
      subtitle="پرریسک‌ترین دسته — بازدهی چندبرابری در هر دو جهت"
      floatAsset="/assets/Purple-planet.png"
      footnote="نسبت اهرمی کلاسیک از ارزش کل صندوق و ارزش واحدهای ممتاز محاسبه می‌شود؛ تعداد واحد ممتاز و NAV آن از TSETMC است. · شاخص رصد امتیاز اختصاصی ۱۰ تا ۱۰۰ است."
      includeLeveragedRatio
      topContent={<div className="mb-5 grid gap-3 md:grid-cols-2"><Link to="/leveraged-fund-portfolio/" className="flex flex-col gap-2 rounded-2xl border border-neon-pink/20 bg-neon-pink/[0.07] p-4 transition hover:bg-neon-pink/[0.1] sm:flex-row sm:items-center sm:justify-between"><span><b className="block text-sm text-white">پورتفوی صندوق‌های اهرمی</b><small className="mt-1 block text-xs text-text-muted">سهم‌های مشترک و وزن هر نماد در ۹ صندوق</small></span><span className="text-xs text-neon-pink" style={{ fontWeight: 900 }}>مشاهده تحلیل پورتفو ←</span></Link><Link to="/blog/how-to-analyze-leveraged-fund-portfolio/" className="flex flex-col gap-2 rounded-2xl border border-neon-cyan/20 bg-neon-cyan/[0.06] p-4 transition hover:bg-neon-cyan/[0.1] sm:flex-row sm:items-center sm:justify-between"><span><b className="block text-sm text-white">راهنمای بررسی پرتفوی صندوق اهرمی</b><small className="mt-1 block text-xs text-text-muted">ترکیب دارایی، تمرکز سبد و تغییرات پرتفوی را درست بخوانید</small></span><span className="text-xs text-neon-cyan" style={{ fontWeight: 900 }}>مطالعه راهنما ←</span></Link></div>}
    />
  )
}
