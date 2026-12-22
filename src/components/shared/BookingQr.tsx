import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import jsQR from 'jsqr'
import { AlertTriangle, Check, CameraOff, Copy, Download, Loader2, Maximize2, ScanLine, ShieldCheck, Sun, X } from 'lucide-react'
import { LOGO_SRC, PARK_NAME } from './branding'

// ✅ NEW — QR check-in. A visitor's booking shows a QR that encodes ONLY the
// booking code; the ride attendant scans it with the device camera instead of
// typing the code. Anything that isn't a well-formed AmuseFlow booking code is
// rejected in the scanner itself, so garbage never reaches the verify field.

// e.g. AF-20260731-53325E  or  AF-PROMO-20260802-ED80D9
export const BOOKING_CODE_RE = /^AF-(?:PROMO-)?\d{8}-[A-Z0-9]{6}$/

/** Returns the normalised booking code if `text` is one, otherwise null. */
export function parseBookingCode(text: string): string | null {
  const t = text.trim().toUpperCase()
  return BOOKING_CODE_RE.test(t) ? t : null
}

// ── The visitor's QR ────────────────────────────────────────────────
export function BookingQrCode({ code, size = 200 }: { code: string; size?: number }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let live = true
    QRCode.toDataURL(code, { width: size * 2, margin: 1, errorCorrectionLevel: 'M' })
      .then(url => { if (live) setSrc(url) })
      .catch(() => { if (live) setSrc('') })
    return () => { live = false }
  }, [code, size])

  if (!src) return <div className="flex items-center justify-center" style={{ width: size, height: size }}><Loader2 className="w-5 h-5 animate-spin text-gray-300" /></div>
  return <img src={src} alt={`QR code for booking ${code}`} width={size} height={size} className="rounded-lg" />
}

