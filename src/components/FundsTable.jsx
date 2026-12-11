import { sortNumericRows } from '../lib/fundTableSort.mjs'
import { useEffect, useMemo, useState } from 'react'
import { Download, FileImage, Search, ChevronDown, ChevronUp, Columns3, Eye, EyeOff, GripVertical, RotateCcw, X } from 'lucide-react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { exportRowsToCsv, exportRowsToPng } from '../lib/tableExport'
import PhoneCaptureModal from './PhoneCaptureModal'
import { getSavedExportPhone, recordExportLead, saveExportPhone } from '../lib/exportLeads'
import { fundPagePath } from '../lib/fipiran'
import { normalizeFundWebsiteUrl } from '../lib/fundWebsite'

const MEDAL = {
  0: { icon: '🏆', color: '#FFD700', shadow: '#FFD70060' },
  1: { icon: '🥈', color: '#C0C0C0', shadow: '#C0C0C060' },
  2: { icon: '🥉', color: '#CD7F32', shadow: '#CD7F3260' },
}

const CUSTOMIZER_TUTORIAL_KEY = 'rasad:table-customizer-tutorial:v2:seen'
let customizerTutorialTimerActive = false

function ColumnHeaderLabel({ column }) {
  const label = String(column.label || '')
  const unitMatch = label.match(/^(.*?)\s*\((میلیارد تومان)\)$/)
  return (
    <span className="inline-flex items-center justify-center gap-1">
      <span className={unitMatch ? 'flex flex-col items-center gap-0.5' : (label === 'شاخص رصد' ? 'whitespace-nowrap' : '')}>
        <span>{unitMatch ? unitMatch[1] : label}</span>
        {unitMatch && <small className="whitespace-nowrap text-[0.55rem] leading-4 text-text-muted/65">{unitMatch[2]}</small>}
      </span>
      {column.headerHelp && (
        <span className="group relative inline-grid h-4 w-4 shrink-0 cursor-help place-items-center rounded-full border border-neon-cyan/35 text-[0.58rem] text-neon-cyan">
          i
          <span className="pointer-events-none absolute left-1/2 top-full z-50 mt-2 hidden w-52 -translate-x-1/2 rounded-lg border border-white/10 bg-[#07111d] px-2.5 py-2 text-right text-[0.62rem] leading-5 text-text-primary shadow-xl group-hover:block">
            {column.headerHelp}
          </span>
        </span>
      )}
    </span>
  )
}

