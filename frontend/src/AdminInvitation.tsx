import { useEffect, useState, type FormEvent } from 'react'
import { LockKeyhole } from 'lucide-react'
import { api, ApiError } from './api'

export default function AdminInvitation() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '')
  const [unavailable, setUnavailable] = useState(() => !/^[A-Za-z0-9_-]{43}$/.test(token))
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.hash) {
      url.hash = ''
      window.history.replaceState(window.history.state, '', url)
    }
  }, [])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || unavailable) return
    if (password !== confirmation) {
      setError('The passwords do not match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api.acceptAdministratorInvitation(token, password)
      window.location.replace('/admin')
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 410) setUnavailable(true)
      setError(reason instanceof Error ? reason.message : 'Could not set your password. Please try again.')
      setBusy(false)
    }
  }

  return <main className="login-page admin-invitation-page">
    <section className="login-card admin-activation-card" aria-labelledby="admin-invite-title">
      <div className="login-card-icon"><LockKeyhole size={20}/></div>
      <h2 id="admin-invite-title">Set your admin password</h2>
      {unavailable ? <>
        <p className="login-card-copy" role="alert">{error || 'Open the link in your invitation email, or ask an administrator for a new one.'}</p>
        <a className="button subtle-button" href="/admin">Go to admin sign-in</a>
      </> : <>
        <p className="login-card-copy">Choose a password to sign in to the Cloud Learning admin portal.</p>
        <form onSubmit={submit}>
          <label htmlFor="invite-new-password">New password</label>
          <input id="invite-new-password" type="password" autoComplete="new-password" minLength={8} maxLength={128}
            autoFocus required disabled={busy} placeholder="At least 8 characters"
            value={password} onChange={event => setPassword(event.target.value)}/>
          <label htmlFor="invite-confirm-password">Confirm new password</label>
          <input id="invite-confirm-password" type="password" autoComplete="new-password" minLength={8} maxLength={128}
            required disabled={busy} value={confirmation} onChange={event => setConfirmation(event.target.value)}/>
          {error && <p className="signup-message validation" role="alert">{error}</p>}
          <button className="login-submit" type="submit" disabled={busy}>
            {busy ? 'Setting password…' : 'Set password and sign in'}
          </button>
        </form>
      </>}
    </section>
  </main>
}
