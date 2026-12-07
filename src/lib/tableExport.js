const CSV_DANGEROUS_START = /^[=+\-@\t\r]/

const cleanFileName = (value) =>
  String(value || 'table')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 80) || 'table'

const csvCell = (value) => {
  if (value == null) return ''
  const text = String(value).replace(/\r?\n|\r/g, ' ').trim()
  const safeText = CSV_DANGEROUS_START.test(text) ? `'${text}` : text
  return `"${safeText.replace(/"/g, '""')}"`
}

const downloadBlob = (blob, fileName) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

const printableValue = (value) => {
  if (value == null || value === '') return '—'
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value.toLocaleString('fa-IR', { maximumFractionDigits: 2 })
  }
  if (Array.isArray(value)) return value.join(' · ')
  if (typeof value === 'object') return '—'
  return String(value).replace(/\r?\n|\r/g, ' ').trim() || '—'
}

const faDigitsToNumber = (value) => Number(String(value)
  .replace(/[٪,%+،٬]/g, '')
  .replace(/٫/g, '.')
  .replace(/[۰-۹]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))

const roundedRect = (ctx, x, y, width, height, radius) => {
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, radius)
}

const loadImage = (src) => new Promise((resolve, reject) => {
  const image = new Image()
  image.onload = () => resolve(image)
  image.onerror = reject
  image.src = src
})

const fitRtlText = (ctx, text, maxWidth, startSize, minSize = 18) => {
  let size = startSize
  while (size > minSize) {
    ctx.font = `900 ${size}px DanaFaNum, Dana, Tahoma, sans-serif`
    if (ctx.measureText(text).width <= maxWidth) break
    size -= 1
  }
  return size
}

export function exportRowsToCsv({ columns, rows, fileName = 'table' }) {
  const header = columns.map((col) => csvCell(col.label))
  const body = rows.map((row, rowIndex) =>
    columns.map((col) => csvCell(col.exportValue(row, rowIndex)))
  )
  const csv = [header, ...body].map((line) => line.join(',')).join('\r\n')
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
  downloadBlob(blob, `${cleanFileName(fileName)}.csv`)
}

export async function exportHoldingsToXlsx({ columns, rows, fileName }) {
  const response = await fetch('/api/b2b/holdings-export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ columns, rows }),
  })
  if (!response.ok || !response.headers.get('Content-Type')?.includes('spreadsheetml.sheet')) {
    throw new Error('Holdings export failed')
  }
  downloadBlob(await response.blob(), `${cleanFileName(fileName)}.xlsx`)
}

