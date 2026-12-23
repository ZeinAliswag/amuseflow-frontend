import { useEffect, useState } from 'react'
import {
  CheckCircle2, XCircle, Ticket,
  Calendar, Clock, ChevronLeft, ChevronRight,
  Search, Loader2, X, ChevronDown, CalendarDays, Phone,
  FerrisWheel, AlarmClock, BadgePercent, CheckSquare, Square, Receipt
} from 'lucide-react'
import type { Booking, BookingPromoItem, PaginationRequest } from '../../types'
import api, { bookingApi } from '../../services/api'
import toast from 'react-hot-toast'
import { exportReportExcel, exportReportPdf } from '../../components/shared/exportReport'
import type { ReportColumn } from '../../components/shared/exportReport'
import { ExportModal, ExportMenu } from '../../components/shared/ExportModal'
import type { ExportFormat } from '../../components/shared/ExportModal'
import { useAuth } from '../../hooks/useAuth'
import { ProofImage, bookingAmount, paymentMethodLabel, paymentMethodTone } from '../../components/shared/GcashPayment'
import { createPortal } from 'react-dom'

// ✅ NEW — persists the admin's filter picks (status/payment/date range/page
// size — deliberately not search text or the current page number, which
// are more "in the moment") across navigation and reloads, so coming back
// to this page later doesn't dump the admin back to an unfiltered view.
// Same key/shape convention reused on Logs.tsx and Notifications.tsx.
const FILTERS_KEY = 'af_admin_bookings_filters'

interface StoredFilters {
  statusFilter: string
  payFilter: string
  dateFrom: string
  dateTo: string
  pageSize: number
}

function loadStoredFilters(): Partial<StoredFilters> {
  try {
    const raw = localStorage.getItem(FILTERS_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch { return {} }
}

function saveStoredFilters(f: StoredFilters) {
  try { localStorage.setItem(FILTERS_KEY, JSON.stringify(f)) } catch { /* ignore quota errors */ }
}

const fmt = (n: any) => Number(n ?? 0).toFixed(2)

const STATUS_OPTS = ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed', 'Missed']
// ✅ CHANGED — 'For verification' = GCash receipts waiting for the admin.
const PAY_OPTS   = ['Paid', 'Unpaid', 'For verification']
const payParams = (v: string) => v === 'For verification'
  ? { paymentProofStatus: 'ForVerification' as const, paymentStatus: 'Unpaid' as const }
  : { paymentStatus: v || undefined }

const toISO = (d: Date) => {
  const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0')
  return `${y}-${m}-${day}`
}
// ✅ CHANGED — added year so a filtered date range in a different year (e.g.
// picking a past/future year in the calendar) doesn't render ambiguously as
// just "Jan 9 – Jan 10" with no indication of which year.
const fmtShort = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-PH', { month: 'long', day: 'numeric' })
const fmtLong = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })
// ✅ CHANGED — a same-year range only needs the year once, at the end
// ("Jan 9 – Jan 10, 1974"); a range spanning two different years needs it on
// both ends ("Jan 9, 1974 – Jan 10, 1978") so it isn't ambiguous.
function fmtRange(from: string, to: string, sep = ' – ') {
  if (from === to) return fmtLong(from)
  return from.slice(0, 4) === to.slice(0, 4)
    ? `${fmtShort(from)}${sep}${fmtLong(to)}`
    : `${fmtLong(from)}${sep}${fmtLong(to)}`
}

// Formats a TimeOnly string ("10:20:00") into "10:20 AM"
const fmtTime = (t?: string) => {
  if (!t) return '—'
  return new Date(`1970-01-01T${t.length === 5 ? t + ':00' : t}`).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', hour12: true })
}

