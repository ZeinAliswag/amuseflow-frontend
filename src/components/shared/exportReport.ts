import { PARK_NAME, PARK_ADDRESS, LOGO_SRC } from './branding'

// ── Professional exports (Excel + PDF) ────────────────────────────────────
// Same letterhead as the printable Reports page: park logo, name, address,
// report title, the filters that were applied, who generated it and when,
// then the table. A real CSV can't carry a logo or colours, so the PDF is the
// fully formatted version and the CSV carries the same structure as text rows:
// letterhead, report details, auto summary, data table, totals, sign-off.

export interface ReportColumn<T> {
  header: string
  value: (row: T) => string | number | null | undefined
  /** Excel column width in characters (default 18). */
  width?: number
  /** Excel number format, e.g. '"₱"#,##0.00' (return a number from value). */
  numFmt?: string
  /** Show the column's sum in a TOTAL row (numeric columns only). */
  total?: boolean
  /** Add a count-per-value line to the summary (e.g. Status: Approved 5 · Pending 3). */
  breakdown?: boolean
}

export interface ReportMeta {
  /** e.g. "Bookings Report" */
  title: string
  /** Human-readable filter summary, e.g. "Status: Pending · Payment: Paid" */
  filters: string
  preparedBy: string
  /** Optional headline figures, e.g. [['Approved', 12], ['Pending', 3]]. */
  summary?: [string, string | number][]
}

/** Document reference printed on every export, e.g. "AF-20261030-1942". */
const refNo = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `AF-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

// One alignment rule for every export (PDF + Excel; header, body and total cells
// all use it, so they always line up):
//   right  → money / numeric totals (so decimals line up)
//   center → row numbers & IDs, status-like columns, dates/times, codes, phone numbers
//   left   → everything else (names, descriptions, messages)
type Align = 'left' | 'center' | 'right'
const alignOf = <T,>(c: ReportColumn<T>): Align => {
  if (c.numFmt || c.total) return 'right'
  if (c.breakdown) return 'center'
  if (/^(no\.?|#|log id|id)$|date|time|joined|contact|code|ref/i.test(c.header)) return 'center'
  return 'left'
}

const peso = (n: number) => `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const isMoney = (c: { numFmt?: string }) => !!c.numFmt?.includes('₱')
const colTotal = <T,>(rows: T[], c: ReportColumn<T>) =>
  rows.reduce((sum, r) => sum + (Number(c.value(r)) || 0), 0)
const fmtCell = <T,>(c: ReportColumn<T>, v: string | number | null | undefined) =>
  typeof v === 'number' && isMoney(c) ? peso(v) : (v ?? '')