// ── The visitor's check-in pass ─────────────────────────────────────
// A boarding-pass style card: park header, what/when, the QR framed with corner
// marks, the code with copy, and Enlarge / Save actions.
export function BookingPass({ code, title, whenLabel, guestName, status, kind = 'Attraction' }: {
  code: string
  title: string
  whenLabel?: string
  guestName?: string
  status: 'Pending' | 'Approved'
  kind?: 'Attraction' | 'Bundle'
}) {
  const [copied, setCopied] = useState(false)
  const [enlarged, setEnlarged] = useState(false)
  const approved = status === 'Approved'

  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* ignore */ }
  }

  // Saves a professional pass image (PNG) the visitor can keep in their photos:
  // the same ticket layout as on screen — park header with logo, booking details,
  // perforated tear line, framed QR, code and a short instruction.
  const save = async () => {
    const loadImg = (src: string) => new Promise<HTMLImageElement | null>(resolve => {
      const im = new Image()
      im.onload = () => resolve(im); im.onerror = () => resolve(null)
      im.src = src
    })
    const [qrImg, logoImg] = await Promise.all([
      QRCode.toDataURL(code, { width: 760, margin: 0, errorCorrectionLevel: 'M' }).then(loadImg),
      loadImg(LOGO_SRC),
    ])
    if (!qrImg) return

    // Design in a 540 x 790 space, rendered at 2x so it stays crisp.
    const S = 2, W = 540, H = 790
    const c = document.createElement('canvas'); c.width = W * S; c.height = H * S
    const g = c.getContext('2d')!
    g.scale(S, S)
    const BG = '#e8eeeb', GREEN1 = '#047857', GREEN2 = '#10b981'

    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r)
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath()
    }
    const text = (t: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'center', spacing = '0px') => {
      g.font = font; g.fillStyle = color; g.textAlign = align
      ;(g as any).letterSpacing = spacing
      g.fillText(t, x, y)
      ;(g as any).letterSpacing = '0px'
    }
    const fit = (t: string, maxW: number, font: string) => {
      g.font = font
      if (g.measureText(t).width <= maxW) return t
      let o = t
      while (o.length > 1 && g.measureText(o + '…').width > maxW) o = o.slice(0, -1)
      return o + '…'
    }

    // page background + card with soft shadow
    g.fillStyle = BG; g.fillRect(0, 0, W, H)
    g.save(); g.shadowColor = 'rgba(15,23,42,0.18)'; g.shadowBlur = 24; g.shadowOffsetY = 8
    g.fillStyle = '#ffffff'; rr(24, 24, W - 48, H - 48, 26); g.fill(); g.restore()

    // header band
    g.save(); rr(24, 24, W - 48, H - 48, 26); g.clip()
    const grad = g.createLinearGradient(24, 0, W - 24, 0); grad.addColorStop(0, GREEN1); grad.addColorStop(1, GREEN2)
    g.fillStyle = grad; g.fillRect(24, 24, W - 48, 104); g.restore()

    g.fillStyle = 'rgba(255,255,255,0.95)'; rr(48, 48, 56, 56, 15); g.fill()
    if (logoImg) {
      const r = Math.min(44 / logoImg.width, 44 / logoImg.height)
      g.drawImage(logoImg, 54 + (44 - logoImg.width * r) / 2, 54 + (44 - logoImg.height * r) / 2, logoImg.width * r, logoImg.height * r)
    }
    text(PARK_NAME, 118, 74, 'bold 22px Arial, Helvetica, sans-serif', '#ffffff', 'left')
    text('CHECK-IN PASS', 118, 96, '600 11px Arial, Helvetica, sans-serif', '#d1fae5', 'left', '2.5px')

    // status pill (top right of header)
    const pillText = approved ? 'APPROVED' : 'AWAITING APPROVAL'
    g.font = 'bold 10px Arial, Helvetica, sans-serif'
    const pw = g.measureText(pillText).width + 26
    g.fillStyle = approved ? '#ffffff' : '#fef3c7'; rr(W - 48 - pw, 54, pw, 24, 12); g.fill()
    text(pillText, W - 48 - pw / 2, 70, 'bold 10px Arial, Helvetica, sans-serif', approved ? '#047857' : '#b45309', 'center', '1px')

    // booking details
    text(kind.toUpperCase(), W / 2, 168, '600 11px Arial, Helvetica, sans-serif', '#9ca3af', 'center', '3px')
    text(fit(title, 420, 'bold 26px Arial, Helvetica, sans-serif'), W / 2, 202, 'bold 26px Arial, Helvetica, sans-serif', '#111827')
    if (whenLabel) text(fit(whenLabel, 420, '15px Arial, Helvetica, sans-serif'), W / 2, 230, '15px Arial, Helvetica, sans-serif', '#4b5563')
    if (guestName) text(fit(`Guest: ${guestName}`, 420, '14px Arial, Helvetica, sans-serif'), W / 2, 254, '14px Arial, Helvetica, sans-serif', '#9ca3af')

    // perforation + side notches
    g.save(); g.strokeStyle = '#d1d5db'; g.lineWidth = 2; g.setLineDash([7, 6])
    g.beginPath(); g.moveTo(52, 290); g.lineTo(W - 52, 290); g.stroke(); g.restore()
    g.fillStyle = BG
    g.beginPath(); g.arc(24, 290, 15, 0, Math.PI * 2); g.fill()
    g.beginPath(); g.arc(W - 24, 290, 15, 0, Math.PI * 2); g.fill()

    // QR with corner marks
    const qs = 270, qx = (W - qs) / 2, qy = 330
    g.drawImage(qrImg, qx, qy, qs, qs)
    g.strokeStyle = GREEN2; g.lineWidth = 5; g.lineCap = 'round'
    const pad = 22, len = 34, x0 = qx - pad, y0 = qy - pad, x1 = qx + qs + pad, y1 = qy + qs + pad
    ;([[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]] as const).forEach(([x, y, dx, dy]) => {
      g.beginPath(); g.moveTo(x + dx * len, y); g.lineTo(x, y); g.lineTo(x, y + dy * len); g.stroke()
    })

    // code
    text(code, W / 2, 668, 'bold 23px "Courier New", monospace', '#111827', 'center', '2px')

    // instruction box
    g.fillStyle = approved ? '#ecfdf5' : '#fffbeb'; rr(48, 692, W - 96, 58, 14); g.fill()
    const l1 = approved ? 'Show this QR to the ride attendant at the entrance.' : 'Your booking is waiting for approval.'
    const l2 = approved ? 'Valid for one check-in.' : 'This pass will be ready to scan once it is approved.'
    text(l1, W / 2, 716, '600 13px Arial, Helvetica, sans-serif', approved ? '#065f46' : '#92400e')
    text(l2, W / 2, 735, '12px Arial, Helvetica, sans-serif', approved ? '#047857' : '#b45309')

    const a = document.createElement('a')
    a.href = c.toDataURL('image/png'); a.download = `booking-${code}.png`
    document.body.appendChild(a); a.click(); a.remove()
  }

  const corner = 'absolute w-5 h-5 border-emerald-500'
  return (
    <>
      <div className="rounded-2xl overflow-hidden border border-gray-200 bg-white shadow-sm">
        {/* header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 bg-gradient-to-r from-emerald-600 to-emerald-500 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/90 flex items-center justify-center flex-shrink-0">
              <img src={LOGO_SRC} alt="" className="w-7 h-7 object-contain" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-bold leading-tight truncate">{PARK_NAME}</div>
              <div className="text-[10px] uppercase tracking-widest text-emerald-100">Check-in pass</div>
            </div>
          </div>
          <span className={`flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${
            approved ? 'bg-white text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
            {approved ? <ShieldCheck className="w-3 h-3" /> : <Loader2 className="w-3 h-3" />}
            {approved ? 'Approved' : 'Awaiting approval'}
          </span>
        </div>

        {/* what / when */}
        <div className="px-5 pt-4 pb-3 text-center">
          <div className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold">{kind}</div>
          <div className="text-base font-bold text-gray-900 leading-snug">{title}</div>
          {whenLabel && <div className="text-xs text-gray-500 mt-0.5">{whenLabel}</div>}
          {guestName && <div className="text-xs text-gray-400 mt-0.5">Guest: <span className="font-medium text-gray-600">{guestName}</span></div>}
        </div>

        {/* perforation */}
        <div className="relative my-1">
          <div className="border-t-2 border-dashed border-gray-200 mx-5" />
          <div className="absolute -left-3 -top-3 w-6 h-6 rounded-full bg-white border border-gray-200" />
          <div className="absolute -right-3 -top-3 w-6 h-6 rounded-full bg-white border border-gray-200" />
        </div>

        {/* QR */}
        <div className="px-5 pt-4 pb-3 flex flex-col items-center">
          <div className="relative p-5">
            <span className={`${corner} top-0 left-0 border-t-[3px] border-l-[3px] rounded-tl-lg`} />
            <span className={`${corner} top-0 right-0 border-t-[3px] border-r-[3px] rounded-tr-lg`} />
            <span className={`${corner} bottom-0 left-0 border-b-[3px] border-l-[3px] rounded-bl-lg`} />
            <span className={`${corner} bottom-0 right-0 border-b-[3px] border-r-[3px] rounded-br-lg`} />
            <BookingQrCode code={code} size={176} />
          </div>

          <div className="flex items-center gap-2 mt-1">
            <span className="font-mono text-[13px] font-bold tracking-[0.12em] text-gray-800">{code}</span>
            <button type="button" onClick={copy} title="Copy code" aria-label="Copy booking code"
              className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors">
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>
          <div className="text-[10px] text-gray-400 h-3">{copied ? 'Copied to clipboard' : ''}</div>
        </div>

        {/* actions */}
        <div className="grid grid-cols-2 gap-2 px-5 pb-4">
          <button type="button" onClick={() => setEnlarged(true)}
            className="flex items-center justify-center gap-2 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-xs font-semibold hover:bg-gray-50 transition-colors">
            <Maximize2 className="w-3.5 h-3.5" /> Enlarge
          </button>
          <button type="button" onClick={save}
            className="flex items-center justify-center gap-2 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-xs font-semibold hover:bg-gray-50 transition-colors">
            <Download className="w-3.5 h-3.5" /> Save image
          </button>
        </div>

        {/* footer note */}
        <div className={`px-5 py-3 text-[11px] leading-snug border-t ${
          approved ? 'bg-emerald-50/60 border-emerald-100 text-emerald-800' : 'bg-amber-50 border-amber-100 text-amber-800'}`}>
          {approved
            ? 'Show this QR to the ride attendant at the entrance — no need to type your code. Valid for one check-in.'
            : 'Your booking is waiting for approval. You can be checked in once it is approved — this pass will then be ready to scan.'}
        </div>
      </div>

      {/* enlarged view */}
      {enlarged && createPortal(
        <div className="fixed top-0 left-0 w-screen h-[100dvh] z-[90] bg-white flex flex-col items-center justify-center p-6" onClick={() => setEnlarged(false)}>
          <button type="button" onClick={() => setEnlarged(false)} aria-label="Close"
            className="absolute top-4 right-4 w-10 h-10 flex items-center justify-center rounded-full bg-gray-100 text-gray-600">
            <X className="w-5 h-5" />
          </button>
          <div className="text-center mb-4">
            <div className="text-lg font-bold text-gray-900">{title}</div>
            {whenLabel && <div className="text-sm text-gray-500">{whenLabel}</div>}
          </div>
          <BookingQrCode code={code} size={Math.min(320, typeof window !== 'undefined' ? window.innerWidth - 64 : 320)} />
          <div className="font-mono text-base font-bold tracking-[0.12em] text-gray-800 mt-3">{code}</div>
          <div className="flex items-center gap-1.5 text-xs text-gray-400 mt-4"><Sun className="w-3.5 h-3.5" /> Turn your screen brightness up for faster scanning</div>
          <div className="text-[11px] text-gray-300 mt-1">Tap anywhere to close</div>
        </div>
      , document.body)}
    </>
  )
}

