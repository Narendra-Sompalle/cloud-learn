import { useState } from 'react'
import { X } from 'lucide-react'
import { api, ApiError } from './api'

const googleVerificationMessages: Record<string, string> = {
  cancelled: 'Google verification was cancelled. You can try again.',
  expired: 'Google verification expired. Please try again.',
  failed: 'We couldn’t verify your Google account. Please try again.',
  wrong_account: 'Choose the Google account you use to sign in to Cloud Learning.',
}

export default function AccountDeletion({ email, usesGoogle, onDeleteAccount }: {
  email: string
  usesGoogle: boolean
  onDeleteAccount: (confirmation: string) => Promise<void>
}) {
  const [googleResult, setGoogleResult] = useState(() => usesGoogle
    ? new URLSearchParams(window.location.search).get('google_delete')
    : null)
  const [confirming, setConfirming] = useState(Boolean(googleResult))
  const [confirmation, setConfirmation] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(() => googleVerificationMessages[googleResult ?? ''] || '')
  const googleVerified = googleResult === 'verified'
  const canDelete = confirmation === 'DELETE' && (usesGoogle ? googleVerified : Boolean(password))

  const clearGoogleResult = () => {
    setGoogleResult(null)
    const url = new URL(window.location.href)
    if (url.searchParams.has('google_delete')) {
      url.searchParams.delete('google_delete')
      window.history.replaceState(window.history.state, '', url)
    }
  }

  const close = () => {
    if (busy) return
    clearGoogleResult()
    setConfirming(false)
    setConfirmation('')
    setPassword('')
    setError('')
  }

  const verifyWithGoogle = async () => {
    setBusy(true)
    setError('')
    try {
      const { authorization_url } = await api.verifyGoogleAccountDeletion()
      window.location.assign(authorization_url)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'We couldn’t start Google verification.')
      setBusy(false)
    }
  }

  const confirmDelete = async () => {
    if (!canDelete || busy) return
    setBusy(true)
    setError('')
    try {
      await onDeleteAccount(usesGoogle ? confirmation : password)
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === 'google_deletion_verification_required') {
        clearGoogleResult()
        setConfirmation('')
      }
      setError(reason instanceof Error ? reason.message : 'We couldn’t delete your account. Please try again.')
      setBusy(false)
    }
  }

  return <>
    <section className="settings-section settings-delete-section">
      <div className="settings-section-heading">
        <span className="settings-title-icon settings-delete-icon"><X size={18}/></span>
        <div><h2>Delete account</h2><p>Permanently remove your account and personal learning data.</p></div>
      </div>
      <div className="settings-delete-copy">
        <p>Before continuing, review what will happen when you delete <b>{email}</b>.</p>
        <ul>
          <li>Your Cloud Learning account and connected sign-in details will be deleted.</li>
          <li>Your course progress, certificates, quiz and exam attempts, and saved learning data will be permanently removed.</li>
          <li>Offline lesson copies saved on this device will be removed.</li>
          <li>You will be signed out. This action cannot be undone.</li>
        </ul>
      </div>
      <button className="button settings-delete-button" type="button" onClick={() => setConfirming(true)}>Delete account</button>
    </section>
    {confirming && <div className="settings-delete-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) close()
    }}>
      <section className="settings-delete-dialog" role="dialog" aria-modal="true"
        aria-labelledby="delete-account-title" aria-describedby="delete-account-description" onKeyDown={event => {
          if (event.key === 'Escape') { event.preventDefault(); close() }
        }}>
        <button className="settings-delete-close" type="button" onClick={close} disabled={busy} aria-label="Close confirmation"><X size={19}/></button>
        <span className="settings-delete-dialog-icon"><X size={20}/></span>
        <h2 id="delete-account-title">Confirm account deletion</h2>
        <p id="delete-account-description">Deleting your Cloud Learning account permanently removes your profile and learning data.</p>
        {usesGoogle ? (
          <p>{googleVerified
            ? 'Google account verified. Confirm below to delete your Cloud Learning account.'
            : 'Verify with the Google account you use for Cloud Learning. You’ll come back here to confirm deletion.'}</p>
        ) : <>
          <label htmlFor="delete-account-password">Current password</label>
          <input id="delete-account-password" type="password" autoComplete="current-password" autoFocus
            value={password} onChange={event => setPassword(event.target.value)} disabled={busy}/>
        </>}
        {(!usesGoogle || googleVerified) && <>
          <label htmlFor="delete-account-word">Type <b>DELETE</b> to confirm</label>
          <input id="delete-account-word" autoComplete="off" autoFocus={usesGoogle} value={confirmation}
            onChange={event => setConfirmation(event.target.value)} disabled={busy}/>
        </>}
        {error && <p className="settings-delete-error" role="alert">{error}</p>}
        <div className="settings-delete-dialog-actions">
          <button className="button subtle-button" type="button" onClick={close} disabled={busy}>Keep my account</button>
          {usesGoogle && !googleVerified
            ? <button className="button primary" type="button" disabled={busy} autoFocus
                onClick={() => void verifyWithGoogle()}>{busy ? 'Opening Google…' : 'Verify with Google'}</button>
            : <button className="button settings-delete-button" type="button" disabled={!canDelete || busy}
                onClick={() => void confirmDelete()}>{busy ? 'Deleting…' : 'Permanently delete account'}</button>}
        </div>
      </section>
    </div>}
  </>
}
