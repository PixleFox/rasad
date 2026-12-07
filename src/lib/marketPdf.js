import html2canvas from 'html2canvas'
import { jsPDF } from 'jspdf'

const waitForFonts = () => document.fonts?.ready || Promise.resolve()

export async function exportMarketReport(reportElement, endDate) {
  if (!reportElement) throw new Error('report unavailable')
  await waitForFonts()

  const pages = [...reportElement.querySelectorAll('[data-market-pdf-page]')]
  if (!pages.length) throw new Error('report pages unavailable')

  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })
  const pageWidth = 297
  const pageHeight = 210

  for (const [index, page] of pages.entries()) {
    const canvas = await html2canvas(page, {
      backgroundColor: '#07101d',
      scale: 1.6,
      useCORS: true,
      logging: false,
      windowWidth: 1120,
      windowHeight: 792,
    })
    if (index > 0) pdf.addPage()
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, pageWidth, pageHeight, undefined, 'FAST')
  }

  const safeDate = String(endDate || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]+/g, '')
  pdf.save(`rasad-market-report-${safeDate}.pdf`)
}