// ── The attendant's scanner ─────────────────────────────────────────
export function QrScannerModal({ onResult, onClose }: {
  onResult: (code: string) => void
  onClose: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting')
  const [fatal, setFatal] = useState('')
  const [warning, setWarning] = useState('')

  useEffect(() => {
    let stream: MediaStream | null = null
    let raf = 0
    let stopped = false
    let lastTick = 0
    let lastBad = ''
    let lastBadAt = 0
    let warnTimer: ReturnType<typeof setTimeout> | undefined

    const stop = () => {
      stopped = true
      cancelAnimationFrame(raf)
      if (warnTimer) clearTimeout(warnTimer)
      stream?.getTracks().forEach(t => t.stop())
    }

    const tick = (now: number) => {
      if (stopped) return
      raf = requestAnimationFrame(tick)
      if (now - lastTick < 150) return           // ~6 scans/sec is plenty
      lastTick = now
      const video = videoRef.current, canvas = canvasRef.current
      if (!video || !canvas || video.readyState < video.HAVE_ENOUGH_DATA || !video.videoWidth) return

      const scale = Math.min(1, 640 / video.videoWidth)
      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const result = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
      if (!result || !result.data) return

      const code = parseBookingCode(result.data)
      if (code) {
        stop()
        onResult(code)
        return
      }
      // A QR was found but it's not an AmuseFlow booking code: say so, keep scanning,
      // and don't repeat the same message for the same QR every frame.
      if (result.data !== lastBad || now - lastBadAt > 3000) {
        lastBad = result.data; lastBadAt = now
        setWarning("That QR code isn't an AmuseFlow booking code. Ask the visitor to open their booking and show its QR.")
        if (warnTimer) clearTimeout(warnTimer)
        warnTimer = setTimeout(() => setWarning(''), 3500)
      }
    }

    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setFatal('Camera scanning needs a secure (HTTPS) connection and a browser with camera access. You can still type the booking code.')
        setStatus('error'); return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (stopped) { stream.getTracks().forEach(t => t.stop()); return }
        const video = videoRef.current!
        video.srcObject = stream
        video.setAttribute('playsinline', 'true')
        await video.play()
        setStatus('scanning')
        raf = requestAnimationFrame(tick)
      } catch (e: any) {
        setFatal(
          e?.name === 'NotAllowedError' ? 'Camera permission was blocked. Allow camera access for this site in your browser settings, then try again.'
          : e?.name === 'NotFoundError' ? 'No camera was found on this device. You can still type the booking code.'
          : 'Couldn\'t start the camera. You can still type the booking code.')
        setStatus('error')
      }
    })()

    return stop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return createPortal(
    <div className="fixed top-0 left-0 w-screen h-[100dvh] bg-black/60 z-[80] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center"><ScanLine className="w-5 h-5 text-amber-600" /></div>
            <div>
              <div className="font-bold text-gray-900 text-[15px]">Scan booking QR</div>
              <div className="text-[11px] text-gray-400">Point the camera at the visitor's booking QR</div>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close"
            className="w-8 h-8 flex items-center justify-center rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-500"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-6">
          {status === 'error' ? (
            <div className="text-center py-6">
              <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-3"><CameraOff className="w-7 h-7 text-red-500" /></div>
              <p className="text-sm text-gray-600 leading-relaxed">{fatal}</p>
            </div>
          ) : (
            <>
              <div className="relative rounded-2xl overflow-hidden bg-black aspect-square">
                <video ref={videoRef} muted playsInline className="w-full h-full object-cover" />
                {status === 'starting' && (
                  <div className="absolute inset-0 flex items-center justify-center gap-2 text-white/80 text-sm">
                    <Loader2 className="w-4 h-4 animate-spin" /> Starting camera…
                  </div>
                )}
                {/* viewfinder */}
                <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
              <canvas ref={canvasRef} className="hidden" />
              <div className={`mt-3 min-h-[44px] text-xs rounded-xl px-3 py-2 flex items-start gap-2 ${
                warning ? 'bg-red-50 text-red-600 border border-red-100' : 'text-gray-400'}`}>
                {warning
                  ? <><AlertTriangle className="w-4 h-4 flex-shrink-0 mt-px" /> {warning}</>
                  : 'Hold steady — it scans automatically.'}
              </div>
            </>
          )}
          <button onClick={onClose}
            className="w-full mt-3 py-2.5 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50">
            {status === 'error' ? 'Close' : 'Cancel — type the code instead'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
