import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Network } from 'lucide-react'
import RangePicker from '../components/RangePicker'
import { monthsBeforeISO, todayISO, toJalali } from '../lib/fipiran'
import { FlowCorrelationPanel } from './Aggregate'

export default function FlowCorrelations() {
  const [startISO, setStartISO] = useState(() => monthsBeforeISO(todayISO(), 1))
  const [endISO, setEndISO] = useState(() => todayISO())
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetch(`/api/funds/category-flow-history?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}`, { cache: 'no-store' })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((payload) => !cancelled && setData(payload))
      .catch(() => !cancelled && setData(null))
      .finally(() => !cancelled && setLoading(false))
    return () => { cancelled = true }
  }, [startISO, endISO])

  return (
    <main className="relative min-h-screen overflow-hidden">
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute left-1/3 top-0 h-[400px] w-[600px] rounded-full bg-neon-violet/10 blur-[140px]" />
      </div>
      <div className="relative z-10 mx-auto max-w-6xl px-4 pb-24 pt-28 sm:px-6">
        <div className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <Link to="/aggregate" className="mb-4 inline-flex items-center gap-2 text-xs text-text-muted hover:text-neon-cyan"><ArrowRight size={15} />بازگشت به اطلاعات تجمیعی</Link>
            <h1 className="flex items-center gap-3 text-3xl text-white sm:text-4xl" style={{ fontWeight: 900 }}><Network className="text-neon-violet" />همبستگی جریان پول صندوق‌ها</h1>
            <p className="mt-3 text-sm text-text-muted">بررسی ارتباط جریان روزانه دسته‌ها {data?.startDate && data?.endDate ? `— از ${toJalali(data.startDate)} تا ${toJalali(data.endDate)}` : ''}</p>
          </div>
          <RangePicker startISO={startISO} endISO={endISO} onStart={setStartISO} onEnd={setEndISO} />
        </div>
        <FlowCorrelationPanel data={data} loading={loading} />
      </div>
    </main>
  )
}
