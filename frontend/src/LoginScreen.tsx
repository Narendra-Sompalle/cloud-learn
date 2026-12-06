import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, Cloud, Eye, EyeOff, LockKeyhole, UserRound, WifiOff } from 'lucide-react'
import { api, ApiError, socialLoginUrl, type AccountUser, type EmailSignupResponse, type SocialProvider } from './api'
import VerifySignupEmail from './VerifySignupEmail'
import CloudLearningMark from './CloudLearningMark'
import TermsAndConditions, { TERMS_VERSION } from './TermsAndConditions'
import PrivacyNotice from './PrivacyNotice'
import RefundPolicy from './RefundPolicy'

type AuthMode = 'signin' | 'signup'

const socialErrors: Record<string, string> = {
  invalid_state: 'Your sign-in expired or could not be verified. Please try again.',
  cancelled: 'Sign-in was cancelled. Choose a sign-in method to continue.',
  not_configured: 'This sign-in method is not available yet. Please use email below.',
  email_required: 'Your provider did not share a verified email address. Allow email access or use email below.',
  account_exists: 'An account already uses this email. Please sign in with your original sign-in method.',
  terms_required: 'Please review and accept the Terms and Conditions before creating your account.',
  provider_failed: 'We could not complete sign-in with this provider. Please try again.',
}

