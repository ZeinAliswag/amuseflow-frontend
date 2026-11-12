import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  CheckCircle2, Circle, Clock, Copy, Eye, EyeOff, KeyRound, Loader2, Lock,
  ShieldAlert, ShieldCheck, Sparkles,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { passwordResetApi, extractApiError } from '../services/api'
import { LOGO_SRC, PARK_NAME } from '../components/shared/branding'

// ✅ NEW — public page opened from an admin-issued reset link
// (/reset-password?token=...). Checks the token on load, then lets the user set
// a new password — typed by hand or generated with one click. Shows a live
// strength meter, a countdown for the link's remaining time, and redirects to
// sign-in after success. A used/expired/replaced link shows a clear
// "ask an admin for a new one" state.
type Phase = 'checking' | 'invalid' | 'form' | 'done'

const ALLOWED_SPECIALS = '@$!%*?&'

// Cryptographically random 12-char password that always satisfies the API's rules
// (upper, lower, digit, special — and only the allowed characters).
function generatePassword(): string {
  const U = 'ABCDEFGHJKLMNPQRSTUVWXYZ', L = 'abcdefghijkmnopqrstuvwxyz', D = '23456789'
  const all = U + L + D + ALLOWED_SPECIALS
  const rnd = (max: number) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % max }
  const pick = (set: string) => set[rnd(set.length)]
  const chars = [pick(U), pick(L), pick(D), pick(ALLOWED_SPECIALS)]
  while (chars.length < 12) chars.push(pick(all))
  for (let i = chars.length - 1; i > 0; i--) { const j = rnd(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]] }
  return chars.join('')
}