export async function exportRowsToPng({ columns, rows, fileName = 'table', title = 'جدول رتبه‌بندی', subtitle = '۱۰ رتبه اول · خروجی رصد' }) {
  const topRows = rows.slice(0, 10)
  if (!topRows.length || !columns.length) return

  const rankColumn = columns.find((column) => column.key === '__rank' || column.key === 'rank') || columns[0]
  const nameColumn = columns.find((column) => column.key === 'name' || /نام صندوق/.test(String(column.label || ''))) || columns[1]
  const aumColumn = columns.find((column) => column.key === 'aum' || /دارایی تحت مدیریت/.test(String(column.label || ''))) || columns[2]
  const returnColumn = columns.find((column) => column.key === 'return' || /بازدهی|حباب/.test(String(column.label || ''))) || columns[3]
  const valueOf = (column, row, index) => printableValue(column?.exportValue?.(row, index))

  if (document.fonts?.ready) await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  const ctx = canvas.getContext('2d')
  ctx.direction = 'rtl'
  ctx.textBaseline = 'middle'

  const background = ctx.createLinearGradient(0, 0, 1080, 1920)
  background.addColorStop(0, '#071827')
  background.addColorStop(.48, '#0b1024')
  background.addColorStop(1, '#06131c')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, 1080, 1920)

  const cyanGlow = ctx.createRadialGradient(970, 40, 0, 970, 40, 430)
  cyanGlow.addColorStop(0, 'rgba(34,211,238,.25)')
  cyanGlow.addColorStop(1, 'rgba(34,211,238,0)')
  ctx.fillStyle = cyanGlow
  ctx.fillRect(500, 0, 580, 560)
  const purpleGlow = ctx.createRadialGradient(40, 930, 0, 40, 930, 420)
  purpleGlow.addColorStop(0, 'rgba(124,58,237,.18)')
  purpleGlow.addColorStop(1, 'rgba(124,58,237,0)')
  ctx.fillStyle = purpleGlow
  ctx.fillRect(0, 480, 520, 920)

  ctx.save()
  ctx.strokeStyle = 'rgba(103,232,249,.13)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(20, 210, 180, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  try {
    const logo = await loadImage('/assets/Logo.svg')
    ctx.drawImage(logo, 915, 64, 82, 49)
  } catch {
    ctx.strokeStyle = '#f8fafc'
    ctx.lineWidth = 10
    ctx.beginPath()
    ctx.arc(955, 105, 34, Math.PI, Math.PI * 2)
    ctx.stroke()
  }
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'right'
  ctx.font = '900 31px DanaFaNum, Dana, Tahoma, sans-serif'
  ctx.fillText('رصد', 900, 90)

  roundedRect(ctx, 60, 63, 250, 58, 29)
  ctx.fillStyle = 'rgba(34,211,238,.11)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(103,232,249,.30)'
  ctx.stroke()
  ctx.fillStyle = '#72e8f7'
  ctx.textAlign = 'center'
  ctx.font = '800 20px DanaFaNum, Dana, Tahoma, sans-serif'
  ctx.fillText('📊 آماده برای استوری', 185, 94)

  ctx.textAlign = 'right'
  ctx.fillStyle = '#63e6f5'
  ctx.font = '850 23px DanaFaNum, Dana, Tahoma, sans-serif'
  ctx.fillText('رتبه‌بندی صندوق‌های سرمایه‌گذاری', 970, 168)
  ctx.textAlign = 'left'
  ctx.font = '31px Apple Color Emoji, Segoe UI Emoji, sans-serif'
  ctx.fillText('🏆', 986, 168)

  ctx.direction = 'rtl'
  ctx.textAlign = 'right'
  const titleSize = fitRtlText(ctx, title, 920, 58, 42)
  ctx.font = `950 ${titleSize}px DanaFaNum, Dana, Tahoma, sans-serif`
  ctx.fillStyle = '#ffffff'
  ctx.fillText(title, 970, 245)
  ctx.font = '750 24px DanaFaNum, Dana, Tahoma, sans-serif'
  ctx.fillStyle = '#9fb2c8'
  ctx.fillText(subtitle, 970, 307)

  ctx.strokeStyle = 'rgba(103,232,249,.16)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(60, 355)
  ctx.lineTo(1020, 355)
  ctx.stroke()

  const rankX = 953
  const nameX = 840
  const aumX = 310
  const returnX = 135
  ctx.font = '800 18px DanaFaNum, Dana, Tahoma, sans-serif'
  ctx.fillStyle = '#8298b1'
  ctx.textAlign = 'center'
  ctx.fillText('رتبه', rankX, 392)
  ctx.textAlign = 'right'
  ctx.fillText('نام صندوق', nameX, 392)
  ctx.textAlign = 'center'
  ctx.fillText('دارایی (میلیارد تومان)', aumX, 392)
  ctx.fillText(String(returnColumn?.label || 'بازدهی').replace(' (درصد)', ''), returnX, 392)

  topRows.forEach((row, rowIndex) => {
    const rank = valueOf(rankColumn, row, rowIndex)
    const name = valueOf(nameColumn, row, rowIndex)
    const aum = valueOf(aumColumn, row, rowIndex)
    const performance = valueOf(returnColumn, row, rowIndex)
    const numericReturn = faDigitsToNumber(performance)
    const y = 422 + rowIndex * 132
    const rowHeight = 116
    const podium = [
      { emoji: '🥇', accent: '#f7d34d', tint: 'rgba(247,211,77,.16)' },
      { emoji: '🥈', accent: '#d7e5f5', tint: 'rgba(215,229,245,.12)' },
      { emoji: '🥉', accent: '#f39a55', tint: 'rgba(243,154,85,.14)' },
    ][rowIndex]

    roundedRect(ctx, 60, y, 960, rowHeight, 25)
    const rowGradient = ctx.createLinearGradient(60, y, 1020, y)
    rowGradient.addColorStop(0, 'rgba(18,39,59,.94)')
    rowGradient.addColorStop(.58, 'rgba(10,25,42,.96)')
    rowGradient.addColorStop(1, podium?.tint || 'rgba(12,31,47,.98)')
    ctx.fillStyle = rowGradient
    ctx.fill()
    ctx.strokeStyle = podium?.accent || 'rgba(103,232,249,.14)'
    ctx.globalAlpha = podium ? .58 : 1
    ctx.stroke()
    ctx.globalAlpha = 1

    roundedRect(ctx, 910, y + 22, 82, 72, 20)
    ctx.fillStyle = podium?.tint || 'rgba(34,211,238,.11)'
    ctx.fill()
    ctx.strokeStyle = podium?.accent || 'rgba(103,232,249,.28)'
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.fillStyle = podium?.accent || '#67e8f9'
    ctx.font = podium
      ? '37px Apple Color Emoji, Segoe UI Emoji, sans-serif'
      : '900 27px DanaFaNum, Dana, Tahoma, sans-serif'
    ctx.fillText(podium?.emoji || rank, 951, y + 59)

    ctx.direction = 'rtl'
    ctx.textAlign = 'right'
    ctx.fillStyle = '#f8fbff'
    const nameSize = fitRtlText(ctx, name, 390, 25, 18)
    ctx.font = `900 ${nameSize}px DanaFaNum, Dana, Tahoma, sans-serif`
    ctx.fillText(name, nameX, y + 48)
    ctx.fillStyle = podium?.accent || '#71869d'
    ctx.font = '700 16px DanaFaNum, Dana, Tahoma, sans-serif'
    ctx.fillText(`رتبه ${rank} در این جدول`, nameX, y + 80)

    ctx.textAlign = 'center'
    ctx.fillStyle = '#65ddf5'
    ctx.font = '900 27px DanaFaNum, Dana, Tahoma, sans-serif'
    ctx.fillText(aum, aumX, y + 59)

    roundedRect(ctx, 68, y + 26, 136, 64, 18)
    const positive = !Number.isFinite(numericReturn) || numericReturn >= 0
    ctx.fillStyle = positive ? 'rgba(52,211,153,.13)' : 'rgba(251,113,133,.13)'
    ctx.fill()
    ctx.strokeStyle = positive ? 'rgba(94,234,181,.33)' : 'rgba(251,113,133,.33)'
    ctx.stroke()
    ctx.fillStyle = positive ? '#69f0bd' : '#ff8da6'
    ctx.font = '900 25px DanaFaNum, Dana, Tahoma, sans-serif'
    ctx.fillText(performance, returnX, y + 59)
  })

  ctx.strokeStyle = 'rgba(103,232,249,.15)'
  ctx.beginPath()
  ctx.moveTo(60, 1810)
  ctx.lineTo(1020, 1810)
  ctx.stroke()
  ctx.direction = 'rtl'
  ctx.textAlign = 'right'
  ctx.fillStyle = '#8096ad'
  ctx.font = '750 19px DanaFaNum, Dana, Tahoma, sans-serif'
  ctx.fillText(`داده و رتبه‌بندی صندوق‌ها · ${new Date().toLocaleDateString('fa-IR-u-ca-persian')}`, 1020, 1860)
  ctx.textAlign = 'left'
  ctx.direction = 'ltr'
  ctx.fillStyle = '#67e8f9'
  ctx.font = '900 34px Arial, sans-serif'
  ctx.fillText('ra100.ir', 60, 1860)

  await new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (!blob) return reject(new Error('PNG export failed'))
    downloadBlob(blob, `${cleanFileName(fileName)}-top-10.png`)
    resolve()
  }, 'image/png'))
}
