// ✅ NEW — GCash proof-of-payment UI shared by Visitor (upload) and Admin (review).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Copy, Check, ImagePlus, Loader2, Smartphone, ZoomIn, ShieldCheck } from 'lucide-react'
import toast from 'react-hot-toast'
import { bookingApi } from '../../services/api'
import type { Booking } from '../../types'

const BASE_URL = import.meta.env.VITE_API_BASE_URL

export function proofUrl(path?: string | null) {
  if (!path) return null
  if (path.startsWith('http')) return path
  return `${BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`
}

export const REF_RE = /^[A-Z0-9]{8,30}$/

export function bookingAmount(b: Booking) {
  return Number(b.promoId ? b.paymentAmount : (b.ridePrice ?? b.paymentAmount) ?? 0)
}

// Compact label for lists / badges.
export function paymentMethodLabel(b: Pick<Booking, 'paymentStatus' | 'paymentMethod' | 'paymentProofStatus'>) {
  if (b.paymentStatus === 'Paid') return b.paymentMethod === 'GCash' ? 'Paid · GCash' : 'Paid · On-site'
  if (b.paymentProofStatus === 'ForVerification') return 'GCash · For verification'
  if (b.paymentProofStatus === 'Rejected') return 'GCash · Rejected'
  return 'Pay on-site'
}

export function paymentMethodTone(b: Pick<Booking, 'paymentStatus' | 'paymentProofStatus'>) {
  if (b.paymentStatus === 'Paid') return 'bg-green-100 text-green-700'
  if (b.paymentProofStatus === 'ForVerification') return 'bg-blue-100 text-blue-700'
  if (b.paymentProofStatus === 'Rejected') return 'bg-red-100 text-red-700'
  return 'bg-amber-100 text-amber-700'
}

// Thumbnail that opens the full receipt.
export function ProofImage({ path, className = '' }: { path?: string | null; className?: string }) {
  const [zoom, setZoom] = useState(false)
  const url = proofUrl(path)
  if (!url) return null
  return (
    <>
      <button type="button" onClick={() => setZoom(true)}
        className={`relative group block rounded-xl overflow-hidden border border-gray-200 bg-gray-50 ${className}`}>
        <img src={url} alt="GCash receipt" className="w-full h-full object-cover" />
        <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
          <ZoomIn className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
        </span>
      </button>
      {zoom && createPortal(
        <div className="fixed top-0 left-0 w-screen h-[100dvh] bg-black/80 z-[120] flex items-center justify-center p-4" onClick={() => setZoom(false)}>
          <button className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20">
            <X className="w-5 h-5" />
          </button>
          <img src={url} alt="GCash receipt" className="max-w-full max-h-full rounded-xl shadow-2xl object-contain" onClick={e => e.stopPropagation()} />
        </div>, document.body)}
    </>
  )
}