export default function ResetPasswordPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const token = params.get('token') ?? ''

  const [phase, setPhase] = useState<Phase>('checking')
  const [invalidMsg, setInvalidMsg] = useState('')
  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)

  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [redirectIn, setRedirectIn] = useState(8)

  useEffect(() => {
    if (!token) { setInvalidMsg('This reset link is incomplete.'); setPhase('invalid'); return }
    passwordResetApi.validate(token)
      .then(res => {
        const d = res.data?.data ?? res.data
        setFullName(d.fullName ?? ''); setUsername(d.username ?? '')
        setExpiresAt(d.expiresAt ? new Date(d.expiresAt).getTime() : null)
        setPhase('form')
      })
      .catch(e => {
        setInvalidMsg(extractApiError(e, 'This reset link is invalid or has expired.'))
        setPhase('invalid')
      })
  }, [token])

  // Countdown — only shown when the server's timestamp makes sense in this
  // browser's clock (0–31 min), so a timezone mismatch never shows nonsense.
  useEffect(() => {
    if (phase !== 'form' || expiresAt == null) return
    const tick = () => {
      const left = Math.round((expiresAt - Date.now()) / 1000)
      if (left > 31 * 60 || left < -5) { setSecondsLeft(null); return }
      setSecondsLeft(Math.max(0, left))
      if (left <= 0) { setInvalidMsg('This reset link has expired.'); setPhase('invalid') }
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [phase, expiresAt])

  // After success, head to sign-in automatically.
  useEffect(() => {
    if (phase !== 'done') return
    if (redirectIn <= 0) { navigate('/login', { replace: true }); return }
    const t = setTimeout(() => setRedirectIn(n => n - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, redirectIn, navigate])

  // Same rules the API enforces (CompletePasswordResetRequest).
  const checks = useMemo(() => [
    { label: '8+ characters', ok: newPw.length >= 8 },
    { label: '1 uppercase (A-Z)', ok: /[A-Z]/.test(newPw) },
    { label: '1 lowercase (a-z)', ok: /[a-z]/.test(newPw) },
    { label: '1 number (0-9)', ok: /[0-9]/.test(newPw) },
    { label: `1 special (${ALLOWED_SPECIALS})`, ok: /[@$!%*?&]/.test(newPw) },
    { label: `Only letters, numbers, ${ALLOWED_SPECIALS}`, ok: newPw.length > 0 && /^[A-Za-z\d@$!%*?&]+$/.test(newPw) },
  ], [newPw])

  const passed = checks.filter(c => c.ok).length
  const strength = newPw.length === 0 ? 0 : passed <= 2 ? 1 : passed <= 4 ? 2 : passed === 5 ? 3 : (newPw.length >= 12 ? 4 : 3)
  const strengthMeta = [
    { label: '', bar: 'bg-gray-200', text: 'text-gray-400' },
    { label: 'Weak', bar: 'bg-red-500', text: 'text-red-500' },
    { label: 'Fair', bar: 'bg-amber-500', text: 'text-amber-600' },
    { label: 'Good', bar: 'bg-lime-500', text: 'text-lime-600' },
    { label: 'Strong', bar: 'bg-emerald-500', text: 'text-emerald-600' },
  ][strength]

  const matches = confirmPw.length > 0 && newPw === confirmPw
  const allOk = checks.every(c => c.ok) && matches

  const suggest = () => {
    const pw = generatePassword()
    setNewPw(pw); setConfirmPw(pw); setShowNew(true); setShowConfirm(true); setError('')
  }
  const copyPw = async () => {
    try { await navigator.clipboard.writeText(newPw); toast.success('Password copied — keep it somewhere safe.') }
    catch { toast.error('Couldn\'t copy automatically.') }
  }

  const submit = async () => {
    if (!allOk) { setError('Please meet every requirement and make sure both entries match.'); return }
    setSaving(true); setError('')
    try {
      await passwordResetApi.complete({ token, newPassword: newPw, confirmPassword: confirmPw })
      setPhase('done')
    } catch (e: any) {
      setError(extractApiError(e, 'Failed to reset password.'))
    } finally { setSaving(false) }
  }

  const mm = secondsLeft != null ? String(Math.floor(secondsLeft / 60)).padStart(2, '0') : ''
  const ss = secondsLeft != null ? String(secondsLeft % 60).padStart(2, '0') : ''

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-rose-50 via-white to-amber-50 flex items-center justify-center p-4">
      {/* soft decorative blobs */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-rose-200/40 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -right-20 w-96 h-96 rounded-full bg-amber-200/40 blur-3xl" />

      <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl shadow-rose-100 border border-white overflow-hidden">
        {/* brand header */}
        <div className="bg-gradient-to-r from-rose-500 to-rose-400 px-6 py-5 flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white/90 flex items-center justify-center shadow-sm">
            <img src={LOGO_SRC} alt="" className="w-8 h-8 object-contain" />
          </div>
          <div>
            <div className="font-bold text-white text-[15px] leading-tight">{PARK_NAME}</div>
            <div className="text-[11px] text-rose-100">Account password reset</div>
          </div>
        </div>

        <div className="p-6">
          {phase === 'checking' && (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Checking your link…
            </div>
          )}

          {phase === 'invalid' && (
            <div className="text-center py-2">
              <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4">
                <ShieldAlert className="w-8 h-8 text-red-500" />
              </div>
              <div className="text-base font-bold text-gray-900 mb-1">This link can't be used</div>
              <div className="text-xs text-gray-500 mb-6 leading-relaxed">
                {invalidMsg} Reset links work once and expire after 30 minutes — ask a park administrator for a new one.
              </div>
              <Link to="/login" className="inline-block w-full py-2.5 bg-rose-500 text-white rounded-xl text-sm font-semibold hover:bg-rose-600 transition-all shadow-sm">Back to sign in</Link>
            </div>
          )}

          {phase === 'form' && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-base font-bold text-gray-900 flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-rose-500" /> Choose a new password
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Hi <b className="text-gray-700">{fullName}</b> <span className="text-gray-400">(@{username})</span> — pick something only you know.
                  </p>
                </div>
                {secondsLeft != null && (
                  <span className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-full whitespace-nowrap ${
                    secondsLeft < 300 ? 'bg-red-50 text-red-600' : 'bg-rose-50 text-rose-600'}`}>
                    <Clock className="w-3 h-3" /> {mm}:{ss}
                  </span>
                )}
              </div>

              <button type="button" onClick={suggest}
                className="w-full flex items-center justify-center gap-2 py-2.5 border border-dashed border-rose-300 text-rose-600 bg-rose-50/60 rounded-xl text-xs font-semibold hover:bg-rose-50 transition-colors">
                <Sparkles className="w-3.5 h-3.5" /> Suggest a strong password for me
              </button>

              <PwField label="New password" value={newPw} onChange={v => { setNewPw(v); setError('') }}
                show={showNew} onToggle={() => setShowNew(s => !s)} placeholder="Min. 8 characters"
                extra={newPw && showNew ? (
                  <button type="button" onClick={copyPw} title="Copy password"
                    className="absolute right-9 top-1/2 -translate-y-1/2 text-gray-400 hover:text-rose-500 transition-colors">
                    <Copy className="w-4 h-4" />
                  </button>
                ) : null} />

              {/* strength meter */}
              {newPw && (
                <div>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map(i => (
                      <div key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= strength ? strengthMeta.bar : 'bg-gray-200'}`} />
                    ))}
                  </div>
                  <div className={`text-[11px] font-semibold mt-1 ${strengthMeta.text}`}>{strengthMeta.label}</div>
                </div>
              )}

              <PwField label="Confirm new password" value={confirmPw} onChange={v => { setConfirmPw(v); setError('') }}
                show={showConfirm} onToggle={() => setShowConfirm(s => !s)} placeholder="Re-enter new password" onEnter={submit}
                state={confirmPw ? (matches ? 'ok' : 'bad') : undefined} />
              {confirmPw && (
                <div className={`text-[11px] font-medium flex items-center gap-1 ${matches ? 'text-emerald-600' : 'text-red-500'}`}>
                  {matches ? <><CheckCircle2 className="w-3.5 h-3.5" /> Passwords match</> : 'Passwords do not match yet'}
                </div>
              )}

              <div className="bg-gray-50 rounded-xl p-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                {checks.map(c => (
                  <span key={c.label} className={`flex items-center gap-1.5 transition-colors ${c.label.startsWith('Only') ? 'col-span-2' : ''} ${c.ok ? 'text-emerald-600 font-semibold' : 'text-gray-400'}`}>
                    {c.ok ? <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" /> : <Circle className="w-3.5 h-3.5 flex-shrink-0" />} {c.label}
                  </span>
                ))}
              </div>

              {error && <p className="text-xs text-red-500">{error}</p>}

              <button onClick={submit} disabled={saving || !allOk}
                className="w-full py-3 bg-rose-500 text-white rounded-xl text-sm font-semibold hover:bg-rose-600 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shadow-md shadow-rose-200">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} Reset password
              </button>
              <p className="text-[10px] text-gray-400 text-center">This link works once. After you save, it stops working.</p>
            </div>
          )}

          {phase === 'done' && (
            <div className="text-center py-3">
              <div className="w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mx-auto mb-4 ring-8 ring-emerald-50/60">
                <CheckCircle2 className="w-8 h-8 text-emerald-600" />
              </div>
              <div className="text-base font-bold text-gray-900 mb-1">Password updated!</div>
              <div className="text-xs text-gray-500 mb-5 leading-relaxed">
                You're all set, {fullName.split(' ')[0] || 'there'}. Sign in with your new password — this link can't be used again.
              </div>
              <Link to="/login" replace className="inline-block w-full py-2.5 bg-rose-500 text-white rounded-xl text-sm font-semibold hover:bg-rose-600 transition-all shadow-sm">
                Go to sign in
              </Link>
              <div className="text-[11px] text-gray-400 mt-3">Redirecting automatically in {redirectIn}s…</div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function PwField({ label, value, onChange, show, onToggle, placeholder, onEnter, extra, state }: {
  label: string; value: string; onChange: (v: string) => void
  show: boolean; onToggle: () => void; placeholder: string; onEnter?: () => void
  extra?: React.ReactNode; state?: 'ok' | 'bad'
}) {
  const ring = state === 'ok' ? 'border-emerald-400 focus:ring-emerald-200'
    : state === 'bad' ? 'border-red-300 focus:ring-red-200'
    : 'border-gray-300 focus:ring-rose-300 focus:border-rose-400'
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-700 mb-1.5">{label}</label>
      <div className="relative">
        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4 pointer-events-none" />
        <input
          className={`w-full pl-9 ${extra ? 'pr-16' : 'pr-9'} py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all ${ring}`}
          type={show ? 'text' : 'password'} placeholder={placeholder} value={value}
          onChange={e => onChange(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && onEnter?.()} />
        {extra}
        <button type="button" onClick={onToggle}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors">
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  )
}
