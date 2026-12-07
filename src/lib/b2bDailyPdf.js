import { jsPDF } from 'jspdf'

const width = 1148
const height = 812
const margin = 24
const tableTop = 198
const rowEnd = 738
const lineHeight = 18
const scale = 1.5
const fa = new Intl.NumberFormat('fa-IR')
const regular = '600 13px DanaFaNum, sans-serif'
const header = '900 13px DanaFaNum, sans-serif'
const tones = {
  positive: { fill: '#eaf7f1', ink: '#11694f' },
  negative: { fill: '#fceef0', ink: '#9f2944' },
  neutral: { fill: '#eaf1f8', ink: '#1d4466' },
}

function wrap(ctx, value, maxWidth) {
  return String(value ?? '—').split('\n').flatMap((part) => {
    const lines = []
    let line = ''
    for (const word of part.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (line && ctx.measureText(next).width > maxWidth) { lines.push(line); line = word }
      else line = next
    }
    return [...lines, line]
  })
}

export async function exportDailyReport({ date, displayDate, filters, summary, rows, columns, notes }) {
  if (!rows.length) return
  await Promise.all([document.fonts?.load(regular), document.fonts?.load(header)])
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.scale(scale, scale)
  ctx.direction = 'rtl'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'top'
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })
  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  let page = 0
  let y
  let links
  const text = (value, x, top, maxWidth = width - 2 * margin) => ctx.fillText(value, x, top, maxWidth)
  function panel(x, top, w, h, color) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x, top, w, h, 8)
    ctx.fill()
  }
  const cells = (values, font) => {
    ctx.font = font
    return columns.map((column, i) => wrap(ctx, values[i], column.pdfWidth - 14))
  }
  function drawRow(lines, font, background, color, row) {
    const h = Math.max(...lines.map((l) => l.length)) * lineHeight + 12
    ctx.fillStyle = background
    ctx.fillRect(margin, y, width - 2 * margin, h)
    ctx.font = font
    let x = width - margin
    columns.forEach((column, i) => {
      const url = row && column.pdfLink?.(row)
      ctx.fillStyle = url ? '#0f6078' : color
      if (row && column.key === 'amount' && row.signedAmount != null) {
        ctx.fillStyle = tones[row.signedAmount < 0 ? 'negative' : 'positive'].ink
      }
      lines[i].forEach((line, n) => text(line, x - 7, y + 6 + n * lineHeight, column.pdfWidth - 14))
      if (url) links.push({ x: x - column.pdfWidth, y, w: column.pdfWidth, h, url })
      x -= column.pdfWidth
    })
    ctx.fillStyle = '#d8e0ea'
    ctx.fillRect(margin, y + h - 1, width - 2 * margin, 1)
    y += h
  }
  function startPage() {
    page += 1
    links = []
    ctx.fillStyle = '#f6f9fc'
    ctx.fillRect(0, 0, width, height)
    const contentWidth = width - 2 * margin
    panel(margin, 18, contentWidth, 72, '#142d46')
    ctx.fillStyle = '#ffffff'
    ctx.font = '900 24px DanaFaNum, sans-serif'
    text('گزارش روزانه صندوق‌ها', width - margin - 16, 30)
    ctx.font = regular
    ctx.fillStyle = '#bfe4ed'
    text(displayDate, width - margin - 16, 62)
    text('رصد  |  بازاریابی نهادی', margin + 156, 33)
    text(`${fa.format(rows.length)} ردیف`, margin + 156, 60)

    const cardGap = 10
    const cardWidth = (contentWidth - 2 * cardGap) / 3
    summary.forEach(({ label, value, tone }, index) => {
      const left = width - margin - cardWidth - index * (cardWidth + cardGap)
      const right = left + cardWidth - 14
      panel(left, 101, cardWidth, 56, tones[tone].fill)
      ctx.fillStyle = '#405870'
      ctx.font = regular
      text(`${label} · میلیارد تومان`, right, 109, cardWidth - 28)
      ctx.fillStyle = tones[tone].ink
      ctx.font = '900 21px DanaFaNum, sans-serif'
      text(value, right, 128, cardWidth - 28)
    })

    panel(margin, 166, contentWidth, 24, '#e7eff6')
    ctx.fillStyle = '#36516b'
    ctx.font = regular
    text(`فیلترهای گزارش   /   ${filters.join('   ·   ')}`, width - margin - 12, 170, contentWidth - 24)
    y = tableTop
    drawRow(cells(columns.map((column) => column.label), header), header, '#172e48', '#fff')
  }
  function finishPage() {
    ctx.fillStyle = '#d5e1eb'
    ctx.fillRect(margin, 746, width - 2 * margin, 1)
    ctx.font = '600 11px DanaFaNum, sans-serif'
    ctx.fillStyle = '#46586c'
    notes.forEach((note, i) => text(note, width - margin, 752 + i * 15))
    text(`صفحه ${fa.format(page)}`, width - margin, 786)
    if (page > 1) pdf.addPage()
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.91), 'JPEG', 0, 0, pageWidth, pageHeight)
    for (const link of links) pdf.link(link.x * pageWidth / width, link.y * pageHeight / height,
      link.w * pageWidth / width, link.h * pageHeight / height, { url: link.url })
  }
  startPage()
  for (const [i, row] of rows.entries()) {
    const lines = cells(columns.map((column) => (column.pdfText || column.value)(row)), regular)
    const rowHeight = Math.max(...lines.map((l) => l.length)) * lineHeight + 12
    if (y + rowHeight > rowEnd) { finishPage(); startPage() }
    drawRow(lines, regular, i % 2 ? '#f0f5fa' : '#fff', '#15283a', row)
  }
  finishPage()
  pdf.save(`rasad-daily-${date}.pdf`)
}