// ── Call time badge — styled like a notification chip (pill background +
// border) instead of plain colored text, so it actually draws the eye. ──
function CallTimeBadge({ time, className = '', label = 'Call time' }: { time?: string; className?: string; label?: string }) {
  if (!time) return null
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-50 border border-cyan-200 text-cyan-700 font-semibold shadow-sm ${className}`}>
      <AlarmClock className="w-3.5 h-3.5" />
      {label}: {fmtTime(time)}
    </span>
  )
}

// ✅ NEW — skeleton row mirroring the real booking row's shape (avatar,
// name/code block, ride/promo info block, price/status block). Shown while
// paging/filtering instead of a centered spinner, so the list keeps its
// shape rather than collapsing to a spinner mid-page.
// ✅ CHANGED — this row packs unusually a lot into one line once it goes
// horizontal (avatar + fixed-width visitor block + ride/promo info + price
// + 2 badges + 2 action buttons), more than the other list rows in the app
// that share the flex-col/sm:flex-row convention. Switching to a row at
// `sm:` (640px) left almost no breathing room on an iPad portrait (768px)
// or any tablet — everything but the ride/promo name got squeezed. Bumped
// this row (and its skeleton, so loading/loaded don't jump layouts at
// different widths) to switch at `lg:` (1024px) instead, so phones AND
// tablets get the roomier stacked layout, and only real desktop widths get
// the condensed single-line row.
function BookingRowSkeleton() {
  return (
    <div className="flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-4 px-4 sm:px-5 py-4 animate-pulse">
      <div className="flex items-center gap-3 lg:contents">
        <div className="w-10 h-10 rounded-xl bg-gray-200 flex-shrink-0" />
        <div className="flex-1 lg:w-40 lg:flex-shrink-0 space-y-1.5">
          <div className="h-3.5 bg-gray-200 rounded w-24" />
          <div className="h-2.5 bg-gray-100 rounded w-16" />
          <div className="h-5 bg-gray-100 rounded w-28" />
        </div>
      </div>
      <div className="flex-1 space-y-1.5">
        <div className="h-3.5 bg-gray-200 rounded w-40" />
        <div className="h-2.5 bg-gray-100 rounded w-32" />
      </div>
      <div className="flex items-center justify-between lg:justify-end gap-3 lg:gap-4">
        <div className="h-4 bg-gray-200 rounded w-14" />
        <div className="h-5 bg-gray-100 rounded-full w-16" />
      </div>
    </div>
  )
}

// ✅ NEW — pressing the "Bundle · N attractions" pill on a bundle booking
// row opens this modal listing the booking's locked-in included rides,
// matching the same pill-opens-modal pattern used on Admin Promos.tsx.
// ✅ NEW — client-side pagination once a bundle has more than 3 rides, so
// the modal doesn't turn into one long scroll for big bundles.
const RIDES_MODAL_PAGE_SIZE = 3

function BookingRidesModal({ name, promoDate, rides, onClose }: {
  name: string; promoDate?: string; rides: BookingPromoItem[]; onClose: () => void
}) {
  const [page, setPage] = useState(1)
  const totalPages = Math.max(1, Math.ceil(rides.length / RIDES_MODAL_PAGE_SIZE))
  const pageRides = rides.slice((page - 1) * RIDES_MODAL_PAGE_SIZE, page * RIDES_MODAL_PAGE_SIZE)

  return createPortal(
    <div className="fixed top-0 left-0 w-screen h-[100dvh] bg-black/40 z-[60] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
          <div className="min-w-0">
            <div className="font-bold text-gray-900 text-sm truncate">{name}</div>
            <div className="text-xs text-gray-400">
              {rides.length} attractions included{promoDate ? ` · ${promoDate.slice(0, 10)}` : ''}
            </div>
          </div>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 transition-colors flex-shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-6 space-y-4">
          {pageRides.map(r => (
            <div key={r.rideId} className="bg-gray-50 rounded-xl p-3.5 border border-gray-100">
              <div className="font-semibold text-gray-900 text-sm mb-2">{r.rideName}</div>
              <div className="flex items-center gap-4 text-xs text-gray-500 mb-2 flex-wrap">
                <div className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  {r.scheduleDate.slice(0, 10)}
                </div>
                <div className="flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {fmtTime(r.startTime)} – {fmtTime(r.endTime)}
                </div>
              </div>
              <CallTimeBadge time={r.callTime} className="text-[11px]" />
            </div>
          ))}
        </div>

        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between gap-3">
          {rides.length > RIDES_MODAL_PAGE_SIZE ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500">Page {page} of {totalPages}</span>
              <div className="flex items-center gap-1">
                <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1}
                  className="flex items-center justify-center w-7 h-7 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-100 disabled:opacity-40 transition-colors">
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages}
                  className="flex items-center justify-center w-7 h-7 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-100 disabled:opacity-40 transition-colors">
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : <div />}
          <button onClick={onClose} className="px-4 py-2 bg-gray-900 text-white rounded-xl text-xs font-medium hover:bg-gray-700 transition-colors">
            Close
          </button>
        </div>
      </div>
    </div>, document.body
  )
}

// Pulls the friendliest error message out of an axios error — handles both
// { message } responses and ASP.NET Core ModelState validation payloads
// ({ errors: { CallTime: ["..."] } }), which is how the [TimeBefore] data
// annotation on the schedule DTOs surfaces its message.
function getErrorMessage(e: any, fallback = 'Something went wrong.') {
  const data = e?.response?.data
  if (!data) return fallback
  if (data.message) return data.message
  if (data.errors) {
    const firstKey = Object.keys(data.errors)[0]
    const firstVal = firstKey ? data.errors[firstKey] : null
    if (Array.isArray(firstVal) && firstVal.length) return firstVal[0]
  }
  return fallback
}

// Mask everything after the date segment, e.g. AF-20260707-EF56D1 → AF-20260707-••••••
function maskCode(code?: string) {
  if (!code) return ''
  const parts = code.split('-')
  if (parts.length < 3) return code.replace(/./g, '•')
  const visible = parts.slice(0, 2).join('-')
  const hiddenLen = parts.slice(2).join('-').length
  return `${visible}-${'•'.repeat(hiddenLen)}`
}

function Badge({ label }: { label: string }) {
  const map: Record<string,string> = {
    Paid:'bg-green-100 text-green-700', Unpaid:'bg-amber-100 text-amber-700',
    Pending:'bg-amber-100 text-amber-700', Approved:'bg-green-100 text-green-700',
    Rejected:'bg-red-100 text-red-700', Completed:'bg-blue-100 text-blue-700',
    // ✅ Missed now gets its own color (orange) — it used to share the exact
    // same red as Rejected, making the two impossible to tell apart at a glance.
    Cancelled:'bg-gray-100 text-gray-600', Missed:'bg-orange-100 text-orange-700',
  }
  return <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${map[label] ?? 'bg-gray-100 text-gray-600'}`}>{label}</span>
}

const STATUS_DOT: Record<string,string> = {
  Pending:'bg-amber-500', Approved:'bg-green-500', Rejected:'bg-red-500',
  Completed:'bg-blue-500', Cancelled:'bg-gray-400', Missed:'bg-orange-500',
}
const PAY_DOT: Record<string,string> = {
  Paid:'bg-green-500', Unpaid:'bg-amber-500', 'For verification':'bg-blue-500',
}

// ── Generic Filter Dropdown (status / payment) ──────────────────
function FilterDropdown({ label, allLabel, options, dots, value, onChange, accent = 'emerald' }: {
  label: string; allLabel: string; options: string[]; dots: Record<string,string>
  value: string; onChange: (v: string) => void
  accent?: 'emerald' | 'blue'
}) {
  const [open, setOpen] = useState(false)
  const activeBg = accent === 'blue' ? 'bg-blue-500' : 'bg-emerald-500'

  const current = value || allLabel

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(p => !p)}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
          value ? `${activeBg} text-white border-transparent shadow-sm` : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
        }`}>
        {value && <span className={`w-2 h-2 rounded-full ${dots[value] ?? 'bg-white'} ring-2 ring-white/40`} />}
        {label}: {current}
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute z-20 mt-2 left-0 w-48 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">
            <button type="button"
              onClick={() => { onChange(''); setOpen(false) }}
              className={`w-full flex items-center gap-2 text-left px-3 py-2 text-xs transition-colors ${
                !value ? 'bg-gray-50 text-gray-900 font-semibold' : 'text-gray-600 hover:bg-gray-50'
              }`}>
              <span className="w-2 h-2 rounded-full bg-gray-300" />
              {allLabel}
            </button>
            {options.map(o => (
              <button key={o} type="button"
                onClick={() => { onChange(o); setOpen(false) }}
                className={`w-full flex items-center gap-2 text-left px-3 py-2 text-xs transition-colors ${
                  value === o ? 'bg-gray-50 text-gray-900 font-semibold' : 'text-gray-600 hover:bg-gray-50'
                }`}>
                <span className={`w-2 h-2 rounded-full ${dots[o] ?? 'bg-gray-300'}`} />
                {o}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

// ── Mini Calendar — real month grid, restyled to match the app's other
// calendar pickers: fully-rounded (pill) day cells and a single full-width
// "Jump to today" pill button, all in a neutral gray palette. Click once to
// set the range start, click again to set the end (earlier date auto-
// becomes "from"). ──
const WEEKDAYS = ['Su','Mo','Tu','We','Th','Fr','Sa']
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']

// ── Month/Year dropdown — jump straight to any month or year (past or
// future) instead of clicking prev/next one month at a time. ──
function MonthYearDropdown({ year, month, onChange, onClose }: {
  year: number; month: number
  onChange: (year: number, month: number) => void
  onClose: () => void
}) {
  const [viewYear, setViewYear] = useState(year)
  const today = new Date()

  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div className="absolute z-40 mt-2 left-1/2 -translate-x-1/2 w-72 bg-white border border-gray-200 rounded-2xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <button type="button" onClick={() => setViewYear(y => y - 1)}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500 transition-colors">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-bold text-gray-900 text-sm">{viewYear}</span>
          <button type="button" onClick={() => setViewYear(y => y + 1)}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500 transition-colors">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2 p-4">
          {MONTHS.map((m, i) => {
            const isSelected = viewYear === year && i === month
            const isCurrent = viewYear === today.getFullYear() && i === today.getMonth()
            return (
              <button key={m} type="button"
                onClick={() => { onChange(viewYear, i); onClose() }}
                className={`py-2 rounded-xl text-xs font-medium transition-colors ${
                  isSelected
                    ? 'bg-gray-800 text-white shadow-sm'
                    : isCurrent
                    ? 'bg-gray-100 text-gray-700 border border-gray-200'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}>
                {m.slice(0, 3)}
              </button>
            )
          })}
        </div>
        <div className="px-4 pb-4">
          <button type="button"
            onClick={() => { onChange(today.getFullYear(), today.getMonth()); onClose() }}
            className="w-full py-2 rounded-xl text-xs font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 transition-colors">
            Jump to today
          </button>
        </div>
      </div>
    </>
  )
}

