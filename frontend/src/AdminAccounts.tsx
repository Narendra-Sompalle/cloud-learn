import { useEffect, useState, type FormEvent } from 'react'
import { api, type AdministratorAccount } from './api'

export default function AdminAccounts({ currentUserId }: { currentUserId: string }) {
  const [accounts, setAccounts] = useState<AdministratorAccount[] | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const loadAccounts = async () => {
    setBusy(true)
    setError('')
    try {
      setAccounts(await api.administrators())
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load administrators.')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => { void loadAccounts() }, [])

  const createAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const created = await api.createAdministrator({ email: email.trim(), password, display_name: displayName.trim() })
      setAccounts(current => [...(current ?? []), created].sort((a, b) => a.email.localeCompare(b.email)))
      setEmail('')
      setDisplayName('')
      setPassword('')
      if (created.invitation_sent) {
        setSuccess(`Access created and invitation emailed to ${created.email}.`)
      } else {
        setSuccess(`Access created for ${created.email}.`)
        setError('The invitation email could not be sent. Use Resend invitation to try again.')
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the administrator.')
    } finally {
      setBusy(false)
    }
  }

  const resendInvitation = async (account: AdministratorAccount) => {
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const result = await api.resendAdministratorInvitation(account.id)
      if (result.invitation_sent) setSuccess(`New invitation emailed to ${account.email}.`)
      else setError('The invitation email could not be sent. Please try again.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not resend the invitation.')
    } finally {
      setBusy(false)
    }
  }

  const removeAccount = async (account: AdministratorAccount) => {
    if (!window.confirm(`Remove administrator access for ${account.email}? This will sign them out.`)) return
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await api.removeAdministrator(account.id)
      setAccounts(current => current?.filter(item => item.id !== account.id) ?? null)
      setSuccess(`Administrator access removed for ${account.email}.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not remove administrator access.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="admin-heading"><h1>Administrators</h1></div>
    {error && <div className="admin-alert error" role="alert">{error}</div>}
    {success && <div className="admin-alert success" role="status">{success}</div>}
    <section className="admin-panel">
      <h2>Add an administrator</h2>
      <p>We’ll email the new admin a one-time link to set their password. The temporary password also works for first-time sign-in.</p>
      <form className="admin-form admin-account-form" onSubmit={createAccount} autoComplete="off">
        <label>Display name (optional)
          <input value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={100} disabled={busy}/>
        </label>
        <label>Email
          <input type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={320}
            required disabled={busy}/>
        </label>
        <label>Temporary password
          <input type="password" value={password} onChange={event => setPassword(event.target.value)}
            autoComplete="new-password" placeholder="At least 8 characters" minLength={8} maxLength={128}
            required disabled={busy}/>
        </label>
        <button type="submit" className="admin-primary" disabled={busy || accounts === null}>Add administrator</button>
      </form>
    </section>
    <section className="admin-panel" aria-busy={busy}>
      <div className="admin-accounts-list-heading">
        <h2>Administrator access</h2>
        <button type="button" className="admin-refresh" disabled={busy} onClick={() => void loadAccounts()}>Refresh</button>
      </div>
      {accounts === null && busy && <p role="status">Loading administrators…</p>}
      <div className="admin-records admin-account-records">
        {accounts?.map(account => <article key={account.id}>
          <div>
            <b>{account.display_name?.trim() || account.email}{account.id === currentUserId ? ' (you)' : ''}</b>
            {account.display_name?.trim() && <small>{account.email}</small>}
            <small>{account.admin_password_pending ? 'Waiting for password change' : 'Active'}</small>
          </div>
          {account.admin_password_pending && <button type="button" disabled={busy}
            aria-label={`Resend invitation to ${account.email}`} onClick={() => void resendInvitation(account)}>Resend invitation</button>}
          {account.id !== currentUserId && <button type="button" className="danger" disabled={busy}
            aria-label={`Remove access for ${account.email}`} onClick={() => void removeAccount(account)}>Remove access</button>}
        </article>)}
      </div>
    </section>
  </>
}