// Summary lines: caller-provided figures + a count-per-value breakdown for every
// column flagged `breakdown`, so each export opens with the key numbers.
function buildSummary<T>(rows: T[], columns: ReportColumn<T>[], meta: ReportMeta): [string, string | number][] {
  const out: [string, string | number][] = [['Total records', rows.length], ...(meta.summary ?? [])]
  columns.filter(c => c.breakdown).forEach(c => {
    const counts = new Map<string, number>()
    rows.forEach(r => { const k = String(c.value(r) ?? '—') || '—'; counts.set(k, (counts.get(k) ?? 0) + 1) })
    out.push([c.header, [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join('  |  ')])
  })
  columns.filter(c => c.total).forEach(c =>
    out.push([`Total ${c.header}`, isMoney(c) ? peso(colTotal(rows, c)) : colTotal(rows, c)]))
  return out
}

// jsPDF's built-in Helvetica has no ₱ glyph (it renders as "±"), so the PDF
// spells the currency out instead. Excel keeps the real ₱ symbol.
const pdfSafe = (t: string) => t.replace(/₱\s?/g, 'PHP ')

const stamp = () => new Date().toLocaleString('en-PH', { dateStyle: 'long', timeStyle: 'short' })

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

// ── Formatted PDF ─────────────────────────────────────────────────────────
// A4 landscape, letterhead with logo on page 1, repeating table header,
// zebra rows, TOTAL row, sign-off block, and "Page X of Y" + confidentiality
// footer on every page.
export async function exportReportPdf<T>(
  filename: string, rows: T[], columns: ReportColumn<T>[], meta: ReportMeta,
) {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const autoTable = autoTableMod.default
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 36
  const ref = refNo()

  // Logo (decorative — export succeeds without it)
  let logo: string | null = null
  try {
    const res = await fetch(LOGO_SRC)
    if (res.ok) {
      const blob = await res.blob()
      logo = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader()
        fr.onload = () => resolve(fr.result as string)
        fr.onerror = reject
        fr.readAsDataURL(blob)
      })
    }
  } catch { /* ignore */ }

  let y = M
  if (logo) { try { doc.addImage(logo, 'PNG', M, y, 46, 46) } catch { /* ignore */ } }
  const tx = logo ? M + 58 : M
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(17, 24, 39)
  doc.text(PARK_NAME, tx, y + 20)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(107, 114, 128)
  doc.text(PARK_ADDRESS, tx, y + 36)
  y += 58
  doc.setDrawColor(31, 41, 55); doc.setLineWidth(1.5); doc.line(M, y, W - M, y)
  y += 24

  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(17, 24, 39)
  doc.text(meta.title.toUpperCase(), M, y)
  // Reference block, right-aligned
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(107, 114, 128)
  doc.text(`Ref. No.: ${ref}`, W - M, y - 8, { align: 'right' })
  doc.text(`Generated: ${stamp()}`, W - M, y + 4, { align: 'right' })
  y += 18
  const info: string[] = [`Filters: ${meta.filters}`, `Prepared by: ${meta.preparedBy}`, `Total records: ${rows.length}`]
  info.forEach(t => {
    const wrapped = doc.splitTextToSize(t, W - M * 2) as string[]
    doc.text(wrapped, M, y); y += 12 * wrapped.length
  })

  // Optional summary chips
  {
    y += 4
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(55, 65, 81)
    buildSummary(rows, columns, meta).slice(1).forEach(([k, v]) => {
      const wrapped = doc.splitTextToSize(pdfSafe(`${k}: ${v}`), W - M * 2) as string[]
      doc.text(wrapped, M, y); y += 11 * wrapped.length
    })
  }

  // Column widths: share the printable width in proportion to each column's
  // `width` hint, so nothing overflows the page and long text wraps in-cell.
  const avail = W - M * 2
  const weights = columns.map(c => c.width ?? 18)
  const wSum = weights.reduce((a, b) => a + b, 0)
  const colStyles: Record<number, { halign: 'left' | 'center' | 'right'; cellWidth: number }> = {}
  columns.forEach((c, i) => { colStyles[i] = { halign: alignOf(c), cellWidth: (weights[i] / wSum) * avail } })

  // Header / footer cells carry the SAME alignment as their column's body cells
  // (explicit per-cell, so it can't be overridden by section styles).
  const body = rows.map(r => columns.map(c => pdfSafe(String(fmtCell(c, c.value(r))))))
  const head = [columns.map(c => ({ content: c.header, styles: { halign: alignOf(c) } }))]
  // TOTAL label spans every column before the first total column, so it never
  // gets squeezed into a narrow "No." column and wrapped ("TOTA / L").
  const firstTotal = columns.findIndex(c => c.total)
  const foot = firstTotal >= 0
    ? [[
        { content: 'TOTAL', colSpan: Math.max(firstTotal, 1), styles: { halign: 'right' as const } },
        ...columns.slice(Math.max(firstTotal, 1)).map(c => ({
          content: c.total ? pdfSafe(isMoney(c) ? peso(colTotal(rows, c)) : String(colTotal(rows, c))) : '',
          styles: { halign: alignOf(c) },
        })),
      ]]
    : undefined

  autoTable(doc, {
    startY: y + 8,
    head,
    body,
    foot,
    showFoot: 'lastPage',
    showHead: 'everyPage',
    theme: 'grid',
    tableWidth: avail,
    margin: { left: M, right: M, bottom: 44 },
    styles: { font: 'helvetica', fontSize: 8, cellPadding: { top: 5, bottom: 5, left: 5, right: 5 }, valign: 'middle', lineColor: [229, 231, 235], lineWidth: 0.5, textColor: [17, 24, 39], overflow: 'linebreak' },
    headStyles: { fillColor: [31, 41, 55], textColor: 255, fontStyle: 'bold', lineColor: [17, 24, 39], valign: 'middle' },
    footStyles: { fillColor: [229, 231, 235], textColor: [17, 24, 39], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [249, 250, 251] },
    columnStyles: colStyles,
    // Colour-code status-like columns (same palette as the Excel export).
    didParseCell: data => {
      if (data.section !== 'body') return
      const col = columns[data.column.index]
      const hex = (argb: string): [number, number, number] =>
        [parseInt(argb.slice(2, 4), 16), parseInt(argb.slice(4, 6), 16), parseInt(argb.slice(6, 8), 16)]
      const color = col?.breakdown ? STATUS_COLORS[String(data.cell.raw ?? '').toLowerCase()] : undefined
      if (color) {
        data.cell.styles.fillColor = hex(color[0])
        data.cell.styles.textColor = hex(color[1])
        data.cell.styles.fontStyle = 'bold'
      }
    },
  })

  // Sign-off block (kept together on the last page)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let sy: number = ((doc as any).lastAutoTable?.finalY ?? y) + 36
  if (sy + 70 > H - 44) { doc.addPage(); sy = M + 20 }
  doc.setDrawColor(31, 41, 55); doc.setLineWidth(0.7)
  const blockW = 200
  doc.line(M, sy + 24, M + blockW, sy + 24)
  doc.line(W - M - blockW, sy + 24, W - M, sy + 24)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(17, 24, 39)
  doc.text(meta.preparedBy, M, sy + 37)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(107, 114, 128)
  doc.text('Prepared by', M, sy + 49)
  doc.text('Verified by', W - M - blockW, sy + 37)

  // Footer on every page
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setDrawColor(209, 213, 219); doc.setLineWidth(0.5); doc.line(M, H - 32, W - M, H - 32)
    doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(156, 163, 175)
    doc.text(`${PARK_NAME} — Internal Report, Confidential  ·  Auto-generated by AmuseFlow System  ·  ${ref}`, M, H - 20)
    doc.setFont('helvetica', 'normal')
    doc.text(`Page ${i} of ${pages}`, W - M, H - 20, { align: 'right' })
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`)
}

// ── Formatted Excel workbook ──────────────────────────────────────────────
// Letterhead with logo, a coloured title banner, a report-details block, KPI
// summary tiles (record count, per-status counts, totals), a styled table with
// zebra rows and colour-coded status cells, TOTAL row, sign-off block, footer,
// filter dropdowns, and print setup (landscape, repeat header).
const STATUS_COLORS: Record<string, [string, string]> = {
  // value (lowercase) → [background, text]
  approved: ['FFDCFCE7', 'FF166534'], completed: ['FFDBEAFE', 'FF1E40AF'], paid: ['FFDCFCE7', 'FF166534'],
  pending: ['FFFEF3C7', 'FF92400E'], unpaid: ['FFFEF3C7', 'FF92400E'], unread: ['FFFEF3C7', 'FF92400E'],
  rejected: ['FFFEE2E2', 'FF991B1B'], cancelled: ['FFFEE2E2', 'FF991B1B'], inactive: ['FFFEE2E2', 'FF991B1B'],
  missed: ['FFFFEDD5', 'FF9A3412'], open: ['FFDCFCE7', 'FF166534'], full: ['FFFEF3C7', 'FF92400E'],
  active: ['FFDCFCE7', 'FF166534'], read: ['FFF3F4F6', 'FF374151'],
}

export async function exportReportExcel<T>(
  filename: string, rows: T[], columns: ReportColumn<T>[], meta: ReportMeta,
) {
  // Loaded on demand so ExcelJS (large) stays out of the main bundle.
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'AmuseFlow System'
  wb.created = new Date()
  const ws = wb.addWorksheet(meta.title.slice(0, 31), {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })

  const lastCol = Math.max(columns.length, 6)
  columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width ?? 18 })
  for (let i = columns.length + 1; i <= lastCol; i++) ws.getColumn(i).width = 18
  // Labels (Reference No., Filters applied…) need ~24 chars; column A is often a
  // narrow "No." column, so span as many leading columns as needed.
  let labelSpan = 1
  for (let w = columns[0]?.width ?? 18; w < 24 && labelSpan < lastCol - 1; ) { labelSpan++; w += columns[labelSpan - 1]?.width ?? 18 }
  const vStart = labelSpan + 1
  const ref = refNo()
  const font = (o: object = {}) => ({ name: 'Arial', size: 10, ...o })
  const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })
  const merge = (r: number, c1: number, c2: number) => { if (c2 > c1) ws.mergeCells(r, c1, r, c2) }

  // ── Letterhead: logo (A) + park name/address ───────────────────────
  ws.getRow(1).height = 34
  ws.getRow(2).height = 24
  ws.getRow(3).height = 6
  try {
    const res = await fetch(LOGO_SRC)
    if (res.ok) {
      const imgId = wb.addImage({ buffer: await res.arrayBuffer(), extension: 'png' })
      // Rows 1–2 are 58pt ≈ 77px tall; a 62px logo with a ~7px top offset sits
      // vertically centred between the park name and the address line.
      ws.addImage(imgId, { tl: { col: 0.02, row: 0.14 }, ext: { width: 62, height: 62 } })
    }
  } catch { /* logo is decorative */ }
  ws.getCell(1, 2).value = PARK_NAME
  ws.getCell(1, 2).font = font({ size: 20, bold: true, color: { argb: 'FF111827' } })
  ws.getCell(1, 2).alignment = { vertical: 'middle' }
  merge(1, 2, lastCol)
  ws.getCell(2, 2).value = PARK_ADDRESS
  ws.getCell(2, 2).font = font({ color: { argb: 'FF6B7280' } })
  ws.getCell(2, 2).alignment = { vertical: 'middle' }
  merge(2, 2, lastCol)
  for (let c = 1; c <= lastCol; c++) ws.getCell(3, c).border = { top: { style: 'medium', color: { argb: 'FF1F2937' } } }

  // ── Title banner ───────────────────────────────────────────────────
  ws.getRow(5).height = 28
  for (let c = 1; c <= lastCol; c++) ws.getCell(5, c).fill = fill('FF1F2937')
  ws.getCell(5, 1).value = `  ${meta.title.toUpperCase()}`
  ws.getCell(5, 1).font = font({ size: 14, bold: true, color: { argb: 'FFFFFFFF' } })
  ws.getCell(5, 1).alignment = { vertical: 'middle' }
  merge(5, 1, lastCol)

  // ── Report details (label / value pairs) ───────────────────────────
  const details: [string, string][] = [
    ['Reference No.', ref],
    ['Date generated', stamp()],
    ['Prepared by', meta.preparedBy],
    ['Filters applied', meta.filters],
  ]
  details.forEach(([k, v], i) => {
    const r = 7 + i
    ws.getCell(r, 1).value = k
    ws.getCell(r, 1).font = font({ bold: true, color: { argb: 'FF374151' } })
    merge(r, 1, labelSpan)
    ws.getCell(r, vStart).value = v
    ws.getCell(r, vStart).font = font()
    ws.getCell(r, vStart).alignment = { wrapText: true, vertical: 'top', horizontal: 'left' }
    merge(r, vStart, lastCol)
  })

  // ── Summary tiles (label above value) ──────────────────────────────
  const summary = buildSummary(rows, columns, meta)
  // Tiles are compact figures only; long per-value breakdown text goes in a line below.
  const tiles = summary.filter(([, v]) => typeof v === 'number' || String(v).length <= 18)
  const lineItems = summary.filter(([, v]) => !(typeof v === 'number' || String(v).length <= 18))
  let r = 7 + details.length + 1
  if (tiles.length) {
    ws.getCell(r, 1).value = 'SUMMARY'
    ws.getCell(r, 1).font = font({ bold: true, color: { argb: 'FF1F2937' } })
    r++
    const perRow = Math.max(1, Math.floor(lastCol / 2))
    tiles.forEach(([k, v], i) => {
      const col = (i % perRow) * 2 + 1
      const row = r + Math.floor(i / perRow) * 2
      const labelCell = ws.getCell(row, col)
      const valueCell = ws.getCell(row + 1, col)
      labelCell.value = k
      labelCell.font = font({ size: 8, bold: true, color: { argb: 'FF6B7280' } })
      labelCell.fill = fill('FFF3F4F6')
      valueCell.value = typeof v === 'string' && /^₱/.test(v) ? v : v
      valueCell.font = font({ size: 14, bold: true, color: { argb: 'FF111827' } })
      valueCell.fill = fill('FFF3F4F6')
      valueCell.alignment = { horizontal: 'left', vertical: 'middle' }
      ws.getRow(row + 1).height = 24
      // Span two columns so a tile is wide enough for its value.
      if (col + 1 <= lastCol) { ws.mergeCells(row, col, row, col + 1); ws.mergeCells(row + 1, col, row + 1, col + 1) }
    })
    r += Math.ceil(tiles.length / perRow) * 2
  }
  lineItems.forEach(([k, v]) => {
    ws.getCell(r, 1).value = k
    ws.getCell(r, 1).font = font({ bold: true, color: { argb: 'FF374151' } })
    merge(r, 1, labelSpan)
    ws.getCell(r, vStart).value = String(v)
    ws.getCell(r, vStart).font = font()
    ws.getCell(r, vStart).alignment = { horizontal: 'left' }
    merge(r, vStart, lastCol)
    r++
  })

  // ── Table header ───────────────────────────────────────────────────
  const headerRowNo = r + 2
  const header = ws.getRow(headerRowNo)
  header.height = 24
  columns.forEach((c, i) => {
    const cell = header.getCell(i + 1)
    cell.value = c.header
    cell.font = font({ bold: true, color: { argb: 'FFFFFFFF' } })
    cell.fill = fill('FF1F2937')
    cell.alignment = { vertical: 'middle', horizontal: alignOf(c), wrapText: true }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF111827' } } }
  })

  // ── Body — zebra rows, light borders, colour-coded status cells ────
  const thin = { style: 'thin' as const, color: { argb: 'FFE5E7EB' } }
  rows.forEach((row, ri) => {
    const rr = ws.getRow(headerRowNo + 1 + ri)
    columns.forEach((c, ci) => {
      const cell = rr.getCell(ci + 1)
      const v = c.value(row)
      cell.value = v === undefined ? null : v
      cell.font = font()
      if (c.numFmt) cell.numFmt = c.numFmt
      cell.alignment = { vertical: 'middle', horizontal: alignOf(c), wrapText: true }
      cell.border = { top: thin, bottom: thin, left: thin, right: thin }
      if (ri % 2 === 1) cell.fill = fill('FFF9FAFB')
      if (c.breakdown && typeof v === 'string') {
        const color = STATUS_COLORS[v.toLowerCase()]
        if (color) {
          cell.fill = fill(color[0])
          cell.font = font({ bold: true, color: { argb: color[1] } })
        }
      }
    })
  })

  // ── TOTAL row ──────────────────────────────────────────────────────
  let tableEnd = headerRowNo + rows.length
  if (columns.some(c => c.total)) {
    tableEnd += 1
    const tr = ws.getRow(tableEnd)
    tr.height = 22
    const ft = Math.max(columns.findIndex(c => c.total), 1)
    columns.forEach((c, ci) => {
      const cell = tr.getCell(ci + 1)
      cell.value = c.total ? colTotal(rows, c) : ci === 0 ? 'TOTAL' : null
      if (c.numFmt) cell.numFmt = c.numFmt
      cell.font = font({ bold: true })
      cell.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'right' : alignOf(c) }
      cell.fill = fill('FFE5E7EB')
      cell.border = { top: { style: 'medium', color: { argb: 'FF1F2937' } }, bottom: thin }
    })
    // Merge the label across the leading columns so "TOTAL" never wraps in a narrow "No." column.
    if (ft > 1) ws.mergeCells(tableEnd, 1, tableEnd, ft)
  }

  // End marker
  const endRow = tableEnd + 2
  ws.getCell(endRow, 1).value = `— End of report · ${rows.length} record${rows.length === 1 ? '' : 's'} —`
  ws.getCell(endRow, 1).font = font({ size: 9, italic: true, color: { argb: 'FF6B7280' } })
  ws.getCell(endRow, 1).alignment = { horizontal: 'center' }
  merge(endRow, 1, lastCol)

  // ── Signature block — Prepared by / Verified by ────────────────────
  const sigRow = endRow + 3
  const leftEnd = Math.max(2, Math.floor(lastCol * 0.4))
  const rightStart = Math.max(leftEnd + 2, lastCol - leftEnd + 1)
  const sigBlocks: [number, number, string, string][] = [
    [1, leftEnd, meta.preparedBy, 'Prepared by'],
    [rightStart, lastCol, '', 'Verified by'],
  ]
  ws.getRow(sigRow).height = 38
  sigBlocks.forEach(([from, to, name, label]) => {
    merge(sigRow, from, to)
    for (let c = from; c <= to; c++) ws.getCell(sigRow, c).border = { bottom: { style: 'thin', color: { argb: 'FF1F2937' } } }
    merge(sigRow + 1, from, to)
    ws.getCell(sigRow + 1, from).value = name || ' '
    ws.getCell(sigRow + 1, from).font = font({ bold: true })
    merge(sigRow + 2, from, to)
    ws.getCell(sigRow + 2, from).value = label
    ws.getCell(sigRow + 2, from).font = font({ size: 9, color: { argb: 'FF6B7280' } })
  })

  // ── Footer ─────────────────────────────────────────────────────────
  const footerNo = sigRow + 5
  ws.getCell(footerNo, 1).value = `${PARK_NAME} — Internal Report, Confidential  ·  Auto-generated by AmuseFlow System  ·  ${ref}`
  ws.getCell(footerNo, 1).font = font({ size: 8, italic: true, color: { argb: 'FF9CA3AF' } })
  merge(footerNo, 1, lastCol)
  ws.headerFooter.oddFooter = '&L&8AmuseFlow — Confidential&R&8Page &P of &N'

  // Usability: filter dropdowns, repeat header when printed
  // (No frozen pane: the header sits below the report-details block, and freezing
  // that many rows would eat the screen. The header row repeats when printed.)
  ws.autoFilter = { from: { row: headerRowNo, column: 1 }, to: { row: headerRowNo, column: columns.length } }
  ws.pageSetup.printTitlesRow = `${headerRowNo}:${headerRowNo}`

  const buf = await wb.xlsx.writeBuffer()
  download(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`,
  )
}
