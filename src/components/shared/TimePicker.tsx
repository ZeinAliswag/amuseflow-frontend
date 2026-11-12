import { ChevronDown, Clock } from 'lucide-react'

// Shared 12-hour spinner time picker (extracted from admin/Schedules.tsx so the
// Settings → Operating Hours section uses the exact same control).
function SpinnerDigit({ value, onUp, onDown, label, disableUp, disableDown }: {
  value: string; onUp: () => void; onDown: () => void; label: string
  disableUp?: boolean; disableDown?: boolean
}) {
  return (
    <div className="flex flex-col items-center">
      <button type="button" onClick={onUp} disabled={disableUp} tabIndex={-1}
        className={`w-8 h-5 flex items-center justify-center rounded-t-md transition-colors ${
          disableUp ? 'text-gray-200 cursor-not-allowed' : 'text-gray-400 hover:text-emerald-600 hover:bg-emerald-50'
        }`}>
        <ChevronDown className="w-3.5 h-3.5 rotate-180" />
      </button>
      <div
        onWheel={e => { e.preventDefault(); e.deltaY < 0 ? onUp() : onDown() }}
        className="w-10 text-center text-lg font-bold text-gray-900 select-none py-0.5 cursor-ns-resize"
        title={`Scroll to change ${label}`}>
        {value}
      </div>
      <button type="button" onClick={onDown} disabled={disableDown} tabIndex={-1}
        className={`w-8 h-5 flex items-center justify-center rounded-b-md transition-colors ${
          disableDown ? 'text-gray-200 cursor-not-allowed' : 'text-gray-400 hover:text-emerald-600 hover:bg-emerald-50'
        }`}>
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}

export function TimePicker({ value, onChange, accent = 'emerald', minTime, maxTime }: {
  value: string; onChange: (v: string) => void; accent?: 'emerald' | 'red'; minTime?: string
  // ✅ NEW — ceiling (the park's closing time). Together with minTime (today's
  // clock and/or the park's opening time) this defines the only window of
  // times that can be dialled in: nothing earlier than minTime or later than
  // maxTime can be selected or even reached with the arrows.
  maxTime?: string
}) {
  const parse24 = (v: string) => {
    if (!v) return { hour12: 12, minute: 0, period: 'AM' as 'AM'|'PM' }
    const [hStr, mStr] = v.split(':')
    let h = parseInt(hStr, 10)
    const m = parseInt(mStr, 10)
    const period: 'AM'|'PM' = h >= 12 ? 'PM' : 'AM'
    let hour12 = h % 12
    if (hour12 === 0) hour12 = 12
    return { hour12, minute: m, period }
  }

  // ✅ NEW — an empty picker used to show 12:00 AM, i.e. a time far outside
  // the allowed window. It now starts at the earliest allowed time instead
  // (the park's opening, or "now" when scheduling for today).
  const { hour12, minute, period } = parse24(value || minTime || '')

  const to24 = (h12: number, m: number, p: 'AM'|'PM') => {
    let h = h12 % 12
    if (p === 'PM') h += 12
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`
  }

  // ── Floor enforcement — when scheduling for today, the caller passes
  // minTime = the current "HH:mm". Both strings are 24-hour zero-padded,
  // so plain string comparison tells us if a candidate time is too early. ──
  const clampToMin = (h12: number, m: number, p: 'AM'|'PM') => {
    const candidate = to24(h12, m, p)
    if (minTime && candidate < minTime) return onChange(minTime)
    if (maxTime && candidate > maxTime) return onChange(maxTime)
    onChange(candidate)
  }

  const atFloor = !!minTime && to24(hour12, minute, period) <= minTime
  // Only meaningful once a value is chosen (an empty picker renders 12:00 AM).
  const atCeiling = !!maxTime && to24(hour12, minute, period) >= maxTime

  const bumpHour = (delta: number) => {
    if (delta < 0 && atFloor) return
    if (delta > 0 && atCeiling) return
    let h = hour12 + delta
    if (h > 12) h = 1
    if (h < 1) h = 12
    clampToMin(h, minute, period)
  }
  const bumpMinute = (delta: number) => {
    if (delta < 0 && atFloor) return
    if (delta > 0 && atCeiling) return
    let m = minute + delta
    if (m > 59) m = 0
    if (m < 0) m = 59
    clampToMin(hour12, m, period)
  }

  // A whole AM/PM half can be entirely in the past today (e.g. it's
  // 4:32 PM, so AM is off the table) — disable the button instead of
  // letting it silently snap back to the floor.
  const periodDisabled = (p: 'AM'|'PM') => {
    const latestInPeriod = p === 'AM' ? '11:59' : '23:59'
    const earliestInPeriod = p === 'AM' ? '00:00' : '12:00'
    if (minTime && latestInPeriod < minTime) return true     // whole half is before the window
    if (maxTime && earliestInPeriod > maxTime) return true   // whole half is after the window
    return false
  }

  const selectPeriod = (p: 'AM'|'PM') => {
    if (periodDisabled(p)) return
    clampToMin(hour12, minute, p)
  }

  const ring = accent === 'red' ? 'focus-within:ring-red-300' : 'focus-within:ring-emerald-300'
  const iconColor = accent === 'red' ? 'text-red-400' : 'text-gray-400'
  const periodActive = accent === 'red' ? 'bg-red-600' : 'bg-emerald-600'

  return (
    <div className={`flex items-center gap-2 border border-gray-300 rounded-lg px-3 py-1.5 bg-white focus-within:ring-2 ${ring} w-fit`}>
      <Clock className={`w-4 h-4 flex-shrink-0 ${iconColor}`} />

      <SpinnerDigit value={String(hour12).padStart(2,'0')} label="hour"
        onUp={() => bumpHour(1)} onDown={() => bumpHour(-1)} disableUp={atCeiling} disableDown={atFloor} />

      <span className="text-gray-300 font-bold">:</span>

      <SpinnerDigit value={String(minute).padStart(2,'0')} label="minute"
        onUp={() => bumpMinute(1)} onDown={() => bumpMinute(-1)} disableUp={atCeiling} disableDown={atFloor} />

      <div className="flex flex-col gap-0.5 ml-1">
        {(['AM','PM'] as const).map(p => {
          const disabled = periodDisabled(p)
          return (
            <button key={p} type="button" onClick={() => selectPeriod(p)}
              disabled={disabled}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                disabled
                  ? 'bg-gray-50 text-gray-300 cursor-not-allowed'
                  : period === p ? `${periodActive} text-white` : 'bg-gray-100 text-gray-500 hover:text-gray-700'
              }`}>
              {p}
            </button>
          )
        })}
      </div>
    </div>
  )
}