export function GcashPayModal({ booking, onClose, onDone }: {
  booking: Booking; onClose: () => void; onDone: (updated: Booking) => void
}) {
  const [info, setInfo] = useState<{ gcashNumber: string; gcashAccountName: string } | null>(null)
  const [reference, setReference] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const [touched, setTouched] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const amount = bookingAmount(booking)

  useEffect(() => {
    bookingApi.getPaymentInfo()
      .then(r => setInfo(r.data?.data ?? null))
      .catch(() => setInfo(null))
  }, [])

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const pick = (f?: File | null) => {
    if (!f) return
    const okType = /^image\/(jpe?g|png|webp|heic|heif)$/i.test(f.type) || /\.(heic|heif)$/i.test(f.name)
    if (!okType) { toast.error('Please choose a JPG, PNG, WEBP or HEIC screenshot.'); return }
    if (f.size > 10 * 1024 * 1024) { toast.error('Screenshot must be 10 MB or smaller.'); return }
    if (preview) URL.revokeObjectURL(preview)
    setFile(f); setPreview(URL.createObjectURL(f))
  }

  const refOk = REF_RE.test(reference)
  const canSubmit = refOk && !!file && !saving

  const copyNumber = async () => {
    if (!info?.gcashNumber) return
    try { await navigator.clipboard.writeText(info.gcashNumber.replace(/\s/g, '')); setCopied(true); setTimeout(() => setCopied(false), 1500) }
    catch { toast.error('Could not copy. Please type the number manually.') }
  }

  const submit = async () => {
    setTouched(true)
    if (!canSubmit || !file) return
    setSaving(true)
    try {
      const res = await bookingApi.submitPaymentProof(booking.id, reference, file)
      toast.success(res.data?.message ?? 'Payment submitted.')
      onDone(res.data?.data as Booking)
      onClose()
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? 'Could not submit your payment.')
    } finally { setSaving(false) }
  }

  return createPortal(
    <div className="fixed top-0 left-0 w-screen h-[100dvh] bg-black/50 z-[95] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center"><Smartphone className="w-5 h-5" /></div>
            <div>
              <div className="font-bold text-gray-900 text-sm">Pay with GCash</div>
              <div className="font-mono text-[11px] text-gray-500">{booking.bookingCode}</div>
            </div>
          </div>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100"><X className="w-4 h-4" /></button>
        </div>

        <div className="overflow-y-auto flex-1 p-6 space-y-5">
          {/* Step 1 */}
          <div className="rounded-2xl bg-blue-50 border border-blue-100 p-4">
            <div className="text-[11px] font-semibold text-blue-700 uppercase tracking-wide mb-2">Step 1 · Send the exact amount</div>
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="text-3xl font-extrabold text-gray-900">₱{amount.toFixed(2)}</div>
                <div className="text-xs text-gray-500 mt-1">to {info?.gcashAccountName || '—'}</div>
              </div>
              <div className="text-right">
                <div className="font-mono text-base font-bold text-gray-900 tracking-wide">{info?.gcashNumber || '—'}</div>
                <button type="button" onClick={copyNumber} disabled={!info?.gcashNumber}
                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-800 disabled:opacity-50">
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy number'}
                </button>
              </div>
            </div>
          </div>

          {/* Step 2 */}
          <div>
            <div className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">Step 2 · Enter the GCash reference no.</div>
            <input value={reference}
              onChange={e => setReference(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 30))}
              placeholder="e.g. 1234567890123" inputMode="text" autoComplete="off"
              className={`w-full px-4 py-3 border rounded-xl text-sm font-mono tracking-wide focus:outline-none focus:ring-2 ${touched && !refOk ? 'border-red-400 focus:ring-red-100' : 'border-gray-300 focus:ring-blue-100 focus:border-blue-400'}`} />
            {touched && !refOk && <p className="text-[11px] text-red-600 mt-1">Enter the reference number from your receipt (8–30 letters/numbers).</p>}
          </div>

          {/* Step 3 */}
          <div>
            <div className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">Step 3 · Upload a screenshot of the receipt</div>
            <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="hidden"
              onChange={e => { pick(e.target.files?.[0]); e.target.value = '' }} />
            {preview ? (
              <div className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50">
                <img src={preview} alt="Receipt preview" className="w-full max-h-64 object-contain" />
                <button type="button" onClick={() => inputRef.current?.click()}
                  className="absolute bottom-2 right-2 px-3 py-1.5 rounded-full bg-white/95 border border-gray-200 text-[11px] font-semibold text-gray-700 hover:bg-white shadow">
                  Change
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => inputRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); pick(e.dataTransfer.files?.[0]) }}
                className={`w-full flex flex-col items-center justify-center gap-2 py-8 rounded-xl border-2 border-dashed text-gray-500 hover:bg-gray-50 transition-colors ${touched && !file ? 'border-red-400' : 'border-gray-300'}`}>
                <ImagePlus className="w-7 h-7 text-gray-400" />
                <span className="text-sm font-semibold">Tap to choose or drop a screenshot</span>
                <span className="text-[11px] text-gray-400">JPG, PNG, WEBP or HEIC · max 10 MB</span>
              </button>
            )}
            {touched && !file && <p className="text-[11px] text-red-600 mt-1">Please attach your receipt screenshot.</p>}
          </div>

          <div className="flex items-start gap-2 text-[11px] text-gray-500 leading-snug bg-gray-50 rounded-xl p-3 border border-gray-100">
            <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
            An admin will check your receipt against the park's GCash account. You'll get a notification once it's verified — your booking stays valid meanwhile, and you can still pay at the gate instead.
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-100 flex-shrink-0">
          <button onClick={onClose} className="px-5 py-2.5 border border-gray-300 text-gray-700 rounded-full text-sm font-medium hover:bg-gray-50">Cancel</button>
          <button onClick={submit} disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white rounded-full text-sm font-semibold hover:bg-blue-700 disabled:opacity-60">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />} Submit payment
          </button>
        </div>
      </div>
    </div>, document.body)
}
