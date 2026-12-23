import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, FileSpreadsheet, FileText, Download, Loader2, X } from 'lucide-react'

export type ExportFormat = 'xlsx' | 'pdf'

const FORMATS: { id: ExportFormat; label: string; ext: string; desc: string; Icon: typeof FileText }[] = [
  { id: 'pdf', label: 'PDF', ext: 'pdf', desc: 'Print-ready report with logo, summary, page numbers and sign-off', Icon: FileText },
  { id: 'xlsx', label: 'Excel', ext: 'xlsx', desc: 'Formatted workbook with logo, summary tiles, colour-coded statuses and filters', Icon: FileSpreadsheet },
]

// One "Export" button → dropdown (Download PDF / Download Excel). Picking an
// item calls onSelect(format); the page then shows ExportModal to confirm.
export function ExportMenu({ onSelect, disabled, className }: {
  onSelect: (format: ExportFormat) => void
  disabled?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  return (
    <div className="relative ml-auto" ref={ref}>
      <button type="button" onClick={() => setOpen(o => !o)} disabled={disabled}
        className={className ?? 'flex items-center gap-2 px-3 py-2 border border-gray-200 rounded-xl text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors'}>
        <Download className="w-3.5 h-3.5 text-gray-400" />
        Export
        <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute right-0 mt-1.5 w-48 bg-white border border-gray-200 rounded-xl shadow-lg z-30 py-1">
          {FORMATS.map(({ id, label, Icon }) => (
            <button key={id} type="button" onClick={() => { setOpen(false); onSelect(id) }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-gray-700 hover:bg-gray-50 text-left">
              <Icon className="w-4 h-4 text-gray-400" /> Download {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Confirm-before-export dialog shared by the Admin Bookings, Users, Logs and
// Notifications pages. The admin picks PDF or Excel — all carry the park
// letterhead, reference no., filters and sign-off block. The download starts
// only once the admin confirms.
export function ExportModal({ open, format, entityLabel, filtersSummary, fileBase, loading, onConfirm, onCancel }: {
  open: boolean
  /** chosen in ExportMenu */
  format: ExportFormat
  /** e.g. "bookings" */
  entityLabel: string
  /** e.g. "Status: Pending · Payment: Paid" */
  filtersSummary: string
  /** filename without extension */
  fileBase: string
  loading: boolean
  onConfirm: (format: ExportFormat) => void
  onCancel: () => void
}) {
  if (!open) return null
  const chosen = FORMATS.find(f => f.id === format)!

  return createPortal(
    <div className="fixed top-0 left-0 w-screen h-[100dvh] bg-black/50 z-[70] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between px-6 pt-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center flex-shrink-0">
              {format === 'pdf' ? <FileText className="w-5 h-5" /> : <FileSpreadsheet className="w-5 h-5" />}
            </div>
            <div>
              <div className="text-[15px] font-bold text-gray-900">Download {entityLabel} as {chosen.label}?</div>
              <div className="text-[12px] text-gray-500">Are you sure you want to download this report?</div>
            </div>
          </div>
          <button onClick={onCancel} disabled={loading} aria-label="Close"
            className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 disabled:opacity-40">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-4">
          <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2.5 text-[11px] text-gray-600 space-y-1">
            <div><span className="font-semibold text-gray-700">Includes:</span> every {entityLabel.replace(/s$/, '')} matching your current filters — all pages, not just the one on screen.</div>
            <div><span className="font-semibold text-gray-700">Filters:</span> {filtersSummary}</div>
            <div className="break-all"><span className="font-semibold text-gray-700">File:</span> {fileBase}.{chosen.ext}</div>
          </div>

          <div className="mt-3 text-[11px] text-gray-500">{chosen.desc}.</div>
        </div>

        <div className="flex gap-2.5 px-6 pb-6">
          <button onClick={onCancel} disabled={loading}
            className="flex-1 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-[12px] font-medium hover:bg-gray-50 transition-colors disabled:opacity-50">
            Cancel
          </button>
          <button onClick={() => onConfirm(format)} disabled={loading}
            className="flex-1 py-2.5 rounded-xl text-[12px] font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
            {loading ? <><Loader2 className="w-4 h-4 animate-spin" /> Preparing…</> : `Yes, download ${chosen.label}`}
          </button>
        </div>
      </div>
    </div>, document.body
  )
}

export default ExportModal
