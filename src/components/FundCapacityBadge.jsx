import { faNum } from '../lib/fipiran'

export default function FundCapacityBadge({ fund }) {
  if (!fund?.fundAtCapacity) return null
  const title = fund.fundMaxUnits
    ? `تعداد واحدهای صادرشده به سقف ${faNum(fund.fundMaxUnits)} واحد رسیده است.`
    : 'تعداد واحدهای صادرشده صندوق به سقف اعلام‌شده در TSETMC رسیده است.'

  return (
    <span
      className="inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 leading-none"
      style={{
        fontSize: '0.58rem',
        fontWeight: 900,
        color: '#FDE68A',
        borderColor: 'rgba(252, 211, 77, 0.35)',
        background: 'rgba(252, 211, 77, 0.1)',
      }}
      title={title}
    >
      سقف صندوق
    </span>
  )
}