function MiniCalendar({ from, to, onChange }: {
  from: string; to: string
  onChange: (from: string, to: string) => void
}) {
  const base = from ? new Date(from + 'T00:00:00') : new Date()
  const [viewMonth, setViewMonth] = useState(base.getMonth())
  const [viewYear, setViewYear]   = useState(base.getFullYear())
  const [pickerOpen, setPickerOpen] = useState(false)
  const todayISO = toISO(new Date())

  const monthLabel = new Date(viewYear, viewMonth).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay()
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()

  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]

  const dateISO = (d: number) => toISO(new Date(viewYear, viewMonth, d))

  const gotoPrev = () => { if (viewMonth === 0) { setViewMonth(11); setViewYear(y => y - 1) } else setViewMonth(m => m - 1) }
  const gotoNext = () => { if (viewMonth === 11) { setViewMonth(0); setViewYear(y => y + 1) } else setViewMonth(m => m + 1) }

  const handlePick = (d: number) => {
    const iso = dateISO(d)
    if (!from || (from && to)) {
      onChange(iso, '')
    } else {
      onChange(iso < from ? iso : from, iso < from ? from : iso)
    }
  }

  const gotoToday = () => {
    const t = new Date()
    setViewMonth(t.getMonth()); setViewYear(t.getFullYear())
    onChange(todayISO, todayISO)
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4">
      {/* Month header */}
      <div className="flex items-center justify-between mb-3">
        <button type="button" onClick={gotoPrev}
          className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="relative">
          <button type="button" onClick={() => setPickerOpen(p => !p)}
            className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-gray-100 transition-colors">
            <Calendar className="w-3.5 h-3.5 text-gray-400" />
            <span className="text-sm font-bold text-gray-900">{monthLabel}</span>
            <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${pickerOpen ? 'rotate-180' : ''}`} />
          </button>
          {pickerOpen && (
            <MonthYearDropdown
              year={viewYear} month={viewMonth}
              onChange={(y, m) => { setViewYear(y); setViewMonth(m) }}
              onClose={() => setPickerOpen(false)}
            />
          )}
        </div>
        <button type="button" onClick={gotoNext}
          className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Weekday header */}
      <div className="grid grid-cols-7 mb-1">
        {WEEKDAYS.map(w => (
          <div key={w} className="text-[10px] font-semibold text-gray-400 text-center py-1">{w}</div>
        ))}
      </div>

      {/* Day grid */}
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((d, i) => {
          if (d === null) return <div key={`empty-${i}`} />
          const iso = dateISO(d)
          const isStart = iso === from
          const isEnd = iso === to
          const inRange = !!from && !!to && iso > from && iso < to
          const isToday = iso === todayISO
          return (
            <div key={iso} className="flex items-center justify-center">
              <button type="button" onClick={() => handlePick(d)}
                className={`w-8 h-8 flex items-center justify-center text-xs rounded-full transition-colors ${
                  isStart || isEnd
                    ? 'bg-gray-800 text-white font-bold shadow-sm'
                    : inRange
                    ? 'bg-gray-100 text-gray-700 font-medium'
                    : isToday
                    ? 'border border-gray-400 text-gray-700 font-semibold'
                    : 'text-gray-700 hover:bg-gray-100'
                }`}>
                {d}
              </button>
            </div>
          )
        })}
      </div>

      {/* Footer — single full-width pill, matching the app's other pickers */}
      <div className="mt-3 pt-3 border-t border-gray-100">
        <button type="button" onClick={gotoToday}
          className="w-full py-2.5 rounded-full text-sm font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors">
          Jump to today
        </button>
      </div>
    </div>
  )
}

// ── Date Range Modal (centered dialog, real calendar grid instead of
// raw text date inputs) ──────────────────────────────────────────
function DateRangeModal({ from, to, onApply, onClose }: {
  from: string; to: string
  onApply: (from: string, to: string) => void
  onClose: () => void
}) {
  const [tempFrom, setTempFrom] = useState(from)
  const [tempTo, setTempTo] = useState(to)
  const today = new Date()

  const presets = [
    { label: 'Today', get: () => { const d = toISO(today); return [d, d] as [string,string] } },
    { label: 'Yesterday', get: () => { const d = new Date(today); d.setDate(d.getDate()-1); const s = toISO(d); return [s, s] as [string,string] } },
    { label: 'Last 7 days', get: () => { const s = new Date(today); s.setDate(s.getDate()-6); return [toISO(s), toISO(today)] as [string,string] } },
    { label: 'Last 30 days', get: () => { const s = new Date(today); s.setDate(s.getDate()-29); return [toISO(s), toISO(today)] as [string,string] } },
    { label: 'This month', get: () => { const s = new Date(today.getFullYear(), today.getMonth(), 1); return [toISO(s), toISO(today)] as [string,string] } },
  ]

  const isActivePreset = (f: string, t: string) => tempFrom === f && tempTo === t

  return createPortal(
    <div className="fixed top-0 left-0 w-screen h-[100dvh] bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gray-100 border border-gray-200 flex items-center justify-center">
              <CalendarDays className="w-5 h-5 text-gray-600" />
            </div>
            <div className="font-semibold text-gray-900 text-[14px]">Filter by date</div>
          </div>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1 min-h-0">
          <div>
            <div className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-2">Quick select</div>
            <div className="grid grid-cols-2 gap-2">
              {presets.map(p => {
                const [f, t] = p.get()
                const active = isActivePreset(f, t)
                return (
                  <button key={p.label} type="button"
                    onClick={() => { setTempFrom(f); setTempTo(t) }}
                    className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors text-left ${
                      active ? 'bg-gray-800 text-white border-gray-800' : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}>
                    {p.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-2">
              Pick a date {tempFrom && tempTo ? `— ${fmtRange(tempFrom, tempTo, ' to ')}` : ''}
            </div>
            <MiniCalendar from={tempFrom} to={tempTo} onChange={(f, t) => { setTempFrom(f); setTempTo(t) }} />
          </div>
        </div>

        <div className="px-6 py-5 border-t border-gray-100 flex items-center gap-3 flex-shrink-0">
          <button type="button" onClick={() => { setTempFrom(''); setTempTo('') }}
            className="flex-1 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors">
            Clear
          </button>
          <button type="button" onClick={() => { onApply(tempFrom, tempTo); onClose() }}
            className="flex-1 py-2.5 rounded-xl text-sm font-medium text-white bg-gray-800 hover:bg-gray-900 transition-colors">
            Apply
          </button>
        </div>
      </div>
    </div>, document.body
  )
}

// ── Date Range Trigger Button — plain icon + bold label + chevron, matching
// the calendar trigger style used on the Schedules page (no filled pill). ──
function DateRangeButton({ from, to, onClick }: { from: string; to: string; onClick: () => void }) {
  const label = !from && !to
    ? 'All dates'
    : from && to
      ? fmtRange(from, to)
      : from ? `From ${fmtLong(from)}` : `Until ${fmtLong(to)}`

  return (
    <button type="button" onClick={onClick}
      className="flex items-center gap-2 px-3 py-1.5 rounded-xl hover:bg-gray-100 transition-colors">
      <Calendar className="w-4 h-4 text-gray-400" />
      <span className="text-sm font-bold text-gray-900">{label}</span>
      <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
    </button>
  )
}

// ── Confirm Modal ──────────────────────────────────────────────
// ✅ NEW — admin reviews a visitor's GCash receipt and verifies / rejects it.
function PaymentReviewModal({ booking, onClose, onDone }: {
  booking: Booking; onClose: () => void; onDone: () => void
}) {
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const amount = bookingAmount(booking)
  const title = booking.promoId ? (booking.promoName ?? 'Bundle') : (booking.rideName ?? 'Attraction')

  const verify = async () => {
    setBusy(true)
    try {
      const r = await bookingApi.verifyPayment(booking.id)
      toast.success(r.data?.message ?? 'Payment verified.')
      onDone(); onClose()
    } catch (e: any) { toast.error(getErrorMessage(e, 'Could not verify the payment.')) }
    finally { setBusy(false) }
  }
  const reject = async () => {
    if (reason.trim().length < 3) { toast.error('Please give a short reason.'); return }
    setBusy(true)
    try {
      const r = await bookingApi.rejectPayment(booking.id, reason.trim())
      toast.success(r.data?.message ?? 'Payment rejected.')
      onDone(); onClose()
    } catch (e: any) { toast.error(getErrorMessage(e, 'Could not reject the payment.')) }
    finally { setBusy(false) }
  }

  return createPortal(
    <div className="fixed top-0 left-0 w-screen h-[100dvh] bg-black/50 z-[75] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-7 py-5 border-b border-gray-100 flex-shrink-0">
          <div>
            <div className="font-bold text-gray-900 text-base">Review GCash payment</div>
            <div className="font-mono text-[11px] text-gray-500">{booking.bookingCode}</div>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100"><X className="w-4 h-4" /></button>
        </div>

        <div className="overflow-y-auto flex-1 p-7 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <div className="text-[10px] font-medium text-gray-400 uppercase tracking-wide mb-2">Receipt screenshot</div>
            <ProofImage path={booking.paymentProofPath} className="w-full h-72" />
            <div className="text-[11px] text-gray-400 mt-1.5">Click the image to enlarge.</div>
          </div>
          <div className="space-y-4 text-sm">
            {[
              ['Visitor', booking.visitorName ?? '—'],
              ['Attraction', title],
              ['Amount due', `₱${amount.toFixed(2)}`],
              ['GCash reference', booking.paymentReference ?? '—'],
              ['Submitted', booking.paymentSubmittedAt ? new Date(booking.paymentSubmittedAt).toLocaleString('en-PH') : '—'],
            ].map(([k, v]) => (
              <div key={k}>
                <div className="text-[10px] font-medium text-gray-400 uppercase tracking-wide">{k}</div>
                <div className={`font-semibold text-gray-900 ${k === 'GCash reference' ? 'font-mono tracking-wide' : ''}`}>{v}</div>
              </div>
            ))}
            <div className="text-[11px] text-blue-800 bg-blue-50 border border-blue-100 rounded-xl p-3 leading-snug">
              Open the park's GCash account and confirm a payment of <strong>₱{amount.toFixed(2)}</strong> with this reference number before verifying.
            </div>
            {rejecting && (
              <div>
                <div className="text-[10px] font-medium text-gray-400 uppercase tracking-wide mb-1">Reason (sent to the visitor)</div>
                <textarea value={reason} onChange={e => setReason(e.target.value.slice(0, 300))} rows={3} autoFocus
                  placeholder="e.g. Amount does not match / reference not found"
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-100 focus:border-red-400" />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 px-7 py-4 border-t border-gray-100 flex-shrink-0">
          {rejecting ? (
            <>
              <button onClick={() => setRejecting(false)} disabled={busy} className="px-5 py-2.5 border border-gray-300 text-gray-700 rounded-full text-sm font-medium hover:bg-gray-50">Back</button>
              <button onClick={reject} disabled={busy}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-red-600 text-white rounded-full text-sm font-semibold hover:bg-red-700 disabled:opacity-60">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Confirm reject
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setRejecting(true)} disabled={busy}
                className="px-5 py-2.5 border border-red-200 text-red-600 rounded-full text-sm font-semibold hover:bg-red-50">Reject</button>
              <button onClick={verify} disabled={busy}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-emerald-600 text-white rounded-full text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Verify &amp; mark paid
              </button>
            </>
          )}
        </div>
      </div>
    </div>, document.body)
}

function ConfirmModal({ title, message, confirmLabel, danger, onConfirm, onCancel, loading }: {
  title: string; message: string; confirmLabel: string; danger?: boolean
  onConfirm: () => void; onCancel: () => void; loading?: boolean
}) {
  return createPortal(
    <div className="fixed top-0 left-0 w-screen h-[100dvh] bg-black/50 z-[70] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-7 sm:p-8 max-w-md w-full shadow-2xl">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-4 ${danger ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-600'}`}>
          {danger ? <XCircle className="w-6 h-6" /> : <CheckCircle2 className="w-6 h-6" />}
        </div>
        <div className="text-[15px] font-bold text-gray-900 mb-1">{title}</div>
        <div className="text-[12px] text-gray-500 mb-6">{message}</div>
        <div className="flex gap-2.5">
          <button onClick={onCancel} disabled={loading}
            className="flex-1 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50">
            Cancel
          </button>
          <button onClick={onConfirm} disabled={loading}
            className={`flex-1 py-2.5 rounded-xl text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60 ${
              danger ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : confirmLabel}
          </button>
        </div>
      </div>
    </div>, document.body
  )
}

export default function AdminBookingsPage() {
  // ✅ NEW — seed filter state from localStorage (if present) instead of
  // always starting blank, so a previously-applied filter survives a
  // reload/re-navigation. Read once, synchronously, at mount — avoids a
  // flash of the unfiltered list before the stored values kick in.
  const stored = loadStoredFilters()

  const [bookings, setBookings]     = useState<Booking[]>([])
  const [pagination, setPagination] = useState({ currentPage:1, totalPages:1, totalCount:0, pageSize:15 })
  const [params, setParams]         = useState<PaginationRequest>({ page:1, pageSize: stored.pageSize ?? 15, search:'' })
  const [statusFilter, setStatusFilter] = useState(stored.statusFilter ?? '')
  const [payFilter, setPayFilter]       = useState(stored.payFilter ?? '')
  const [dateFrom, setDateFrom]         = useState(stored.dateFrom ?? '')
  const [dateTo, setDateTo]             = useState(stored.dateTo ?? '')
  const [dateModalOpen, setDateModalOpen] = useState(false)
  const [loading, setLoading]           = useState(true)
  const [search, setSearch]             = useState('')
  const [exporting, setExporting]       = useState(false)
  const [exportFormat, setExportFormat] = useState<ExportFormat>('pdf')
  const [exportOpen, setExportOpen]     = useState(false)
  const { user } = useAuth()

  // ✅ NEW — bulk approve/reject: which Pending booking IDs on the current
  // page are checked, plus the confirm-modal target status ('Approved' or
  // 'Rejected') once the admin clicks one of the bulk action buttons.
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [bulkStatus, setBulkStatus]   = useState<'Approved' | 'Rejected' | null>(null)
  const [bulkLoading, setBulkLoading] = useState(false)

  // ✅ NEW — pressing the "Bundle · N attractions" pill on a bundle row
  // opens a modal listing that booking's locked-in included rides.
  const [viewBookingRides, setViewBookingRides] = useState<Booking | null>(null)

  // confirm modals
  const [approveTarget, setApproveTarget] = useState<Booking | null>(null)
  const [rejectTarget, setRejectTarget]   = useState<Booking | null>(null)
  const [actionLoading, setActionLoading] = useState(false)
  // ✅ NEW — GCash receipt review
  const [paymentTarget, setPaymentTarget] = useState<Booking | null>(null)

  useEffect(() => { fetchBookings() }, [params, statusFilter, payFilter, dateFrom, dateTo])

  // Persist whenever a filter changes — deliberately excludes `search` and
  // `params.page`, which reset naturally and shouldn't "stick" the way a
  // status/date filter should.
  useEffect(() => {
    saveStoredFilters({
      statusFilter, payFilter, dateFrom, dateTo,
      pageSize: params.pageSize ?? 15,
    })
  }, [statusFilter, payFilter, dateFrom, dateTo, params.pageSize])

  // Selection shouldn't survive a page change/filter change/refetch — a
  // checked row that silently scrolled off-page and got bulk-actioned
  // anyway would be a nasty surprise.
  useEffect(() => { setSelectedIds(new Set()) }, [bookings])

  // ✅ FIXED (again) — was window.scrollTo(), a no-op since AdminLayout's
  // real scroll container is #admin-scroll-area, not the window. Then
  // switched away from el.scrollTo({behavior:'smooth'}) too, since that JS
  // API doesn't reliably animate on non-body scroll containers on some
  // mobile browsers and was silently doing nothing on phones. Setting
  // scrollTop directly always works; the container's own `scroll-smooth`
  // CSS class (AdminLayout.tsx) animates it wherever that's supported.
  useEffect(() => {
    const el = document.getElementById('admin-scroll-area')
    if (el) el.scrollTop = 0
    // ✅ FIXED (again, mobile) — see Logs.tsx for the full explanation.
    window.scrollTo(0, 0)
    document.documentElement.scrollTop = 0
    document.body.scrollTop = 0
  }, [params.page])

  // Runs automatically in the background, no button needed. Marks expired
  // schedules Completed and unpaid Approved bookings Missed, then silently
  // refreshes the list. Repeats every minute so statuses stay current even
  // if the admin leaves this page open.
  useEffect(() => {
    let cancelled = false
    const runAutomation = async () => {
      try {
        await api.put('/api/schedule/auto-complete')
        await api.put('/api/booking/auto-flag-missed')
      } catch {
        // silent — background sync shouldn't interrupt the admin with errors
      }
      if (!cancelled) fetchBookings()
    }
    runAutomation()
    const interval = setInterval(runAutomation, 60000)
    return () => { cancelled = true; clearInterval(interval) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ✅ FIXED — Status and Payment used to be glued onto the search string
  // (`[search, statusFilter, payFilter].join(' ')`), which the backend then
  // matched with a single LIKE '%...%'. That's why "Payment: Paid" was
  // pulling in "Unpaid" rows too — "Unpaid" contains "Paid" as a substring,
  // so the LIKE matched both. Status and payment are now sent as their own
  // query params and matched with exact equality server-side (see
  // BookingFilterRequest / BookingRepository.GetAllAsync). Date range is
  // now also sent to the server instead of only being filtered client-side,
  // so pagination totals stay correct when a range is applied.
  const fetchBookings = async () => {
    setLoading(true)
    try {
      const res = await api.get('/api/booking', {
        params: {
          ...params,
          status: statusFilter || undefined,
          ...payParams(payFilter),
          fromDate: dateFrom || undefined,
          toDate: dateTo || undefined,
        }
      })
      const d = res.data?.data?.data ?? res.data?.data ?? res.data ?? []
      setBookings(Array.isArray(d) ? d : [])
      const pg = res.data?.data?.pagination ?? res.data?.pagination
      if (pg) setPagination(pg)
    } catch (e: any) { toast.error(getErrorMessage(e, 'Failed to load bookings.')) }
    finally { setLoading(false) }
  }

  const doApprove = async () => {
    if (!approveTarget) return
    setActionLoading(true)
    try {
      await api.put(`/api/booking/${approveTarget.id}/status`, { status: 'Approved' })
      toast.success('Booking approved.')
      setApproveTarget(null); fetchBookings()
    } catch (e: any) { toast.error(getErrorMessage(e, 'Failed to approve.')) }
    finally { setActionLoading(false) }
  }

  const doReject = async () => {
    if (!rejectTarget) return
    setActionLoading(true)
    try {
      await api.put(`/api/booking/${rejectTarget.id}/status`, { status: 'Rejected' })
      toast.success('Booking rejected.')
      setRejectTarget(null); fetchBookings()
    } catch (e: any) { toast.error(getErrorMessage(e, 'Failed to reject.')) }
    finally { setActionLoading(false) }
  }

  // ✅ NEW — bulk approve/reject every currently-selected (Pending) booking
  // in one request. The backend processes each ID independently and
  // reports a per-row failure reason instead of failing the whole batch,
  // so the toast can say e.g. "4 approved, 1 skipped" instead of an
  // all-or-nothing result.
  const doBulkAction = async () => {
    if (!bulkStatus || selectedIds.size === 0) return
    setBulkLoading(true)
    try {
      const res = await api.put('/api/booking/bulk-status', {
        bookingIds: Array.from(selectedIds),
        status: bulkStatus,
      })
      const data = res.data?.data ?? res.data
      const failures: { bookingId: number; reason: string }[] = data?.failures ?? []
      if (failures.length === 0) {
        toast.success(`${data?.successCount ?? selectedIds.size} booking(s) ${bulkStatus.toLowerCase()}.`)
      } else {
        toast.error(`${data?.successCount ?? 0} ${bulkStatus.toLowerCase()}, ${failures.length} skipped: ${failures[0].reason}`)
      }
      setBulkStatus(null)
      setSelectedIds(new Set())
      fetchBookings()
    } catch (e: any) { toast.error(getErrorMessage(e, `Failed to ${bulkStatus.toLowerCase()} the selected bookings.`)) }
    finally { setBulkLoading(false) }
  }

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const pendingOnPage = bookings.filter(b => b.status === 'Pending')
  const allPendingSelected = pendingOnPage.length > 0 && pendingOnPage.every(b => selectedIds.has(b.id))

  const toggleSelectAllPending = () => {
    setSelectedIds(allPendingSelected ? new Set() : new Set(pendingOnPage.map(b => b.id)))
  }

  // ✅ NEW — CSV export. Re-fetches with the current filters (not just the
  // loaded page) at a large page size so the export reflects "everything
  // matching these filters," not just the 15/25/50 rows currently on
  // screen, then hands the rows to the shared exportReport helpers.
  const exportFiltersSummary = [
    statusFilter && `Status: ${statusFilter}`,
    payFilter && `Payment: ${payFilter}`,
    params.search && `Search: "${params.search}"`,
    (dateFrom || dateTo) && `Date: ${dateFrom || '…'} to ${dateTo || '…'}`,
  ].filter(Boolean).join('  ·  ') || 'None (all bookings)'

  const doExport = async (format: ExportFormat) => {
    setExporting(true)
    try {
      // ✅ FIXED — was a single request with pageSize: 5000, but the backend
      // clamps PageSize to a hard max of 100 (see PaginationRequest.cs), so
      // anything past the first 100 matching rows was silently dropped from
      // the export. Now pages through every page at the backend's max page
      // size and concatenates the results, so the CSV covers every booking
      // matching the current filters, not just the first page's worth.
      const rows: Booking[] = []
      let page = 1
      const pageSize = 100
      while (true) {
        const res = await api.get('/api/booking', {
          params: {
            page, pageSize, search: params.search,
            status: statusFilter || undefined,
            ...payParams(payFilter),
            fromDate: dateFrom || undefined,
            toDate: dateTo || undefined,
          }
        })
        const batch: Booking[] = res.data?.data?.data ?? res.data?.data ?? res.data ?? []
        rows.push(...batch)
        const totalPages: number = res.data?.data?.pagination?.totalPages ?? res.data?.pagination?.totalPages ?? 1
        if (batch.length < pageSize || page >= totalPages) break
        page++
      }
      if (rows.length === 0) { setExportOpen(false); toast.error('No bookings match the current filters.'); return }

      const rowNo = new Map(rows.map((r, i) => [r, i + 1]))
      const columns: ReportColumn<Booking>[] = [
        { header: 'No.', width: 8, value: r => rowNo.get(r) },
        { header: 'Booking Code', width: 24, value: r => r.bookingCode },
        { header: 'Visitor', width: 24, value: r => r.visitorName },
        { header: 'Username', width: 20, value: r => r.visitorUsername },
        { header: 'Contact Number', width: 16, value: r => r.visitorContactNumber },
        { header: 'Attraction / Bundle', width: 28, value: r => r.promoId ? r.promoName : r.rideName },
        { header: 'Schedule Date', width: 16, value: r => r.promoId ? r.includedRides?.[0]?.scheduleDate : r.scheduleDate },
        { header: 'Price', width: 14, numFmt: '"₱"#,##0.00',
          total: true, value: r => Number(r.promoId ? r.paymentAmount : r.ridePrice) || 0 },
        { header: 'Status', breakdown: true, width: 14, value: r => r.status },
        { header: 'Payment Status', breakdown: true, width: 16, value: r => r.paymentStatus },
        { header: 'Payment Method', width: 16, value: r => r.paymentMethod === 'GCash' ? `GCash${r.paymentReference ? ' (' + r.paymentReference + ')' : ''}` : 'On-site' },
      ]
      const meta = { title: 'Bookings Report', filters: exportFiltersSummary, preparedBy: user?.fullName ?? 'Admin' }
      const base = `amuseflow-bookings-${toISO(new Date())}`
      if (format === 'xlsx') await exportReportExcel(base, rows, columns, meta)
      else if (format === 'pdf') await exportReportPdf(base, rows, columns, meta)
      setExportOpen(false)
      toast.success(`Exported ${rows.length} booking${rows.length === 1 ? '' : 's'} — downloaded successfully.`)
    } catch (e: any) { toast.error(getErrorMessage(e, 'Failed to export bookings.')) }
    finally { setExporting(false) }
  }

  // ✅ CHANGED — was one click-to-read per row. Now matches an app-icon
  // badge instead: opening the Bookings page bulk-marks EVERY unread
  // booking as read in one shot (fires once on mount). The rows on THIS
  // render still show their red "New" highlight from the data already
  // fetched — it's the sidebar badge (and any later refetch) that clears.
  useEffect(() => {
    api.put('/api/booking/mark-all-read').catch(() => {})
  }, [])

  return (
    <div className="p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Manage bookings</h1>
          <p className="text-sm text-gray-500 mt-1">Approve, reject and view all attraction reservations.</p>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-2xl shadow-sm">
        {/* Filters */}
        <div className="px-4 sm:px-5 py-4 border-b border-gray-100 flex items-center gap-3 flex-wrap rounded-t-2xl">
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4 pointer-events-none" />
            <input value={search}
              onChange={e => { setSearch(e.target.value); setParams(p => ({ ...p, search: e.target.value, page: 1 })) }}
              placeholder="Search by code, visitor, attraction..."
              className="pl-9 pr-4 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-300 w-full sm:w-56 bg-gray-50" />
          </div>

          {/* Status filter */}
          <FilterDropdown
            label="Status" allLabel="All statuses"
            options={STATUS_OPTS} dots={STATUS_DOT}
            value={statusFilter}
            onChange={v => { setStatusFilter(v); setParams(p => ({ ...p, page: 1 })) }}
            accent="emerald"
          />

          {/* Payment filter */}
          <FilterDropdown
            label="Payment" allLabel="All payment"
            options={PAY_OPTS} dots={PAY_DOT}
            value={payFilter}
            onChange={v => { setPayFilter(v); setParams(p => ({ ...p, page: 1 })) }}
            accent="emerald"
          />

          {/* Date range — opens a centered modal, no dropdown */}
          <DateRangeButton
            from={dateFrom} to={dateTo}
            onClick={() => setDateModalOpen(true)}
          />

          {/* Export — opens a confirm modal (format choice + summary) first;
              the actual fetch-all-pages + download runs only on confirm. */}
          <ExportMenu disabled={exporting} onSelect={f => { setExportFormat(f); setExportOpen(true) }}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-60 transition-colors" />
        </div>

        {/* ✅ NEW — bulk action toolbar, only shown once at least one Pending
            row is checked. */}
        {selectedIds.size > 0 && (
          <div className="px-4 sm:px-5 py-3 border-b border-gray-100 bg-emerald-50 flex items-center gap-3 flex-wrap">
            <span className="text-xs font-semibold text-emerald-800">
              {selectedIds.size} booking{selectedIds.size === 1 ? '' : 's'} selected
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button type="button" onClick={() => setBulkStatus('Approved')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-green-600 hover:bg-green-700 text-white transition-colors">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Approve selected
              </button>
              <button type="button" onClick={() => setBulkStatus('Rejected')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors">
                <XCircle className="w-3.5 h-3.5" />
                Reject selected
              </button>
              <button type="button" onClick={() => setSelectedIds(new Set())}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-500 hover:bg-gray-100 transition-colors">
                Clear
              </button>
            </div>
          </div>
        )}

        <div className="overflow-hidden rounded-b-2xl">
        {/* List */}
        {loading ? (
          // ✅ CHANGED — was a centered spinner; now skeleton rows matching
          // the real row shape, sized to the current page size, so paging/
          // filtering doesn't blank the whole list.
          <div className="divide-y divide-gray-300">
            {Array.from({ length: params.pageSize ?? 15 }).map((_, i) => <BookingRowSkeleton key={i} />)}
          </div>
        ) : bookings.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-gray-400">
            <Ticket className="w-14 h-14 mb-3 text-gray-200" />
            <div className="font-semibold text-gray-500">No bookings found</div>
            <div className="text-xs mt-1">Try adjusting your filters.</div>
          </div>
        ) : (
          <>
            {/* ✅ NEW — "select all pending on this page" header row, only
                shown once there's at least one Pending booking to select. */}
            {pendingOnPage.length > 0 && (
              <div className="flex items-center gap-2 px-4 sm:px-5 py-2 bg-gray-50 border-b border-gray-100">
                <button type="button" onClick={toggleSelectAllPending}
                  className="flex items-center gap-2 text-xs font-medium text-gray-500 hover:text-gray-700 transition-colors">
                  {allPendingSelected ? <CheckSquare className="w-4 h-4 text-emerald-600" /> : <Square className="w-4 h-4" />}
                  Select all {pendingOnPage.length} pending on this page
                </button>
              </div>
            )}
            <div className="divide-y divide-gray-300">
              {bookings.map(b => (
                <div key={b.id}
                  className={`relative flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-4 px-4 sm:px-5 py-4 transition-colors group ${
                    !b.isRead ? 'bg-red-50/60' : 'hover:bg-gray-50/60'
                  }`}>
                  {!b.isRead && <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-red-500" />}
                  <div className="flex items-center gap-3 lg:contents">
                    {/* ✅ NEW — bulk-select checkbox, only actionable for
                        Pending bookings (everything else has no bulk action
                        to apply), but keeps its slot for row alignment. */}
                    <div className="flex-shrink-0 w-5">
                      {b.status === 'Pending' && (
                        <button type="button" onClick={() => toggleSelect(b.id)} aria-label="Select booking"
                          className="text-gray-400 hover:text-emerald-600 transition-colors">
                          {selectedIds.has(b.id) ? <CheckSquare className="w-4 h-4 text-emerald-600" /> : <Square className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                    {/* Avatar */}
                    <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-sm flex-shrink-0">
                      {b.visitorName?.split(' ').map((n: string) => n[0]).join('').slice(0,2).toUpperCase()}
                    </div>

                    {/* Visitor + booking code */}
                    <div className="flex-1 lg:w-40 lg:flex-shrink-0 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <div className="font-semibold text-gray-900 text-sm truncate">{b.visitorName}</div>
                        {!b.isRead && (
                          <span className="flex-shrink-0 px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[9px] font-bold uppercase tracking-wide">New</span>
                        )}
                      </div>
                      <div className="text-[10px] text-gray-400">@{b.visitorUsername}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="font-mono text-xs text-gray-700 bg-gray-200 px-2 py-1 rounded font-semibold">{maskCode(b.bookingCode)}</span>
                        {b.visitorContactNumber ? (
                        <span className="flex items-center gap-1 text-xs text-cyan-700 bg-cyan-100 px-2 py-1 rounded font-semibold">
                          <Phone className="w-3 h-3" />{b.visitorContactNumber}
                        </span>
                        ) : (
                          <span className="flex items-center gap-1 text-xs text-gray-400 bg-gray-100 px-2 py-1 rounded font-medium italic">
                            <Phone className="w-3 h-3" />No number
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Ride / Promo info */}
                  <div className="flex-1 min-w-0">
                  {b.promoId ? (
                    <>
                      <div className="flex items-center gap-2 mb-0.5">
                        <BadgePercent className="w-3.5 h-3.5 text-pink-500 flex-shrink-0" />
                        <span className="font-medium text-gray-900 text-sm truncate">{b.promoName}</span>
                        {/* ✅ CHANGED — was a static badge; now pressable,
                            opening a modal with the full included-rides list,
                            matching the same pill-opens-modal pattern used on
                            Admin Promos.tsx. */}
                        <button type="button"
                          onClick={() => setViewBookingRides(b)}
                          className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-pink-50 text-pink-700 text-[10px] font-semibold border border-pink-100 flex-shrink-0 hover:bg-pink-100 transition-colors">
                          Bundle · {b.includedRides?.length ?? 0} attractions
                        </button>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-gray-400 flex-wrap">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" />{b.includedRides?.[0]?.scheduleDate ?? '—'}
                        </span>
                        {/* ✅ NEW — IncludedRides is now ordered by CallTime
                            server-side, so [0] is always the earliest ride
                            in the bundle. */}
                        <CallTimeBadge time={b.includedRides?.[0]?.callTime} className="text-[10px] px-2 py-0.5" label="First ride call time" />
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 mb-0.5">
                        <FerrisWheel className="w-3.5 h-3.5 text-indigo-500 flex-shrink-0" />
                        <span className="font-medium text-gray-900 text-sm truncate">{b.rideName}</span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-gray-400 flex-wrap">
                        <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{b.scheduleDate}</span>
                        <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {b.startTime ? `${fmtTime(b.startTime)} – ${fmtTime(b.endTime)}` : '—'}
                        </span>
                        <CallTimeBadge time={b.callTime} />
                      </div>
                    </>
                  )}
                  </div>

                  <div className="flex items-center justify-between lg:justify-end gap-3 lg:gap-4">
                    {/* Price */}
                    <div className="text-left lg:text-right flex-shrink-0">
                      <div className="font-bold text-gray-900 text-sm">₱{fmt(b.promoId ? b.paymentAmount : b.ridePrice)}</div>
                    </div>

                    {/* Badges */}
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                    <Badge label={b.status} />
                    <Badge label={b.paymentStatus} />
                    {(b.paymentMethod === 'GCash' || b.paymentProofStatus === 'ForVerification' || b.paymentProofStatus === 'Rejected') && (
                      <span title={b.paymentReference ? `GCash ref ${b.paymentReference}` : undefined}
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${paymentMethodTone(b)}`}>
                        {paymentMethodLabel(b)}
                      </span>
                    )}
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 flex-shrink-0 lg:min-w-[140px] justify-end">
                      {b.paymentProofStatus === 'ForVerification' && b.paymentStatus === 'Unpaid' && (
                        <button onClick={() => setPaymentTarget(b)} title="Review GCash payment"
                          className="flex items-center gap-1.5 px-3 h-8 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-xl text-[11px] font-semibold transition-colors">
                          <Receipt className="w-3.5 h-3.5" /> Review
                        </button>
                      )}
                      {b.status === 'Pending' ? (
                        <>
                          <button onClick={() => setApproveTarget(b)} title="Approve"
                            className="flex items-center justify-center w-8 h-8 bg-green-50 text-green-600 hover:bg-green-100 border border-green-200 rounded-xl transition-colors">
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                          <button onClick={() => setRejectTarget(b)} title="Reject"
                            className="flex items-center justify-center w-8 h-8 bg-white text-red-600 hover:bg-red-50 border border-red-200 rounded-xl transition-colors">
                            <XCircle className="w-4 h-4" />
                          </button>
                        </>
                      ) : !(b.paymentProofStatus === 'ForVerification' && b.paymentStatus === 'Unpaid') ? (
                        <span className="text-xs text-gray-300 italic">No action</span>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-t border-gray-100 bg-gray-50 flex-wrap gap-2">
              <span className="text-xs text-gray-500">
                Showing <strong>{bookings.length}</strong> of <strong>{pagination.totalCount}</strong>
              </span>
              <div className="flex items-center gap-1">
                <button onClick={() => setParams(p => ({ ...p, page: (p.page ?? 1) - 1 }))}
                  disabled={(params.page ?? 1) <= 1}
                  className="flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-100 disabled:opacity-40 transition-colors">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                {Array.from({ length: Math.min(5, pagination.totalPages) }, (_, i) => {
                  const cur = params.page ?? 1
                  return Math.max(1, cur - 2) + i
                }).filter(p => p <= pagination.totalPages).map(p => (
                  <button key={p} onClick={() => setParams(prev => ({ ...prev, page: p }))}
                    className={`flex items-center justify-center w-8 h-8 rounded-lg border text-xs font-medium transition-colors ${
                      p === (params.page ?? 1) ? 'bg-emerald-500 text-white border-emerald-500' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-100'
                    }`}>{p}</button>
                ))}
                <button onClick={() => setParams(p => ({ ...p, page: (p.page ?? 1) + 1 }))}
                  disabled={(params.page ?? 1) >= pagination.totalPages}
                  className="flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-100 disabled:opacity-40 transition-colors">
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <select value={params.pageSize ?? 15}
                onChange={e => setParams(p => ({ ...p, pageSize: Number(e.target.value), page: 1 }))}
                className="border border-gray-300 rounded-lg px-2 py-1 text-xs focus:outline-none">
                {[10,15,25,50].map(n => <option key={n} value={n}>{n} / page</option>)}
              </select>
            </div>
          </>
        )}
        </div>
      </div>

      <ExportModal
        open={exportOpen}
        format={exportFormat}
        entityLabel="bookings"
        filtersSummary={exportFiltersSummary}
        fileBase={`amuseflow-bookings-${toISO(new Date())}`}
        loading={exporting}
        onConfirm={doExport}
        onCancel={() => setExportOpen(false)}
      />

      {paymentTarget && (
        <PaymentReviewModal booking={paymentTarget} onClose={() => setPaymentTarget(null)} onDone={() => fetchBookings()} />
      )}

      {/* Confirm Approve */}
      {approveTarget && (
        <ConfirmModal
          title="Approve booking?"
          message={`Approve ${approveTarget.visitorName}'s booking for "${approveTarget.promoId ? approveTarget.promoName : approveTarget.rideName}"?`}
          confirmLabel="Yes, approve"
          onConfirm={doApprove}
          onCancel={() => setApproveTarget(null)}
          loading={actionLoading}
        />
      )}

      {/* Confirm Reject */}
      {rejectTarget && (
        <ConfirmModal
          title="Reject booking?"
          message={`Reject ${rejectTarget.visitorName}'s booking for "${rejectTarget.promoId ? rejectTarget.promoName : rejectTarget.rideName}"?`}
          confirmLabel="Yes, reject"
          danger
          onConfirm={doReject}
          onCancel={() => setRejectTarget(null)}
          loading={actionLoading}
        />
      )}

      {/* Confirm Bulk Approve/Reject */}
      {bulkStatus && (
        <ConfirmModal
          title={`${bulkStatus} ${selectedIds.size} booking${selectedIds.size === 1 ? '' : 's'}?`}
          message={`This will ${bulkStatus.toLowerCase()} ${selectedIds.size} selected pending booking${selectedIds.size === 1 ? '' : 's'}. Visitors will be notified.`}
          confirmLabel={`Yes, ${bulkStatus.toLowerCase()}`}
          danger={bulkStatus === 'Rejected'}
          onConfirm={doBulkAction}
          onCancel={() => setBulkStatus(null)}
          loading={bulkLoading}
        />
      )}

      {dateModalOpen && (
        <DateRangeModal
          from={dateFrom} to={dateTo}
          onApply={(f, t) => { setDateFrom(f); setDateTo(t); setParams(p => ({ ...p, page: 1 })) }}
          onClose={() => setDateModalOpen(false)}
        />
      )}

      {viewBookingRides && (
        <BookingRidesModal
          name={viewBookingRides.promoName ?? 'Bundle'}
          promoDate={viewBookingRides.includedRides?.[0]?.scheduleDate}
          rides={viewBookingRides.includedRides ?? []}
          onClose={() => setViewBookingRides(null)}
        />
      )}
    </div>
  )
}