// Generic dark-neon data table.
// columns: [{ key, label, align?, sortVal?(row), render(row), thClass?, tdClass? }]
// goodSortKeys: sort keys where higher value = better (shows medals for top 3 when sorted desc)
export default function FundsTable({
  columns,
  rows,
  defaultSortKey,
  defaultSortDir = 'desc',
  minWidth = 760,
  containTable = false,
  loading,
  error,
  onRetry,
  emptyText,
  goodSortKeys = ['score', 'return', 'size', 'reserve'],
  medalSortKeys = ['score', 'return', 'rangeReturn', 'rasadScore'],
  rowKey = (row, i) => row.fundKey ?? row.id ?? row.regNo ?? i,
  rankField = null, // when set: rank cell shows row[rankField]; medals from row[rankField] value
  exportFileName = 'funds-table',
  exportEnabled = true,
  searchable = true,
  searchPlaceholder = 'جستجو در جدول...',
  customizeColumns = true,
  defaultHiddenColumnKeys = [],
  pngColumns = null,
  pngTitle = '۱۰ رتبه اول جدول',
  pngSubtitle = 'دارایی و بازدهی در بازه انتخابی',
}) {
  const [sortKey, setSortKey] = useState(defaultSortKey ?? null)
  const [sortDir, setSortDir] = useState(defaultSortDir)
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const [query, setQuery] = useState(() => searchParams.get('q') || '')
  const [phoneModalOpen, setPhoneModalOpen] = useState(false)
  const [exportError, setExportError] = useState('')
  const [pngBusy, setPngBusy] = useState(false)
  const [customizerOpen, setCustomizerOpen] = useState(false)
  const [columnPrefs, setColumnPrefs] = useState(null)
  const [draggedKey, setDraggedKey] = useState(null)
  const [tutorialOpen, setTutorialOpen] = useState(false)

  const getMedal = (row, i) => {
    if (rankField != null) {
      const r = row[rankField]
      return r >= 1 && r <= 3 ? MEDAL[r - 1] : null
    }
    return medalSortKeys.includes(activeSortKey) && activeSortDir === 'desc' ? MEDAL[i] : null
  }
  const getRankNum = (row, i) => (rankField != null ? row[rankField] : i + 1)
  // subtle row tint for top-3 when rankField is active
  const getRowStyle = (row) => {
    if (row.isNew) {
      return {
        background: 'linear-gradient(90deg, rgba(0,255,157,0.16), rgba(0,212,255,0.055))',
        boxShadow: 'inset -4px 0 #00FF9D, 0 0 0 1px rgba(0,255,157,0.14)',
      }
    }
    if (rankField == null) return {}
    const tints = ['rgba(255,215,0,0.04)', 'rgba(192,192,192,0.03)', 'rgba(205,127,50,0.03)']
    return row[rankField] >= 1 && row[rankField] <= 3
      ? { background: tints[row[rankField] - 1] }
      : {}
  }
  const isFundRow = (row) => row && (row.type != null || row.fundType != null) && (row.regNo || row.insCode || row.symbol || row.smallSymbolName || row.name)
  const openFundRow = (row, event) => {
    if (!isFundRow(row)) return
    if (event?.target?.closest?.('a,button,input,select,textarea,[role="button"]')) return
    window.location.assign(fundPagePath(row))
  }

  // Rank column injected as first column
  const rankCol = {
    key: '__rank',
    label: '#',
    thClass: 'w-10',
    render: (row, i) => (
      <div className="flex flex-col items-center gap-1">
        {row.isNew && <span className="whitespace-nowrap rounded bg-neon-green/20 px-1.5 py-0.5 text-[0.55rem] text-neon-green ring-1 ring-neon-green/25" title="کمتر از ۴۵ روز از تأسیس">تازه‌تأسیس</span>}
        <RankCell rank={getRankNum(row, i)} medal={getMedal(row, i)} />
      </div>
    ),
  }
  const globallyRemovedColumnKeys = new Set(['site', 'years'])
  const tableColumns = columns.filter((col) => !globallyRemovedColumnKeys.has(col.key))
  const allColumns = [rankCol, ...tableColumns]
  const columnKeySignature = allColumns.map((col) => col.key).join('|')
  const defaultHiddenSignature = defaultHiddenColumnKeys.join('|')
  const customizerEnabled = customizeColumns && location.pathname !== '/'
  const storageKey = `rasad:table-columns:v4:${location.pathname}:${exportFileName}:${columnKeySignature}`
  const markTutorialSeen = () => {
    setTutorialOpen(false)
    try {
      window.sessionStorage.setItem(CUSTOMIZER_TUTORIAL_KEY, '1')
    } catch {
      // Session storage may be unavailable; closing still hides it for this render.
    }
  }

  const buildDefaultPrefs = () => {
    const hidden = new Set(defaultHiddenColumnKeys)
    const priority = ['__rank', 'name', 'symbol', 'return', 'rangeReturn', 'value', 'score', 'rasadScore', 'size', 'aum']
    const defaultVisible = []
    priority.forEach((key) => {
      if (defaultVisible.length < 9 && allColumns.some((col) => col.key === key) && !hidden.has(key)) defaultVisible.push(key)
    })
    allColumns.forEach((col) => {
      if (defaultVisible.length < 9 && !hidden.has(col.key) && !defaultVisible.includes(col.key)) defaultVisible.push(col.key)
    })
    const visible = new Set(defaultVisible)
    return allColumns.map((col) => ({ key: col.key, visible: visible.has(col.key) }))
  }
  const reconcilePrefs = (savedPrefs) => {
    const defaults = buildDefaultPrefs()
    const available = new Set(defaults.map((item) => item.key))
    const defaultByKey = new Map(defaults.map((item) => [item.key, item]))
    const saved = Array.isArray(savedPrefs) ? savedPrefs : []
    const savedItems = saved
      .filter((item) => available.has(item?.key))
      .map((item) => ({ key: item.key, visible: Boolean(item.visible) }))
    const savedKeys = new Set(savedItems.map((item) => item.key))
    const next = [
      ...savedItems,
      ...defaults.filter((item) => !savedKeys.has(item.key)),
    ].map((item) => ({
      key: item.key,
      visible: item.visible ?? defaultByKey.get(item.key)?.visible ?? true,
    }))
    return next.some((item) => item.visible)
      ? next
      : next.map((item, index) => ({ ...item, visible: index === 0 }))
  }

  useEffect(() => {
    if (!customizerEnabled) {
      setColumnPrefs(null)
      return
    }
    try {
      const saved = window.localStorage.getItem(storageKey)
      setColumnPrefs(reconcilePrefs(saved ? JSON.parse(saved) : null))
    } catch {
      setColumnPrefs(reconcilePrefs(null))
    }
  }, [customizerEnabled, storageKey, columnKeySignature, defaultHiddenSignature])

  useEffect(() => {
    if (!customizerEnabled || loading || error || customizerTutorialTimerActive) return undefined
    try {
      if (window.sessionStorage.getItem(CUSTOMIZER_TUTORIAL_KEY)) return undefined
    } catch {
      return undefined
    }
    customizerTutorialTimerActive = true
    const timer = window.setTimeout(() => {
      try {
        if (!window.sessionStorage.getItem(CUSTOMIZER_TUTORIAL_KEY)) {
          setTutorialOpen(true)
          window.sessionStorage.setItem(CUSTOMIZER_TUTORIAL_KEY, '1')
        }
      } catch {
        setTutorialOpen(true)
      } finally {
        customizerTutorialTimerActive = false
      }
    }, 2500)
    return () => {
      window.clearTimeout(timer)
      customizerTutorialTimerActive = false
    }
  }, [customizerEnabled, loading, error])

  const savePrefs = (next) => {
    setColumnPrefs(next)
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // Local storage may be unavailable in private browsing; the live state still works.
    }
  }

  const prefs = columnPrefs || buildDefaultPrefs()
  const columnsByKey = new Map(allColumns.map((col) => [col.key, col]))
  const visibleColumns = customizerEnabled
    ? prefs.filter((item) => item.visible).map((item) => columnsByKey.get(item.key)).filter(Boolean)
    : allColumns
  const customizerItems = prefs.map((item) => ({ ...item, column: columnsByKey.get(item.key) })).filter((item) => item.column)
  const visibleCount = customizerItems.filter((item) => item.visible).length
  const moveColumn = (fromKey, toKey) => {
    if (!fromKey || !toKey || fromKey === toKey) return
    const fromIndex = prefs.findIndex((item) => item.key === fromKey)
    const toIndex = prefs.findIndex((item) => item.key === toKey)
    if (fromIndex < 0 || toIndex < 0) return
    const next = [...prefs]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    savePrefs(next)
  }
  const toggleColumn = (key) => {
    const item = prefs.find((entry) => entry.key === key)
    if (!item || (item.visible && visibleCount <= 1)) return
    savePrefs(prefs.map((entry) => entry.key === key ? { ...entry, visible: !entry.visible } : entry))
  }
  const resetColumns = () => savePrefs(buildDefaultPrefs())

  const filteredRows = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    if (!searchable || !normalized) return rows
    return rows.filter((row) => {
      const values = visibleColumns.flatMap((col) => {
        const exported = col.exportValue?.(row)
        return [exported, row[col.key]]
      })
      return values
        .filter((value) => value != null)
        .join(' ')
        .toLowerCase()
        .includes(normalized)
    })
  }, [rows, visibleColumns, query, searchable])

  const activeSortKey = containTable && sortKey && !visibleColumns.some((c)=>c.key===sortKey&&c.sortVal)
    ? (visibleColumns.find((c)=>c.key===defaultSortKey&&c.sortVal)?.key ?? visibleColumns.find((c)=>c.sortVal)?.key ?? null)
    : sortKey
  const activeSortDir = activeSortKey!==sortKey ? defaultSortDir : sortDir
  const sorted = useMemo(() => {
    if (!activeSortKey) return filteredRows
    const col = visibleColumns.find((c) => c.key === activeSortKey)
    if (!col?.sortVal) return filteredRows
    if (containTable) return sortNumericRows(filteredRows, col.sortVal, activeSortDir)
    const dir = activeSortDir === 'asc' ? 1 : -1
    return [...filteredRows].sort((a, b) => {
      const va = col.sortVal(a)
      const vb = col.sortVal(b)
      if (va == null) return 1
      if (vb == null) return -1
      return (va - vb) * dir
    })
  }, [filteredRows, activeSortKey, activeSortDir, visibleColumns, containTable])

  const toggleSort = (col) => {
    if (!col.sortVal) return
    if (containTable) {
      setSortKey(col.key)
      setSortDir(activeSortKey === col.key && activeSortDir === 'desc' ? 'asc' : 'desc')
    } else if (sortKey === col.key) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    else {
      setSortKey(col.key)
      setSortDir('desc')
    }
  }

  const exportColumns = allColumns.map((col) => ({
    ...col,
    exportValue: col.exportValue || ((row, i) => {
      if (col.key === '__rank') return getRankNum(row, i)
      const value = row[col.key]
      if (value == null && col.sortVal) return col.sortVal(row)
      return value
    }),
  })).filter((col) => visibleColumns.some((visible) => visible.key === col.key))
  const canExport = exportEnabled && !loading && !error && sorted.length > 0
  const finishExport = (phone) => {
    setExportError('')
    try {
      exportRowsToCsv({ columns: exportColumns, rows: sorted, fileName: exportFileName })
      setPhoneModalOpen(false)
      void recordExportLead({ phone, page: window.location.pathname, fileName: exportFileName }).catch(() => {})
    } catch {
      setExportError('ساخت فایل انجام نشد. دوباره تلاش کنید.')
      setPhoneModalOpen(false)
    }
  }
  const handleExport = () => {
    if (!canExport) return
    const savedPhone = getSavedExportPhone()
    if (savedPhone) finishExport(savedPhone)
    else setPhoneModalOpen(true)
  }
  const handlePngExport = async () => {
    if (!canExport || pngBusy) return
    setPngBusy(true)
    try {
      const nameColumn = allColumns.find((column) => column.key === 'name')
      const sizeColumn = allColumns.find((column) => ['size', 'aum'].includes(column.key))
      const returnColumn = allColumns.find((column) => ['return', 'rangeReturn'].includes(column.key) || /بازدهی/.test(String(column.label || '')))
      const oneDecimalPercent = (value) => Number.isFinite(Number(value))
        ? `${Number(value).toLocaleString('fa-IR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}٪`
        : null
      const defaultPngColumns = [
        { key: '__rank', label: 'رتبه', exportValue: (row, index) => getRankNum(row, index) },
        { key: 'name', label: 'نام صندوق', exportValue: (row, index) => nameColumn?.exportValue?.(row, index) ?? row.name ?? row.fundName },
        {
          key: 'aum',
          label: 'دارایی تحت مدیریت (میلیارد تومان)',
          exportValue: (row, index) => {
            const rial = Number(row.sizeRial ?? row.aum)
            if (Number.isFinite(rial) && rial > 0) return Math.round(rial / 1e10)
            return sizeColumn?.exportValue?.(row, index)
          },
        },
        {
          key: 'return',
          label: 'بازدهی (درصد)',
          exportValue: (row, index) => oneDecimalPercent(
            row.rangeReturn ?? (returnColumn?.key === 'value' ? row.value : returnColumn?.exportValue?.(row, index))
          ),
        },
      ]
      await exportRowsToPng({
        columns: pngColumns || defaultPngColumns,
        rows: sorted,
        fileName: exportFileName,
        title: pngTitle,
        subtitle: pngSubtitle,
      })
    } finally {
      setPngBusy(false)
    }
  }
  const primaryMobileColumn = visibleColumns.find((col) => col.key !== '__rank' && col.align === 'start') ||
    visibleColumns.find((col) => col.key !== '__rank')
  const rankMobileColumn = visibleColumns.find((col) => col.key === '__rank')
  const mobileDetailColumns = visibleColumns.filter((col) =>
    col.key !== '__rank' && col.key !== primaryMobileColumn?.key
  )

  return (
    <div className="overflow-visible rounded-lg border border-neon-cyan/10 bg-surface/40 backdrop-blur-sm" data-fund-table-fit={containTable ? '' : undefined}>
      {containTable && <style>{`
        [data-fund-table-fit] table {table-layout:fixed;width:100%;max-width:100%}
        [data-fund-table-fit] table :is(th,td) {width:auto;min-width:0;white-space:normal;overflow-wrap:anywhere}
        [data-fund-table-fit] table :is(th,td) :is(div,span,a,button) {min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}
        [data-fund-table-fit] table th button {gap:2px}
        [data-fund-table-fit] table th button svg {width:11px;height:11px;max-width:100%;flex-shrink:1}
        [data-fund-table-fit] article :is(dt,dd),[data-fund-table-fit] article .mobile-card-value :is(div,span,a) {min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}
        @media (min-width:768px) and (max-width:1150px) {
          [data-fund-table-fit] table :is(th,td) {padding-left:3px;padding-right:3px}
          [data-fund-table-fit] table th {font-size:11px}
          [data-fund-table-fit] table td:not([data-fund-col="name"]) :is(span,a) {font-size:12px}
        }
      `}</style>}
      <PhoneCaptureModal
        open={phoneModalOpen}
        busy={false}
        onClose={() => setPhoneModalOpen(false)}
        onSubmit={(phone) => finishExport(saveExportPhone(phone))}
      />
      {(exportEnabled || searchable || customizerEnabled) && (
        <div className="relative flex flex-col gap-2 border-b border-neon-cyan/10 px-2 py-2 sm:flex-row sm:items-center sm:justify-between sm:px-3" dir="ltr">
          <div className="flex flex-wrap items-center gap-2" dir="rtl">
            {exportEnabled && (
              <>
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={!canExport}
                  className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-neon-green/30 bg-neon-green/10 px-3 text-xs font-dana text-neon-green transition-colors hover:border-neon-green/60 hover:bg-neon-green/15 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-text-muted/50"
                  style={{ fontWeight: 700 }}
                  title="خروجی اکسل"
                >
                  <Download size={15} aria-hidden="true" />
                  <span><span className="sm:hidden">اکسل</span><span className="hidden sm:inline">خروجی اکسل</span></span>
                </button>
                <button
                  type="button"
                  onClick={handlePngExport}
                  disabled={!canExport || pngBusy}
                  className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-neon-cyan/30 bg-neon-cyan/10 px-3 text-xs font-dana text-neon-cyan transition-all hover:border-neon-cyan/60 hover:bg-neon-cyan/15 hover:shadow-[0_0_18px_rgba(0,212,255,.12)] disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-text-muted/50"
                  style={{ fontWeight: 700 }}
                  title="خروجی PNG از ۱۰ رتبه اول"
                >
                  <FileImage size={15} className={pngBusy ? 'animate-pulse' : ''} aria-hidden="true" />
                  <span><span className="sm:hidden">PNG ده رتبه</span><span className="hidden sm:inline">خروجی PNG <small className="opacity-65">(۱۰ تای اول)</small></span></span>
                </button>
              </>
            )}
            {customizerEnabled && (
              <button
                type="button"
                onClick={() => {
                  markTutorialSeen()
                  setCustomizerOpen((open) => !open)
                }}
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 transition-all ${
                  customizerOpen
                    ? 'border-neon-cyan/60 bg-neon-cyan/15 text-neon-cyan shadow-[0_0_18px_rgba(0,212,255,0.18)]'
                    : 'border-neon-cyan/20 bg-space/45 text-text-muted hover:border-neon-cyan/50 hover:text-neon-cyan'
                }`}
                title="شخصی‌سازی ستون‌ها"
                aria-label="شخصی‌سازی ستون‌ها"
              >
                <Columns3 size={17} aria-hidden="true" />
                <span className="text-[0.68rem] sm:hidden">ستون‌ها</span>
              </button>
            )}
          </div>
          {searchable && (
            <label className="relative flex-1 sm:max-w-xs" dir="rtl">
              <Search size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-muted/70" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={searchPlaceholder || 'جست‌وجو در جدول'}
                placeholder={searchPlaceholder}
                className="h-10 w-full rounded-lg border border-neon-cyan/15 bg-space/45 py-2 pr-8 pl-3 text-sm font-dana text-text-primary outline-none transition-colors placeholder:text-text-muted/60 focus:border-neon-cyan/50 sm:h-auto sm:text-xs"
                style={{ fontWeight: 600 }}
              />
            </label>
          )}
          {customizerEnabled && customizerOpen && (
            <div
              className="absolute left-3 top-12 z-30 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-neon-cyan/20 bg-[#08111f]/95 shadow-2xl shadow-black/40 backdrop-blur-xl"
              dir="rtl"
            >
              <div className="flex items-center justify-between border-b border-neon-cyan/10 px-3 py-2">
                <div>
                  <p className="text-xs font-dana text-text-primary" style={{ fontWeight: 900 }}>شخصی‌سازی جدول</p>
                  <p className="mt-0.5 text-[0.62rem] font-dana text-text-muted/70" style={{ fontWeight: 600 }}>ستون‌ها را بکش، مخفی کن، یا برگردان.</p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={resetColumns}
                    className="grid h-7 w-7 place-items-center rounded-md text-text-muted transition-colors hover:bg-white/5 hover:text-neon-cyan"
                    title="بازنشانی"
                    aria-label="بازنشانی ستون‌ها"
                  >
                    <RotateCcw size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomizerOpen(false)}
                    className="grid h-7 w-7 place-items-center rounded-md text-text-muted transition-colors hover:bg-white/5 hover:text-neon-pink"
                    title="بستن"
                    aria-label="بستن"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
              <div className="max-h-80 space-y-1 overflow-y-auto p-2">
                {customizerItems.map((item) => (
                  <div
                    key={item.key}
                    draggable
                    onDragStart={() => setDraggedKey(item.key)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={() => {
                      moveColumn(draggedKey, item.key)
                      setDraggedKey(null)
                    }}
                    onDragEnd={() => setDraggedKey(null)}
                    className={`flex items-center gap-2 rounded-lg border px-2 py-2 transition-all ${
                      item.visible
                        ? 'border-white/10 bg-white/[0.035] text-text-primary'
                        : 'border-white/5 bg-white/[0.015] text-text-muted/45'
                    } ${draggedKey === item.key ? 'scale-[0.99] border-neon-cyan/50 opacity-70' : ''}`}
                  >
                    <GripVertical size={15} className="shrink-0 cursor-grab text-text-muted/60" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => toggleColumn(item.key)}
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-md transition-colors ${
                        item.visible ? 'text-neon-cyan hover:bg-neon-cyan/10' : 'text-text-muted/45 hover:bg-white/5 hover:text-text-muted'
                      }`}
                      title={item.visible ? 'مخفی کردن ستون' : 'نمایش ستون'}
                      aria-label={`${item.visible ? 'مخفی کردن' : 'نمایش'} ستون ${item.label || item.key}`}
                    >
                      {item.visible ? <Eye size={15} /> : <EyeOff size={15} />}
                    </button>
                    <span className="min-w-0 flex-1 truncate text-xs font-dana" style={{ fontWeight: 700 }}>{item.column.label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {customizerEnabled && tutorialOpen && !customizerOpen && (
            <div
              className="table-customizer-tip absolute left-2 top-14 z-40 hidden w-[min(23rem,calc(100vw-1.5rem))] sm:left-3 sm:block"
              dir="rtl"
            >
              <div className="relative overflow-visible rounded-2xl border border-neon-cyan/35 bg-[linear-gradient(145deg,rgba(8,20,36,.98),rgba(10,16,32,.98))] px-4 py-4 text-right shadow-[0_20px_60px_rgba(0,0,0,.55),0_0_32px_rgba(0,212,255,.1)] backdrop-blur-xl">
                <span className="absolute -top-2 left-3 h-4 w-4 rotate-45 border-l border-t border-neon-cyan/35 bg-[#091426]" />
                <span className="absolute inset-y-3 right-0 w-0.5 rounded-full bg-gradient-to-b from-neon-cyan via-violet-400 to-neon-green" />
                <button
                  type="button"
                  onClick={markTutorialSeen}
                  className="absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-md text-text-muted transition-colors hover:bg-white/5 hover:text-neon-pink"
                  title="بستن"
                  aria-label="بستن راهنما"
                >
                  <X size={13} />
                </button>
                <div className="flex items-center gap-2 pl-7">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-neon-cyan/10 text-neon-cyan ring-1 ring-neon-cyan/20"><Columns3 size={17} /></span>
                  <p className="text-sm font-dana text-white" style={{ fontWeight: 900 }}>جدولت رو به سلیقه خودت بچین</p>
                </div>
                <p className="mt-2 text-xs font-dana leading-5 text-[#a9b8ca]" style={{ fontWeight: 650 }}>
                  با دکمه «تنظیم جدول» می‌تونی ستون‌ها رو نمایش بدی، مخفی کنی یا ترتیبشون رو عوض کنی.
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5 text-[0.62rem] font-dana text-text-muted">
                  <span className="rounded-full border border-white/10 bg-white/[.04] px-2 py-1">جابجایی ستون‌ها</span>
                  <span className="rounded-full border border-white/10 bg-white/[.04] px-2 py-1">نمایش و مخفی‌کردن</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      {exportError && <p role="alert" className="p-3 text-sm text-rose-300">{exportError}</p>}
      <div className="md:hidden">
        {visibleColumns.some((col) => col.sortVal) && !loading && <div className="flex flex-wrap gap-2 p-3">
          <select aria-label="مرتب‌سازی بر اساس" value={activeSortKey || ''} className="rounded border border-white/15 bg-surface p-2 text-sm text-white" onChange={(event) => { setSortKey(event.target.value || null); if (containTable) setSortDir(defaultSortDir) }}>
            <option value="">ترتیب پیش‌فرض</option>
            {visibleColumns.filter((col) => col.sortVal).map((col) => <option key={col.key} value={col.key}>{col.label}</option>)}
          </select>
          {activeSortKey && <button type="button" className="rounded border border-white/15 px-3 text-xs" onClick={() => { setSortKey(activeSortKey); setSortDir(activeSortDir === 'asc' ? 'desc' : 'asc') }}>{activeSortDir === 'asc' ? 'صعودی' : 'نزولی'}</button>}
        </div>}
        {loading ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-lg border border-white/5 bg-white/[0.025] p-3">
                <div className="mb-3 h-4 w-2/3 rounded bg-white/5 animate-pulse" />
                <div className="grid grid-cols-2 gap-2">
                  {Array.from({ length: 4 }).map((__, j) => (
                    <div key={j} className="h-10 rounded bg-white/5 animate-pulse" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="px-4 py-12 text-center">
            <p className="mb-2 text-sm font-dana text-neon-pink" style={{ fontWeight: 600 }}>{error}</p>
            {onRetry && (
              <button onClick={onRetry} className="text-sm font-dana text-neon-cyan hover:text-white" style={{ fontWeight: 600 }}>
                تلاش دوباره
              </button>
            )}
          </div>
        ) : sorted.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm font-dana text-text-muted" style={{ fontWeight: 600 }}>
            {query.trim() ? 'نتیجه‌ای برای جستجو پیدا نشد.' : emptyText || 'صندوقی یافت نشد.'}
          </div>
        ) : (
          <div className="space-y-2 p-2">
            {sorted.map((row, i) => (
              <article
                key={rowKey(row, i)}
                onClick={(event) => openFundRow(row, event)}
                onKeyDown={(event) => {
                  if (isFundRow(row) && (event.key === 'Enter' || event.key === ' ')) openFundRow(row, event)
                }}
                role={isFundRow(row) ? 'link' : undefined}
                tabIndex={isFundRow(row) ? 0 : undefined}
                className={`rounded-lg border border-neon-cyan/10 bg-[#07101d]/75 p-3 shadow-lg shadow-black/10 ${isFundRow(row) ? 'cursor-pointer' : ''}`}
                style={getRowStyle(row)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 text-right">
                    {primaryMobileColumn ? (
                      <div className="mobile-card-value text-sm text-text-primary" style={{ fontWeight: 900 }}>
                        {primaryMobileColumn.render(row, i)}
                      </div>
                    ) : null}
                  </div>
                  {rankMobileColumn && (
                    <div className="shrink-0 rounded-lg border border-white/10 bg-white/[0.035] px-2 py-1">
                      {rankMobileColumn.render(row, i)}
                    </div>
                  )}
                </div>
                {mobileDetailColumns.length > 0 && (
                  <dl className="mt-3 grid grid-cols-2 gap-2">
                    {mobileDetailColumns.map((col) => (
                      <div key={col.key} className="min-w-0 rounded-lg border border-white/5 bg-white/[0.025] px-2 py-2">
                        <dt className="truncate text-[0.62rem] font-dana text-text-muted/70" style={{ fontWeight: 600 }}>{col.label}</dt>
                        <dd className="mobile-card-value mt-1 min-w-0 text-sm text-text-primary" style={{ fontWeight: 800 }}>
                          {col.render(row, i)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
      <div className="hidden md:block" style={containTable ? {minWidth:0,maxWidth:'100%'} : undefined}>
        <table className="w-full table-auto border-collapse">
          {containTable && <colgroup>{visibleColumns.map((col) => {
            const hasName = visibleColumns.length > 2 && visibleColumns.some((c)=>c.key==='name')
            const width = visibleColumns.length > 2 && col.key==='__rank' ? '4%' : hasName && col.key==='name' ? '25%' : undefined
            return <col key={col.key} style={width ? {width} : undefined} />
          })}</colgroup>}
          <thead>
            <tr
              className="text-xs font-dana text-text-muted"
              style={{ background: 'linear-gradient(135deg, rgba(0,212,255,0.05), rgba(124,58,237,0.05))' }}
            >
              {visibleColumns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={col.sortVal && activeSortKey === col.key ? (activeSortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={`px-2 py-3.5 font-normal ${col.key === 'name' ? 'w-px whitespace-nowrap' : 'whitespace-normal leading-5'} ${
                    col.align === 'start' ? 'text-right' : 'text-center'
                  } ${col.sortVal ? 'cursor-pointer hover:text-neon-cyan transition-colors select-none' : ''} ${
                    col.thClass || ''
                  }`}
                  style={{ fontWeight: 600 }}
                >
                  {containTable && col.sortVal ? <button type="button"
                    aria-label={`مرتب‌سازی بر اساس ${col.label}`} onClick={() => toggleSort(col)}
                    className="inline-flex w-full items-center justify-center gap-1 text-inherit focus-visible:outline">
                      <ColumnHeaderLabel column={col} />
                      <span className="rounded px-1 text-neon-cyan">{activeSortKey === col.key && activeSortDir === 'asc' ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}</span>
                  </button> : <span className="inline-flex items-center gap-1">
                    <ColumnHeaderLabel column={col} />
                    {col.sortVal && <button type="button" aria-label={`مرتب‌سازی بر اساس ${col.label}`} onClick={() => toggleSort(col)} className="rounded px-1 text-neon-cyan focus-visible:outline">
                      {sortKey === col.key && sortDir === 'asc' ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
                    </button>}
                  </span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={i} className="border-t border-neon-cyan/5">
                  {visibleColumns.map((col) => (
                    <td key={col.key} className="py-4 px-3">
                      <div className="h-3.5 w-full max-w-[90px] mx-auto rounded bg-white/5 animate-pulse" />
                    </td>
                  ))}
                </tr>
              ))
            ) : error ? (
              <tr>
                <td colSpan={visibleColumns.length} className="py-16 text-center">
                  <p className="text-neon-pink text-sm font-dana mb-2" style={{ fontWeight: 600 }}>{error}</p>
                  {onRetry && (
                    <button onClick={onRetry} className="text-neon-cyan text-sm font-dana cursor-pointer hover:text-white" style={{ fontWeight: 600 }}>
                      تلاش دوباره
                    </button>
                  )}
                </td>
              </tr>
            ) : sorted.length === 0 ? (
              <tr>
                <td colSpan={visibleColumns.length} className="py-16 text-center text-text-muted text-sm font-dana" style={{ fontWeight: 600 }}>
                  {query.trim() ? 'نتیجه‌ای برای جستجو پیدا نشد.' : emptyText || 'صندوقی یافت نشد.'}
                </td>
              </tr>
            ) : (
              sorted.map((row, i) => (
                <tr
                  key={rowKey(row, i)}
                  onClick={(event) => openFundRow(row, event)}
                  className={`border-t border-neon-cyan/5 hover:bg-neon-cyan/5 transition-colors duration-150 ${isFundRow(row) ? 'cursor-pointer' : ''}`}
                  style={getRowStyle(row)}
                >
                  {visibleColumns.map((col) => (
                    <td
                      key={col.key}
                      data-fund-col={col.key}
                      className={`px-2 py-4 ${col.key === 'name' ? 'w-px whitespace-nowrap' : ''} ${col.align === 'start' ? 'text-right' : 'text-center'} ${col.tdClass || ''}`}
                    >
                      {col.render(row, i)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── Shared cell renderers ────────────────────────────────────────────────────
function RankCell({ rank, medal }) {
  if (rank == null) return <span className="text-text-muted/40 text-xs">—</span>
  if (medal) {
    return (
      <div className="flex flex-col items-center gap-0.5">
        <span className="text-lg leading-none">{medal.icon}</span>
        <span
          className="text-[0.6rem] font-dana tabular-nums"
          style={{ fontWeight: 700, color: medal.color, textShadow: `0 0 8px ${medal.shadow}` }}
        >
          {rank}
        </span>
      </div>
    )
  }
  return (
    <span className="text-text-muted/60 text-xs font-dana tabular-nums" style={{ fontWeight: 600 }}>
      {Number(rank).toLocaleString('fa-IR')}
    </span>
  )
}

export function ScorePill({ score, max = 100 }) {
  if (score === null || score === undefined || score === '' || !Number.isFinite(Number(score))) {
    return <span className="text-text-muted/40 text-xs">—</span>
  }
  const ratio = max > 0 ? (Number(score) / max) * 100 : Number(score)
  const color = ratio >= 80 ? '#00FF9D' : ratio >= 60 ? '#00D4FF' : ratio >= 40 ? '#FBBF24' : '#FF3B6B'
  return (
    <span
      className="inline-flex h-8 min-w-14 items-center justify-center rounded-lg px-2 text-sm font-dana tabular-nums whitespace-nowrap"
      style={{
        fontWeight: 900,
        color,
        background: `${color}15`,
        border: `1px solid ${color}40`,
        boxShadow: `0 0 12px ${color}25`,
      }}
    >
      {Number(score).toLocaleString('fa-IR', { maximumFractionDigits: 1 })}
    </span>
  )
}

export function RiskMeter({ value }) {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
    return <span className="text-text-muted/40 text-xs">—</span>
  }
  const color = value >= 66 ? '#FF3B6B' : value >= 33 ? '#FBBF24' : '#00FF9D'
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-xs font-dana tabular-nums" style={{ fontWeight: 700, color }}>
        {Number(value).toLocaleString('fa-IR')}
      </span>
      <div className="w-16 h-1.5 rounded-full bg-white/8 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${value}%`, background: color, boxShadow: `0 0 6px ${color}80` }} />
      </div>
    </div>
  )
}

export function SiteLink({ url }) {
  const href = normalizeFundWebsiteUrl(url)
  if (!href) return <span className="text-text-muted/40 text-xs">—</span>
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-text-muted hover:text-neon-cyan hover:bg-neon-cyan/10 transition-colors duration-150 cursor-pointer"
      aria-label="سایت صندوق"
      title={url}
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
          d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
      </svg>
    </a>
  )
}
