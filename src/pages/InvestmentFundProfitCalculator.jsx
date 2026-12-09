import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Calculator, Check, Search, TrendingUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { faNum, fetchFundCompare, todayISO, toJalali } from '../lib/fipiran'

const normalizeSearch = (value) => value.normalize('NFKC').replace(/ك/g, 'ک').replace(/[يى]/g, 'ی').toLocaleLowerCase('fa').trim()
const numeric = (value) => Math.max(0, Number(value) || 0)
const money = (value) => `${faNum(Math.round(value))} تومان`
const pct = (value) => `${faNum(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}٪`
const amountCaption = (value) => {
  const amount = numeric(value)
  if (amount >= 1_000_000_000) return `${faNum(amount / 1_000_000_000, { maximumFractionDigits: 1 })} میلیارد تومان`
  if (amount >= 1_000_000) return `${faNum(amount / 1_000_000, { maximumFractionDigits: 1 })} میلیون تومان`
  return money(amount)
}

const amountDigits = (text) => text.replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 1776))
  .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 1632)).replace(/[^0-9]/g, '')
const formatAmount = (value) => value.replace(/\B(?=(\d{3})+(?!\d))/g, '٬')
  .replace(/[0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[digit])

function AmountInput({ value, onChange, ...props }) {
  const inputRef = useRef(null)
  const nextCaret = useRef(null)
  useLayoutEffect(() => {
    if (nextCaret.current === null) return
    inputRef.current.setSelectionRange(nextCaret.current, nextCaret.current)
    nextCaret.current = null
  }, [value])

  return <input {...props} ref={inputRef} type="text" inputMode="numeric" value={formatAmount(value)}
    onChange={(event) => {
      const input = event.currentTarget
      const digits = (/[-−]/.test(input.value) ? '-' : '') + amountDigits(input.value)
      const before = amountDigits(input.value.slice(0, input.selectionStart)).length + (digits.startsWith('-') && input.selectionStart > 0 ? 1 : 0)
      const formatted = formatAmount(digits)
      let caret = 0
      for (let seen = 0; caret < formatted.length && seen < before; caret++) {
        if (formatted[caret] !== '٬') seen++
      }
      if (digits === value) {
        input.value = formatted
        input.setSelectionRange(caret, caret)
        return
      }
      nextCaret.current = caret
      onChange(digits)
    }} />
}

function NumberField({ index, label, value, onChange, suffix, step, caption, grouped = false }) {
  const inputProps = {
    'aria-label': `${index} ${label} ${suffix}`,
    className: 'min-w-0 flex-1 bg-transparent px-4 text-left text-base text-white outline-none',
    dir: 'ltr',
  }
  return <label className="block">
    <span className="mb-2 flex items-center gap-2 text-xs text-slate-200" style={{ fontWeight: 850 }}><b className="grid h-5 w-5 place-items-center rounded-full bg-cyan-300/15 text-[0.65rem] text-cyan-200">{index}</b>{label}</span>
    <span className="flex h-14 items-center overflow-hidden rounded-xl border border-white/10 bg-[#080d16] focus-within:border-cyan-300/60 focus-within:ring-2 focus-within:ring-cyan-300/10">{grouped
      ? <AmountInput {...inputProps} value={value} onChange={onChange} />
      : <input {...inputProps} type="number" step={step} value={value} onChange={(event) => onChange(event.target.value)} />}<span className="border-r border-white/10 px-3 text-xs text-slate-400">{suffix}</span></span>
    {caption && <small className="mt-1.5 block text-[0.67rem] text-cyan-100/70">{caption}</small>}
  </label>
}

function QuickChoices({ items, value, onChange }) {
  return <div className="mt-2 flex flex-wrap gap-1.5">{items.map((item) => <button key={item.value} type="button" onClick={() => onChange(String(item.value))} className={`rounded-lg border px-2.5 py-1.5 text-[0.65rem] transition ${Number(value) === item.value ? 'border-cyan-300/40 bg-cyan-300/10 text-cyan-100' : 'border-white/[0.07] text-slate-400 hover:border-white/20 hover:text-white'}`}>{item.label}</button>)}</div>
}

function ResultCard({ label, value }) {
  return <div className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4"><p className="text-[0.68rem] text-slate-400">{label}</p><p className="mt-2 text-lg text-cyan-100 sm:text-xl" style={{ fontWeight: 950 }}>{value}</p></div>
}

export default function InvestmentFundProfitCalculator() {
  const [amount, setAmount] = useState('100000000')
  const [months, setMonths] = useState('12')
  const [annualRate, setAnnualRate] = useState('35')
  const [rateSource, setRateSource] = useState('manual')
  const [method, setMethod] = useState('compound')
  const [query, setQuery] = useState('')
  const [selectedFund, setSelectedFund] = useState(null)
  const [funds, setFunds] = useState([])
  const [dataDate, setDataDate] = useState(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    fetchFundCompare(todayISO()).then((payload) => {
      if (!active) return
      setFunds((payload.funds || []).filter((fund) => fund.oneYearReturn !== null && fund.oneYearReturn !== '' && Number.isFinite(Number(fund.oneYearReturn))))
      setDataDate(payload.date || null)
    }).catch(() => { if (active) setError('دریافت بازده صندوق‌ها موقتاً انجام نشد؛ می‌توانید با نرخ دلخواه محاسبه کنید.') })
    return () => { active = false }
  }, [])

  const matches = useMemo(() => {
    const normalized = normalizeSearch(query)
    const source = normalized ? funds.filter((fund) => normalizeSearch(`${fund.name} ${fund.symbol || ''} ${fund.manager || ''}`).includes(normalized)) : funds
    return source.slice(0, 8)
  }, [funds, query])

  const effectiveRate = rateSource === 'fund' ? Number(selectedFund?.oneYearReturn) : annualRate === '' ? NaN : Number(annualRate)
  const principal = amount === '' ? NaN : Number(amount)
  const term = months === '' ? NaN : Number(months)
  const inputError = !Number.isSafeInteger(principal) || principal <= 0
    ? 'مبلغ باید عدد صحیح مثبت و در محدودهٔ قابل محاسبه باشد.'
    : !Number.isInteger(term) || term < 1 || term > 600
      ? 'مدت باید عدد صحیح بین ۱ تا ۶۰۰ ماه باشد.'
      : (rateSource === 'manual' || selectedFund) && (!Number.isFinite(effectiveRate) || effectiveRate < -100)
        ? 'نرخ سالانه باید عددی برابر یا بیشتر از منفی ۱۰۰ درصد باشد.'
        : null
  const result = useMemo(() => {
    if (inputError || !Number.isFinite(effectiveRate)) return null
    const rate = effectiveRate / 100
    const years = term / 12
    const factor = method === 'compound' ? (1 + rate) ** years : Math.max(0, 1 + rate * years)
    const finalValue = principal * factor
    if (!Number.isSafeInteger(Math.round(finalValue))) return null
    return { finalValue, profit: finalValue - principal, periodReturn: (factor - 1) * 100, annualRate: effectiveRate }
  }, [inputError, principal, effectiveRate, method, term])
  const resultError = inputError || (!result && Number.isFinite(effectiveRate) ? 'نتیجه از محدودهٔ دقت محاسبه بزرگ‌تر است؛ مبلغ یا مدت را کمتر کنید.' : null)

  const chooseFund = (fund) => {
    setSelectedFund(fund)
    setQuery(fund.symbol ? `${fund.symbol} — ${fund.name}` : fund.name)
    setOpen(false)
  }

  return <main className="min-h-screen px-3 pb-20 pt-20 text-white sm:px-6 sm:pt-24" dir="rtl"><div className="mx-auto max-w-6xl">
    <header className="px-2 py-7 sm:px-0 sm:py-10"><div className="inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-300/[0.07] px-3 py-1.5 text-xs text-cyan-200"><Calculator size={15} /> محاسبه رایگان و فوری</div><h1 className="mt-4 text-3xl leading-[1.45] sm:text-5xl" style={{ fontWeight: 950 }}>محاسبه آنلاین سود صندوق سرمایه گذاری</h1><p className="mt-3 max-w-3xl text-sm leading-7 text-slate-300 sm:text-base">مبلغ، مدت و نرخ سود را وارد کنید؛ نتیجه همان لحظه نمایش داده می‌شود. اگر نرخ را نمی‌دانید، صندوق موردنظرتان را جست‌وجو کنید.</p></header>

    <section className="grid overflow-hidden rounded-3xl border border-white/[0.09] bg-[#0c131d] shadow-[0_30px_90px_rgba(0,0,0,.25)] lg:grid-cols-[1.05fr_.95fr]">
      {result && <div className="m-4 mb-0 rounded-2xl border border-emerald-300/20 bg-emerald-300/[0.07] p-4 lg:hidden"><p className="text-[0.68rem] text-emerald-100/70">نتیجه فوری با ورودی‌های فعلی</p><div className="mt-1 flex items-end justify-between gap-3"><div><b className="text-xl text-emerald-300">{money(result.profit)}</b><small className="mt-1 block text-[0.62rem] text-slate-400">سود {faNum(numeric(months))} ماه</small></div><div className="text-left"><b className="text-sm text-white">{money(result.finalValue)}</b><small className="mt-1 block text-[0.62rem] text-slate-500">مبلغ نهایی</small></div></div></div>}
      <div className="p-4 sm:p-7 lg:border-l lg:border-white/[0.08]">
        <div className="flex items-center justify-between gap-3"><div><p className="text-[0.68rem] text-cyan-200">فقط سه ورودی</p><h2 className="mt-1 text-xl" style={{ fontWeight: 950 }}>اطلاعات محاسبه</h2></div><span className="hidden text-[0.68rem] text-slate-500 sm:block">نتیجه خودکار محاسبه می‌شود</span></div>
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <div><NumberField index="۱" label="چقدر سرمایه‌گذاری می‌کنید؟" value={amount} onChange={setAmount} suffix="تومان" grouped caption={amountCaption(amount)} /><QuickChoices value={amount} onChange={setAmount} items={[{ value: 10_000_000, label: '۱۰ میلیون' }, { value: 50_000_000, label: '۵۰ میلیون' }, { value: 100_000_000, label: '۱۰۰ میلیون' }, { value: 500_000_000, label: '۵۰۰ میلیون' }]} /></div>
          <div><NumberField index="۲" label="برای چند ماه؟" value={months} onChange={setMonths} suffix="ماه" step="1" /><QuickChoices value={months} onChange={setMonths} items={[{ value: 1, label: '۱ ماه' }, { value: 3, label: '۳ ماه' }, { value: 6, label: '۶ ماه' }, { value: 12, label: '۱ سال' }, { value: 24, label: '۲ سال' }]} /></div>
        </div>
        <div className="mt-6"><span className="mb-2 flex items-center gap-2 text-xs text-slate-200" style={{ fontWeight: 850 }}><b className="grid h-5 w-5 place-items-center rounded-full bg-cyan-300/15 text-[0.65rem] text-cyan-200">۳</b>نرخ سود را چطور وارد می‌کنید؟</span><div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#080d16] p-1"><button type="button" onClick={() => setRateSource('manual')} className={`rounded-lg px-2 py-3 text-xs transition ${rateSource === 'manual' ? 'bg-cyan-300 text-[#061019]' : 'text-slate-400 hover:text-white'}`} style={{ fontWeight: 900 }}>نرخ دلخواه</button><button type="button" onClick={() => setRateSource('fund')} className={`rounded-lg px-2 py-3 text-xs transition ${rateSource === 'fund' ? 'bg-cyan-300 text-[#061019]' : 'text-slate-400 hover:text-white'}`} style={{ fontWeight: 900 }}>انتخاب صندوق واقعی</button></div></div>
        {rateSource === 'manual' ? <div className="mt-4 max-w-sm"><NumberField index="٪" label="نرخ سود سالانه" value={annualRate} onChange={setAnnualRate} suffix="درصد" step="0.1" caption="مثلاً برای نرخ ۳۵ درصد، عدد ۳۵ را وارد کنید." /><QuickChoices value={annualRate} onChange={setAnnualRate} items={[{ value: 25, label: '۲۵٪' }, { value: 30, label: '۳۰٪' }, { value: 35, label: '۳۵٪' }, { value: 40, label: '۴۰٪' }]} /></div> : <div className="relative mt-4"><label className="block"><span className="mb-2 block text-xs text-slate-300">نام یا نماد صندوق</span><span className="flex h-14 items-center rounded-xl border border-white/10 bg-[#080d16] px-3 focus-within:border-cyan-300/50"><Search size={17} className="ml-2 text-slate-500" /><input value={query} onFocus={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setSelectedFund(null); setOpen(true) }} placeholder="مثلاً آفاق، یاقوت یا عیار…" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-600" /></span></label>{open && <div className="absolute z-20 mt-2 max-h-72 w-full overflow-auto rounded-2xl border border-white/10 bg-[#0a101a] p-1.5 shadow-2xl">{!funds.length && !error && <p className="px-3 py-4 text-xs text-slate-500">در حال دریافت صندوق‌ها…</p>}{error && <p className="px-3 py-4 text-xs text-rose-300">{error}</p>}{!!funds.length && !matches.length && <p className="px-3 py-4 text-xs text-slate-500">صندوقی پیدا نشد.</p>}{matches.map((fund) => <button key={fund.fundKey || fund.id} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => chooseFund(fund)} className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-right hover:bg-white/[0.06]"><span className="min-w-0"><b className="block truncate text-xs text-white">{fund.symbol || fund.name}</b><small className="mt-1 block truncate text-[0.62rem] text-slate-500">{fund.name}</small></span><span className="mr-3 shrink-0 text-xs text-cyan-200">بازده سالانه {pct(fund.oneYearReturn)}</span></button>)}</div>}</div>}
        <div className="mt-6"><span className="mb-2 block text-xs text-slate-300">نحوه محاسبه</span><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setMethod('compound')} className={`rounded-xl border p-3 text-right transition ${method === 'compound' ? 'border-emerald-300/35 bg-emerald-300/[0.08]' : 'border-white/[0.08] hover:border-white/20'}`}><b className={method === 'compound' ? 'text-emerald-200' : 'text-slate-200'}>{method === 'compound' && <Check size={14} className="ml-1 inline" />}مرکب</b><small className="mt-1 block text-[0.62rem] leading-5 text-slate-500">سود دوباره سرمایه‌گذاری می‌شود</small></button><button type="button" onClick={() => setMethod('bank')} className={`rounded-xl border p-3 text-right transition ${method === 'bank' ? 'border-cyan-300/35 bg-cyan-300/[0.07]' : 'border-white/[0.08] hover:border-white/20'}`}><b className={method === 'bank' ? 'text-cyan-200' : 'text-slate-200'}>{method === 'bank' && <Check size={14} className="ml-1 inline" />}ساده / بانکی</b><small className="mt-1 block text-[0.62rem] leading-5 text-slate-500">بدون محاسبه سود روی سود</small></button></div></div>
      </div>
      <div className="border-t border-white/[0.08] bg-[radial-gradient(circle_at_50%_0%,rgba(16,185,129,.10),transparent_45%)] p-4 sm:p-7 lg:border-t-0"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-300/10 text-emerald-200"><TrendingUp size={21} /></span><div><p className="text-xs text-slate-400">نتیجه محاسبه</p><h2 className="mt-1 text-xl" style={{ fontWeight: 950 }}>{rateSource === 'fund' ? (selectedFund ? selectedFund.symbol || selectedFund.name : 'صندوق را انتخاب کنید') : `با نرخ سالانه ${faNum(effectiveRate)}٪`}</h2></div></div>{resultError ? <p role="alert" className="mt-6 text-sm text-rose-300">{resultError}</p> : result ? <><div className="mt-6 rounded-2xl border border-emerald-300/20 bg-emerald-300/[0.07] p-5"><p className="text-xs text-emerald-100/70">سود شما پس از {faNum(numeric(months))} ماه</p><p className="mt-2 text-2xl text-emerald-300 sm:text-3xl" style={{ fontWeight: 950 }}>{money(result.profit)}</p><p className="mt-3 text-xs leading-6 text-slate-300">یعنی سرمایه {amountCaption(amount)} شما به حدود <b className="text-white">{money(result.finalValue)}</b> می‌رسد.</p></div><div className="mt-3 grid grid-cols-2 gap-3"><ResultCard label="بازده دوره" value={pct(result.periodReturn)} /><ResultCard label="نرخ سالانه مبنا" value={pct(result.annualRate)} /></div><div className="mt-4 rounded-xl border border-white/[0.07] bg-black/15 p-3 text-[0.68rem] leading-6 text-slate-400">محاسبه با روش <b className="text-slate-200">{method === 'compound' ? 'مرکب؛ با سرمایه‌گذاری مجدد سود' : 'ساده؛ بدون سود روی سود'}</b>{rateSource === 'fund' && dataDate ? ` و بازده ثبت‌شده در ${toJalali(dataDate)}` : ''} انجام شده است.</div></> : <div className="mt-6 grid min-h-64 place-items-center rounded-2xl border border-dashed border-cyan-300/15 bg-black/15 px-6 text-center"><div><Search size={25} className="mx-auto text-cyan-200/70" /><p className="mt-3 text-sm text-slate-300">نام صندوق را در کادر سمت راست جست‌وجو و از فهرست انتخاب کنید.</p><button type="button" onClick={() => setRateSource('manual')} className="mt-4 rounded-xl bg-cyan-300 px-4 py-2.5 text-xs text-[#061019]" style={{ fontWeight: 900 }}>یا با نرخ دلخواه حساب کنید</button></div></div>}<p className="mt-4 text-[0.65rem] leading-5 text-slate-500">این عدد برآورد است. بازده گذشته صندوق یا نرخ واردشده، تضمینی برای سود آینده نیست.</p></div>
    </section>
    <section className="mt-8 grid gap-4 lg:grid-cols-2"><article className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5"><h2 className="text-lg" style={{ fontWeight: 950 }}>سود مرکب یعنی چه؟</h2><p className="mt-3 text-sm leading-7 text-slate-300">در روش مرکب، سود به سرمایه اضافه می‌شود و دوره بعد خودش هم سود می‌سازد. برای نگهداری بلندمدت صندوق، این روش معمولاً تصویر مناسب‌تری می‌دهد.</p></article><article className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5"><h2 className="text-lg" style={{ fontWeight: 950 }}>سود ساده یا بانکی چیست؟</h2><p className="mt-3 text-sm leading-7 text-slate-300">در روش ساده، نرخ سالانه فقط متناسب با تعداد ماه‌ها محاسبه می‌شود؛ یعنی روی سود قبلی سود تازه‌ای در نظر گرفته نمی‌شود.</p></article></section>
    <section className="mt-6 rounded-2xl border border-cyan-300/15 bg-cyan-300/[0.045] p-5"><p className="text-sm text-slate-300">هنوز صندوق مناسب را انتخاب نکرده‌اید؟</p><div className="mt-3 flex flex-wrap gap-3"><Link to="/funds/fixed-income" className="rounded-xl bg-cyan-300 px-4 py-3 text-xs text-[#061019]" style={{ fontWeight: 900 }}>مقایسه صندوق‌های درآمد ثابت</Link><Link to="/compare" className="rounded-xl border border-white/10 px-4 py-3 text-xs text-white" style={{ fontWeight: 850 }}>مقایسه مستقیم صندوق‌ها</Link></div></section>
  </div></main>
}
