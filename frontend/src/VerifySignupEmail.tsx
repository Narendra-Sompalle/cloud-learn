import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { api, type AccountUser, type EmailSignupResponse } from './api'

export default function VerifySignupEmail({ pending, onContinue, onEditEmail }: {
  pending: EmailSignupResponse
  onContinue: (user: AccountUser) => void
  onEditEmail: () => void
}) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'verify' | 'resend' | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [resendAt, setResendAt] = useState(() => Date.now() + pending.resend_after_seconds * 1000)
  const [wait, setWait] = useState(pending.resend_after_seconds)

  useEffect(() => {
    const remaining = () => Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))
    setWait(remaining())
    const timer = window.setInterval(() => {
      const seconds = remaining()
      setWait(seconds)
      if (!seconds) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendAt])

  const verify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || code.length !== 6) return
    setBusy('verify')
    setError('')
    setNotice('')
    try {
      const { user } = await api.verifySignupEmail(pending.email, code)
      onContinue(user)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not verify your email.')
    } finally {
      setBusy(null)
    }
  }

  const resend = async () => {
    if (busy || wait) return
    setBusy('resend')
    setError('')
    setNotice('')
    try {
      const result = await api.resendSignupCode(pending.email)
      setResendAt(Date.now() + result.resend_after_seconds * 1000)
      setWait(result.resend_after_seconds)
      setCode('')
      setNotice('A new code was sent. Use the most recent email.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not resend your code.')
    } finally {
      setBusy(null)
    }
  }

  return <>
    <h2 id="login-title">Verify your email</h2>
    <p className="login-card-copy">Enter the 6-digit code sent to <strong>{pending.email}</strong>. It expires in {Math.ceil(pending.expires_in_seconds / 60)} minutes.</p>
    <form onSubmit={verify}>
      <label htmlFor="signup-email-code">Verification code</label>
      <input id="signup-email-code" name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus
        value={code} onChange={event => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
        maxLength={6} pattern="[0-9]{6}" required disabled={busy !== null}/>
      <button type="submit" className="login-submit" disabled={busy !== null || code.length !== 6}>
        {busy === 'verify' ? 'Verifying…' : 'Verify email and create account'} <ArrowRight size={17}/>
      </button>
    </form>
    {error && <p className="signup-message validation" role="alert">{error}</p>}
    {notice && <p className="login-card-copy" role="status">{notice}</p>}
    <div className="signup-verification-actions">
      <button type="button" className="button subtle-button" onClick={onEditEmail} disabled={busy !== null}>Change email</button>
      <button type="button" className="button subtle-button" onClick={() => void resend()} disabled={busy !== null || wait > 0}>
        {busy === 'resend' ? 'Sending…' : wait ? `Resend code in ${wait}s` : 'Resend code'}
      </button>
    </div>
  </>
}
