import html2canvas from 'html2canvas'
import { jsPDF } from 'jspdf'

const waitForFonts = () => document.fonts?.ready || Promise.resolve()

export async function exportManagerReport(reportElement, managerCore) {
  if (!reportElement) throw new Error('report unavailable')
  await waitForFonts()

  const pages = [...reportElement.querySelectorAll('[data-manager-pdf-page]')]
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

  const safeName = String(managerCore || 'manager')
    .trim()
    .replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '-')
    || 'manager'
  pdf.save(`rasad-manager-report-${safeName}.pdf`)
}