export default function LoginScreen({ onContinue, offlineLessonCount = 0, onOpenOffline, initialMode = 'signin' }: { onContinue: (account: AccountUser) => void; offlineLessonCount?: number; onOpenOffline?: () => void; initialMode?: AuthMode }) {
  const [mode, setMode] = useState<AuthMode>(initialMode)
  useEffect(() => setMode(initialMode), [initialMode])
  const [googleSignup, setGoogleSignup] = useState(
    () => new URLSearchParams(window.location.search).get('auth_mode') === 'google-signup',
  )
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pendingSignup, setPendingSignup] = useState<EmailSignupResponse | null>(null)
  const [activationCredentials, setActivationCredentials] = useState<{ email: string; password: string } | null>(null)
  const [newAdminPassword, setNewAdminPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [signupMessage, setSignupMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [providers, setProviders] = useState<SocialProvider[]>([])
  const [providersLoading, setProvidersLoading] = useState(true)
  const [socialPending, setSocialPending] = useState<string | null>(null)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [termsOpen, setTermsOpen] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const [refundOpen, setRefundOpen] = useState(false)

  useEffect(() => {
    let active = true
    const url = new URL(window.location.href)
    const error = url.searchParams.get('auth_error')
    if (url.searchParams.get('auth_mode') === 'signup') setMode('signup')
    if (error) {
      setSignupMessage(socialErrors[error] || socialErrors.provider_failed)
      url.searchParams.delete('auth_error')
      url.searchParams.delete('auth_mode')
      window.history.replaceState(window.history.state, '', url)
    }
    void api.authProviders().then(result => {
      if (active) setProviders(result.providers)
    }).catch(() => {
      // The email form remains available when provider discovery fails.
    }).finally(() => { if (active) setProvidersLoading(false) })
    return () => { active = false }
  }, [])

  const switchMode = (nextMode: AuthMode) => {
    if (googleSignup) {
      const url = new URL(window.location.href)
      url.searchParams.delete('auth_mode')
      window.history.replaceState(window.history.state, '', url)
      setGoogleSignup(false)
    }
    setMode(nextMode)
    setPendingSignup(null)
    setSignupMessage('')
    setPassword('')
    setConfirmPassword('')
    setNewAdminPassword('')
    setActivationCredentials(null)
    setTermsAccepted(false)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSignupMessage('')
    if (mode === 'signup' && password.length < 8) {
      setSignupMessage('Choose a password with at least 8 characters.')
      return
    }
    if (mode === 'signup' && !termsAccepted) {
      setSignupMessage('You must accept the Terms and Conditions to create an account.')
      return
    }
    if (mode === 'signup' && password !== confirmPassword) {
      setSignupMessage('The passwords do not match.')
      return
    }
    setSubmitting(true)
    const credentials = { email: email.trim(), password }
    try {
      if (mode === 'signup') {
        const pending = await api.signup({ email: email.trim(), display_name: displayName.trim(), password, accepted_terms: true, terms_version: TERMS_VERSION })
        setPassword('')
        setConfirmPassword('')
        setPendingSignup(pending)
      } else {
        const response = await api.login(credentials)
        onContinue(response.user)
      }
    } catch (reason) {
      if (mode === 'signin' && reason instanceof ApiError && reason.code === 'admin_password_change_required') {
        setPassword('')
        setActivationCredentials(credentials)
      } else {
        setSignupMessage(reason instanceof Error ? reason.message : 'Could not connect to your account. Please try again.')
      }
    } finally { setSubmitting(false) }
  }

  const activateAdministrator = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!activationCredentials) return
    setSignupMessage('')
    if (newAdminPassword !== confirmPassword) {
      setSignupMessage('The new passwords do not match.')
      return
    }
    if (newAdminPassword === activationCredentials.password) {
      setSignupMessage('Choose a password different from your temporary password.')
      return
    }
    setSubmitting(true)
    try {
      const { user } = await api.activateAdministrator({ ...activationCredentials, new_password: newAdminPassword })
      switchMode('signin')
      onContinue(user)
    } catch (reason) {
      if (reason instanceof ApiError && (reason.status === 401 || reason.status === 409)) {
        switchMode('signin')
        setSignupMessage('Your temporary password is no longer valid. Try signing in again.')
      } else {
        setSignupMessage(reason instanceof Error ? reason.message : 'Could not update your password.')
      }
    } finally { setSubmitting(false) }
  }

  const finishGoogleSignup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!termsAccepted) return
    setSubmitting(true)
    setSignupMessage('')
    try {
      const { user } = await api.finishGoogleSignup(TERMS_VERSION)
      switchMode('signin')
      onContinue(user)
    } catch (reason) {
      setSignupMessage(reason instanceof Error ? reason.message : 'Could not finish Google sign-in.')
    } finally {
      setSubmitting(false)
    }
  }

  const isSignup = mode === 'signup'
  const termsCheckbox = <label className="terms-acceptance">
    <input type="checkbox" checked={termsAccepted} onChange={event => {
      setTermsAccepted(event.target.checked)
      setSignupMessage('')
    }} required disabled={submitting}/>
    <span>I agree to the <button type="button" className="terms-link" onClick={event => {
      event.preventDefault()
      event.stopPropagation()
      setPrivacyOpen(false)
      setRefundOpen(false)
      setTermsOpen(true)
    }}>Terms and Conditions</button> and have reviewed the <button type="button" className="terms-link" onClick={event => {
      event.preventDefault()
      event.stopPropagation()
      setTermsOpen(false)
      setRefundOpen(false)
      setPrivacyOpen(true)
    }}>Privacy Notice</button> and <button type="button" className="terms-link" onClick={event => {
      event.preventDefault()
      event.stopPropagation()
      setTermsOpen(false)
      setPrivacyOpen(false)
      setRefundOpen(true)
    }}>Refund Policy</button>.</span>
  </label>

  return <main className="login-page">
    <div className="login-glow login-glow-one"/><div className="login-glow login-glow-two"/>
    <header className="login-brand"><span className="login-brand-mark"><CloudLearningMark size={27}/></span><span>Cloud Learning</span><span className="login-brand-divider"/><span className="login-brand-caption">LEARNING SPACE</span></header>

    <div className="login-layout">
      <section className="login-intro">
        <span className="login-eyebrow"><Cloud size={14}/> LEARN AT YOUR OWN PACE</span>
        <h1>Make your cloud<br/><span>knowledge take off.</span></h1>
        <p>Build confidence one concept at a time with friendly lessons, focused practice, and learning paths made for you.</p>
        <div className="login-cloud-art" aria-hidden="true">
          <span className="login-orbit login-orbit-a"/><span className="login-orbit login-orbit-b"/>
          <span className="login-art-dot login-art-dot-a"/><span className="login-art-dot login-art-dot-b"/><span className="login-art-dot login-art-dot-c"/>
          <span className="login-cloud"><Cloud size={57} strokeWidth={1.25}/></span>
          <span className="login-art-caption">YOUR LEARNING JOURNEY</span>
        </div>
        <div className="login-provider-row"><span>Explore paths for</span><b><i className="provider-dot aws-dot"/>AWS</b><b><i className="provider-dot azure-dot"/>Azure</b><b><i className="provider-dot gcp-dot"/>Google Cloud</b></div>
      </section>

      <section className={`login-card ${activationCredentials || pendingSignup ? 'admin-activation-card' : isSignup || googleSignup ? 'signup-mode' : ''}`} aria-labelledby="login-title">
        <div className="login-card-icon">{isSignup || googleSignup ? <UserRound size={20}/> : <LockKeyhole size={20}/>}</div>
        {pendingSignup ? <VerifySignupEmail pending={pendingSignup} onContinue={onContinue} onEditEmail={() => setPendingSignup(null)}/> : googleSignup ? <>
          <h2 id="login-title">Finish signing up with Google</h2>
          <p className="login-card-copy">Accept the terms to create your Cloud Learning account.</p>
          <form onSubmit={finishGoogleSignup}>
            {termsCheckbox}
            <button type="submit" className="login-submit" disabled={submitting || !termsAccepted}>
              {submitting ? 'Creating account…' : 'Create account'} <ArrowRight size={17}/>
            </button>
          </form>
          {signupMessage && <p className="signup-message validation" role="alert">{signupMessage}</p>}
          <div className="login-offline-access">
            <button type="button" className="button subtle-button" disabled={submitting} onClick={() => switchMode('signin')}>
              Back to sign in
            </button>
          </div>
        </> : activationCredentials ? <>
          <h2 id="login-title">Set your admin password</h2>
          <p className="login-card-copy">Choose a new password for <strong>{activationCredentials.email}</strong> to finish signing in.</p>
          <form onSubmit={activateAdministrator}>
            <label htmlFor="admin-new-password">New password</label>
            <input id="admin-new-password" type="password" autoComplete="new-password" minLength={8} maxLength={128}
              autoFocus required disabled={submitting} placeholder="At least 8 characters" value={newAdminPassword}
              onChange={event => setNewAdminPassword(event.target.value)}/>
            <label htmlFor="admin-confirm-password">Confirm new password</label>
            <input id="admin-confirm-password" type="password" autoComplete="new-password" minLength={8} maxLength={128}
              required disabled={submitting} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)}/>
            <button type="submit" className="login-submit" disabled={submitting}>
              {submitting ? 'Updating…' : 'Update password and sign in'} <ArrowRight size={17}/>
            </button>
          </form>
          {signupMessage && <p className="signup-message validation" role="alert">{signupMessage}</p>}
          <button type="button" className="button subtle-button admin-activation-back" disabled={submitting} onClick={() => switchMode('signin')}>
            Back to sign in
          </button>
        </> : <>
        <p className="login-card-kicker">{isSignup ? 'CREATE YOUR FREE ACCOUNT' : 'SIGN IN TO CLOUD LEARNING'}</p>
        <h2 id="login-title">{isSignup ? 'Start learning today' : 'Welcome back'}</h2>
        <p className="login-card-copy">{isSignup ? 'Create an account to start courses and save your progress.' : 'Sign in to continue learning and access your courses.'}</p>

        {!providersLoading && providers.some(item => item.enabled) && <>
        <div className="login-social-options" aria-label="Sign in with a connected account" aria-busy={providersLoading}>
          {(['google', 'facebook', 'apple'] as const).filter(id => providers.some(item => item.id === id && item.enabled)).map(id => {
            const provider = providers.find(item => item.id === id)
            const name = id === 'google' ? 'Google' : id === 'facebook' ? 'Facebook' : 'Apple'
            return <button key={id} type="button" className={`login-social-button social-${id}`}
              disabled={providersLoading || !provider?.enabled || submitting || socialPending !== null || id !== 'google' && isSignup && !termsAccepted}
              onClick={() => { setSocialPending(id); window.location.assign(socialLoginUrl(id, isSignup && termsAccepted ? TERMS_VERSION : undefined)) }}>
              <span className="login-social-mark" aria-hidden="true">{id === 'google' ? <svg className="google-mark" viewBox="0 0 48 48"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.9-.4-4.3H24v8.1h11a9.4 9.4 0 0 1-4.1 6.2v5.2h6.7c3.9-3.6 6-8.9 6-15.2Z"/><path fill="#34A853" d="M24 44c5.4 0 9.9-1.8 13.2-4.8l-6.7-5.2c-1.8 1.2-4 1.9-6.5 1.9-5 0-9.2-3.4-10.7-7.9H6.4v5.3A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M13.3 28a12 12 0 0 1 0-7.9v-5.3H6.4a20 20 0 0 0 0 18.5l6.9-5.3Z"/><path fill="#EA4335" d="M24 12.2c2.9 0 5.5 1 7.5 3l5.8-5.8C33.9 6.2 29.4 4 24 4A20 20 0 0 0 6.4 14.8l6.9 5.3c1.5-4.5 5.7-7.9 10.7-7.9Z"/></svg> : id === 'facebook' ? 'f' : <svg width="18" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M17.05 12.54c.03 3.25 2.85 4.33 2.88 4.34-.02.08-.45 1.55-1.49 3.07-.9 1.31-1.83 2.62-3.3 2.65-1.44.03-1.91-.85-3.56-.85-1.65 0-2.17.82-3.54.88-1.42.05-2.5-1.42-3.4-2.73-1.85-2.68-3.26-7.58-1.36-10.88a5.27 5.27 0 0 1 4.47-2.7c1.4-.03 2.72.94 3.57.94.85 0 2.45-1.16 4.13-.99.7.03 2.68.28 3.95 2.14-.1.06-2.36 1.37-2.35 4.13zM14.34 4.45C15.09 3.54 15.6 2.28 15.46 1c-1.08.04-2.39.72-3.17 1.63-.7.8-1.31 2.08-1.15 3.3 1.21.09 2.45-.62 3.2-1.48z"/></svg>}</span>
              {socialPending === id ? 'Connecting…' : `Continue with ${name}`}
            </button>
          })}
        </div>
        <p className="login-social-note">Continue securely with your connected account.</p>
        <div className="login-auth-divider"><span>or continue with email</span></div>
        </>}

        <div className="auth-mode-switch" role="tablist" aria-label="Account access">
          <button type="button" role="tab" aria-selected={!isSignup} className={!isSignup ? 'active' : ''} onClick={() => switchMode('signin')}>Sign in</button>
          <button type="button" role="tab" aria-selected={isSignup} className={isSignup ? 'active' : ''} onClick={() => switchMode('signup')}>Create account</button>
        </div>

        <form onSubmit={submit}>
          {isSignup && <>
            <label htmlFor="signup-name">Full name</label>
            <input id="signup-name" name="name" autoComplete="name" placeholder="Your name" value={displayName} onChange={event => setDisplayName(event.target.value)} required />
          </>}
          <label htmlFor="login-email">Email</label>
          <input id="login-email" name="email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={event => setEmail(event.target.value)} required />
          <label htmlFor="login-password">Password</label>
          <div className="login-password-wrap"><input id="login-password" name="password" autoComplete={isSignup ? 'new-password' : 'current-password'} type={showPassword ? 'text' : 'password'} placeholder={isSignup ? 'At least 8 characters' : 'Enter your password'} minLength={isSignup ? 8 : undefined} value={password} onChange={event => { setPassword(event.target.value); setSignupMessage('') }} required/><button type="button" className="login-password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>
          {isSignup && <>
            <label htmlFor="signup-confirm-password">Confirm password</label>
            <div className="login-password-wrap"><input id="signup-confirm-password" name="confirm-password" autoComplete="new-password" type={showConfirmPassword ? 'text' : 'password'} placeholder="Enter your password again" value={confirmPassword} onChange={event => { setConfirmPassword(event.target.value); setSignupMessage('') }} required/><button type="button" className="login-password-toggle" aria-label={showConfirmPassword ? 'Hide confirmation' : 'Show confirmation'} onClick={() => setShowConfirmPassword(value => !value)}>{showConfirmPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>
            {termsCheckbox}
          </>}
          <button className="login-submit" type="submit" disabled={submitting || isSignup && !termsAccepted}>{submitting ? 'Connecting…' : isSignup ? 'Create account' : 'Sign in'} <ArrowRight size={17}/></button>
        </form>

        {signupMessage && <p className="signup-message validation" role="alert">{signupMessage}</p>}
        {offlineLessonCount > 0 && onOpenOffline && <div className="login-offline-access"><button type="button" className="button subtle-button" onClick={onOpenOffline}><WifiOff size={16}/>Read saved lessons ({offlineLessonCount})</button><small>Available on this device without signing in.</small></div>}
        <div className="login-demo-note"><span className="login-demo-dot"/><span><b>Secure account access</b><br/>Your account session is managed securely by Cloud Learning.</span></div>
        </>}
      </section>
    </div>
    <footer className="login-footer"><span>Learn at your own pace.</span><span>Cloud Learning <i>·</i> Your learning companion</span></footer>
    {termsOpen && <TermsAndConditions onClose={() => setTermsOpen(false)}/>}
    {privacyOpen && <PrivacyNotice onClose={() => setPrivacyOpen(false)}/>}
    {refundOpen && <RefundPolicy onClose={() => setRefundOpen(false)}/>}
  </main>
}
