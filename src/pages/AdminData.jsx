import { useCallback, useEffect, useState } from 'react'
import { Database, RefreshCw } from 'lucide-react'
import DataCoverageStatus from '../components/DataCoverageStatus'
import { fetchFundCompare, todayISO } from '../lib/fipiran'

export default function AdminData() {
  const [coverage, setCoverage] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const snapshot = await fetchFundCompare(todayISO())
      setCoverage(snapshot.coverage)
    } catch (err) {
      setError(err.message || 'دریافت وضعیت داده ناموفق بود.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  return (
    <main className="min-h-screen px-4 pb-20 pt-24">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-lg bg-neon-cyan/10 text-neon-cyan"><Database size={21} /></span>
            <div>
              <h1 className="text-2xl text-white" style={{ fontWeight: 900 }}>وضعیت داده‌ها</h1>
              <p className="text-xs text-text-muted">کنترل پوشش و قرارداد داده صندوق‌ها</p>
            </div>
          </div>
          <button onClick={refresh} disabled={loading} className="flex items-center gap-2 rounded-lg border border-neon-cyan/20 bg-neon-cyan/10 px-4 py-2 text-xs text-neon-cyan disabled:opacity-50">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> تازه‌سازی
          </button>
        </div>
        {error && <p className="rounded-xl border border-neon-pink/20 bg-neon-pink/10 p-4 text-sm text-neon-pink">{error}</p>}
        {!error && loading && !coverage && <p className="text-sm text-text-muted">در حال دریافت وضعیت داده…</p>}
        <DataCoverageStatus coverage={coverage} />
      </div>
    </main>
  )
}
