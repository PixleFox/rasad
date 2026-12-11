import { Link } from 'react-router-dom'
const links = [
  ['مدیران صندوق‌ها', '/managers', 'صندوق‌های زیرمجموعه و اندازهٔ هر مدیر را ببینید.'],
  ['اطلاعات تجمیعی', '/aggregate', 'جریان پول دسته‌ها را در یک بازهٔ مشخص مقایسه کنید.'],
  ['آزمون ریسک‌پذیری', '/risk-assessment/', 'پیش از انتخاب صندوق، ببینید چه نوسانی را می‌توانید تحمل کنید.'],
]
export default function Features() {
  return (
    <nav id="features" aria-label="ابزارهای رصد" className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <h2 className="mb-3 text-xl font-bold text-white">ابزارهای رصد</h2>
      <ul className="grid gap-2 sm:grid-cols-3">
        {links.map(([title, to, description]) => (
          <li key={to}>
            <Link to={to} className="block h-full rounded-xl border border-white/10 px-3 py-3 hover:bg-white/5">
              <span className="text-sm font-bold text-neon-cyan">{title}</span>
              <p className="mt-1 text-xs leading-6 text-[#B9C7D9]">{description}</p>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
