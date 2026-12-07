import { faNum, toJalali } from '../lib/fipiran'

const dateTimeLabel = (value) => {
  if (!value) return 'نامشخص'
  try {
    return new Date(value).toLocaleString('fa-IR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return value
  }
}

const dateLabel = (value) => value ? toJalali(value) : 'نامشخص'

export default function DataCoverageStatus({ coverage, className = '' }) {
  if (!coverage?.total) return null
  const sources = Array.isArray(coverage.sources) && coverage.sources.length
    ? coverage.sources.join('، ')
    : 'نامشخص'

  return (
    <section
      className={`mb-6 overflow-hidden rounded-2xl border border-neon-cyan/15 bg-[#08131f]/75 p-4 backdrop-blur-sm sm:p-5 ${className}`}
      aria-label="وضعیت پوشش و تازگی داده"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-sm leading-7 text-white font-dana" style={{ fontWeight: 850 }}>
            داده‌های {faNum(coverage.total)} صندوق نمایش داده شده است؛{' '}
            {faNum(coverage.current)} صندوق مربوط به {dateLabel(coverage.dataDate)}
            {coverage.fallback > 0 && <> و {faNum(coverage.fallback)} صندوق با آخرین تاریخ معتبر قبلی</>}
            {coverage.undated > 0 && <> و {faNum(coverage.undated)} صندوق فاقد داده</>} هستند.
          </p>
          <p className="mt-1 text-[0.68rem] leading-6 text-text-muted font-dana" style={{ fontWeight: 650 }}>
            منابع واقعی این خروجی: <span className="text-neon-cyan">{sources}</span>
          </p>
        </div>
        <dl className="grid shrink-0 grid-cols-2 gap-x-5 gap-y-2 text-[0.67rem] sm:grid-cols-3 lg:min-w-[470px]">
          {[
            ['تاریخ درخواست', dateLabel(coverage.requestedDate)],
            ['آخرین دریافت', dateTimeLabel(coverage.lastReceivedAt)],
            ['کل صندوق‌ها', faNum(coverage.total)],
            ['هم‌تاریخ', faNum(coverage.current)],
            ['تاریخ جایگزین', faNum(coverage.fallback)],
            ['فاقد داده', faNum(coverage.undated)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-text-muted">{label}</dt>
              <dd className="mt-0.5 text-white font-dana" style={{ fontWeight: 850 }}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
