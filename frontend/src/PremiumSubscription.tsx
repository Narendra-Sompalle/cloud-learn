import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, BadgeCheck, CircleAlert, FlaskConical, LoaderCircle, ShieldCheck } from 'lucide-react'
import { api, type PaymentPlanCatalog, type UserSubscription } from './api'
import { openRazorpayCheckout } from './razorpayCheckout'
import './premium-subscription.css'

const cash = (minor: number | null, currency: string) => minor == null ? 'Price not set' : new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(minor / 100)
const date = (value: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value)) : '—'
const planName = (code: UserSubscription['plan_code']) => code === 'yearly' ? 'Yearly plan' : code === 'monthly' ? 'Monthly plan' : 'Cloud Learning Premium'
const amount = (subscription: UserSubscription) =>
  subscription.billing_amount_minor != null && subscription.billing_currency
    ? cash(subscription.billing_amount_minor, subscription.billing_currency) : null
const tokenLabel = (tokens: number) => `${tokens.toLocaleString()} tokens`

function paymentNotice(subscription: UserSubscription) {
  if (subscription.premium_active) return 'Payment confirmed.'
  if (subscription.payment_mode === 'test') return 'Test payment recorded. A Live Mode payment is required for Premium.'
  return 'Waiting for Razorpay to confirm the subscription charge.'
}

export default function PremiumSubscription({ onBack, returnToReview, onSubscriptionChanged }: {
  onBack: () => void; returnToReview?: string; onSubscriptionChanged: () => void;
}) {
  const [catalog, setCatalog] = useState<PaymentPlanCatalog | null>(null)
  const [current, setCurrent] = useState<UserSubscription | null>()
  const [history, setHistory] = useState<UserSubscription[]>([])
  const [selected, setSelected] = useState<'monthly' | 'yearly'>('monthly')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const premiumActive = current === undefined ? undefined : current?.premium_active === true

  const refresh = useCallback(async () => {
    const subResult = await api.mySubscription()
    setCurrent(subResult.current)
    setHistory(subResult.history)
    if (!subResult.current?.premium_active) setCatalog(await api.paymentPlans())
    return subResult.current
  }, [])

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const subscription = await refresh()
        if (active && subscription?.status === 'pending' && subscription.plan_code) setSelected(subscription.plan_code)
      } catch (reason) { if (active) setError(reason instanceof Error ? reason.message : 'Could not load subscription details.') }
      finally { if (active) setLoading(false) }
    }
    void load()
    return () => { active = false }
  }, [refresh])

  useEffect(() => {
    if (premiumActive !== undefined) onSubscriptionChanged()
  }, [premiumActive, onSubscriptionChanged])

  useEffect(() => {
    if (current?.status !== 'pending' || busy) return
    let stopped = false
    let timer = 0
    async function poll(remaining: number) {
      await refresh().catch(() => {})
      if (!stopped && remaining > 1) timer = window.setTimeout(() => void poll(remaining - 1), 5000)
    }
    timer = window.setTimeout(() => void poll(12), 5000)
    return () => { stopped = true; window.clearTimeout(timer) }
  }, [current?.status, busy, refresh])

  const plans = catalog?.plans ?? []
  const checkoutMode = catalog?.checkout_mode
  const pending = current?.status === 'pending'
  const testPayment = current?.payment_mode === 'test'
  const chosenPlan = plans.find(plan => plan.code === (pending ? current.plan_code : selected))
  const selectedPlan = pending ? chosenPlan : chosenPlan?.amount_minor ? chosenPlan : plans.find(plan => plan.amount_minor)
  const pendingPriceChanged = Boolean(pending && current.billing_amount_minor != null &&
    (selectedPlan?.amount_minor !== current.billing_amount_minor || selectedPlan?.currency !== current.billing_currency))
  const canStartCheckout = Boolean(checkoutMode && selectedPlan?.amount_minor && (!current || pending) && !pendingPriceChanged)
  const subscribe = async () => {
    if (!canStartCheckout || !selectedPlan || busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const details = await api.createPremiumSubscription(selectedPlan.code)
      const confirmation = await openRazorpayCheckout(details)
      if (confirmation) {
        const subscription = await api.verifyPremiumSubscription(details.id, confirmation)
        setNotice(paymentNotice(subscription))
      } else {
        setNotice('Checkout closed. You can resume it when you’re ready.')
      }
      await refresh()
    } catch (reason) {
      await refresh().catch(() => {})
      setError(reason instanceof Error ? reason.message : 'Could not complete checkout.')
    }
    finally { setBusy(false) }
  }

  const checkPayment = async (subscriptionId: string) => {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const subscription = await api.syncPremiumSubscription(subscriptionId)
      await refresh()
      setNotice(paymentNotice(subscription))
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not check payment status.') }
    finally { setBusy(false) }
  }

  const cancel = async () => {
    if (!current || current.provider !== 'razorpay' || busy) return
    const pending = current.status === 'pending'
    const message = pending ? 'Cancel the pending checkout?' : testPayment ? 'Cancel the test renewal?'
      : current.premium_active ? 'Cancel automatic renewal? Premium stays active through the paid period.' : 'Cancel automatic renewal?'
    if (!window.confirm(message)) return
    setBusy(true); setError(''); setNotice('')
    try {
      const subscription = await api.cancelSubscription(current.id)
      await refresh()
      setNotice(pending && !subscription.premium_active ? 'Checkout cancelled.'
        : subscription.payment_mode === 'test' ? 'Test renewal cancelled.' : 'Automatic renewal cancelled.')
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not cancel the subscription.') }
    finally { setBusy(false) }
  }

  const noticeMessage = notice && <div className="premium-notice" role="status"><ShieldCheck size={17}/>{notice}</div>
  const errorMessage = error && <div className="premium-error" role="alert"><CircleAlert size={17}/>{error}</div>
  const historyRows = history.map(item => <div key={item.id}>
    <span><b>{planName(item.plan_code)}</b><small>{[item.started_at || item.expires_at ? date(item.started_at || item.expires_at) : null, amount(item)].filter(Boolean).join(' · ')}</small></span>
    {item.status === 'unverified' && item.provider === 'razorpay'
      ? <button className="premium-cancel" onClick={() => void checkPayment(item.id)} disabled={busy}>Verify payment</button>
      : <span className={`premium-status ${item.payment_mode === 'test' ? '' : item.status}`}>
        {item.payment_mode === 'test' ? 'Test payment' : item.status.replace('_', ' ')}
      </span>}
  </div>)

  if (current?.premium_active) return <main className="premium-page subscription-page">
    <div className="premium-wrap">
      <button className="premium-back" onClick={onBack}><ArrowLeft size={17}/> Back to learning</button>
      <header className="premium-management-heading"><h1>Manage subscription</h1><p>Your Premium plan and billing details.</p></header>
      {noticeMessage}
      {errorMessage}
      <section className="premium-membership" aria-labelledby="premium-membership-plan">
        <header>
          <h2 id="premium-membership-plan">{planName(current.plan_code)}</h2>
          <span className="premium-status active"><BadgeCheck size={15}/> Active</span>
        </header>
        <dl>
          <div><dt>Paid through</dt><dd>{date(current.expires_at)}</dd></div>
          {amount(current) && <div><dt>Plan price</dt><dd>{amount(current)} / {current.plan_code === 'yearly' ? 'year' : 'month'}</dd></div>}
          {current.cancel_at_period_end
            ? <div><dt>Automatic renewal</dt><dd>Cancelled</dd></div>
            : current.next_billing_at && <div><dt>Next renewal</dt><dd>{date(current.next_billing_at)}</dd></div>}
        </dl>
        {current.provider === 'razorpay' && !current.cancel_at_period_end &&
          <button className="premium-cancel" onClick={() => void cancel()} disabled={busy}>Cancel renewal</button>}
        {history.length > 0 && <details className="premium-billing-history">
          <summary>Billing history</summary>
          <div className="premium-history">{historyRows}</div>
        </details>}
      </section>
      {returnToReview && <a className="button primary premium-review-return" href={returnToReview}>Return to test review</a>}
    </div>
  </main>

  const allowances = catalog?.allowances
  return <main className="premium-page subscription-page">
    <div className="premium-wrap">
      <button className="premium-back" onClick={onBack}><ArrowLeft size={17}/> Back to learning</button>
      {loading ? <div className="premium-message" role="status"><LoaderCircle className="spin"/> Loading your subscription…</div> : current === undefined ? errorMessage : <>
        <header className="premium-management-heading"><h1>Upgrade to Premium</h1><p>Current plan <strong>Free</strong></p></header>
        {noticeMessage}
        {errorMessage}
        <div className="subscription-layout">
          <section className="subscription-card premium-checkout" aria-labelledby="checkout-title">
            <h2 id="checkout-title">{testPayment ? 'Test checkout complete' : pending ? 'Checkout pending' : current ? 'Subscription renewal' : 'Choose a billing period'}</h2>
            {checkoutMode === 'test' && <p className="subscription-test-note">
              <FlaskConical size={16}/> Razorpay is in Test Mode. Your account stays Free after a test payment.
            </p>}
            {testPayment && <p>Cancel the test renewal to try another checkout.</p>}
            {pending && <p>{planName(current.plan_code)}{amount(current) && ` · ${amount(current)}`}. {pendingPriceChanged ? 'Pricing has changed. Cancel this checkout to choose a new plan.' : 'Resume checkout or check for a confirmed payment.'}</p>}
            {current && !pending && !testPayment && <p>Cancel the existing renewal to choose another plan.</p>}
            {!checkoutMode && !current && <p>Checkout is currently unavailable.</p>}
            {checkoutMode && !plans.some(plan => plan.amount_minor) && !current && <p>Pricing is currently unavailable.</p>}
            {canStartCheckout && !pending && <fieldset className="premium-plans" disabled={busy}>
              <legend className="sr-only">Billing period</legend>
              {plans.filter(plan => plan.amount_minor).map(plan => <label key={plan.code} className="premium-plan">
                <input type="radio" name="billing-period" value={plan.code} checked={selectedPlan?.code === plan.code} onChange={() => setSelected(plan.code)} />
                <span>{plan.name}</span>
                <strong>{cash(plan.amount_minor, plan.currency)} <small>/ {plan.interval_months === 1 ? 'month' : 'year'}</small></strong>
              </label>)}
            </fieldset>}
            {testPayment && plans.length > 0 && <dl className="subscription-prices">
              {plans.map(plan => <div key={plan.code}><dt>{plan.name} plan</dt><dd>{cash(plan.amount_minor, plan.currency)}</dd></div>)}
            </dl>}
            <div className="subscription-actions">
              {canStartCheckout && <button className="premium-subscribe" onClick={() => void subscribe()} disabled={busy}>
                {busy ? <><LoaderCircle className="spin" size={17}/> Processing…</>
                  : <>{pending ? 'Resume checkout' : checkoutMode === 'test' ? 'Try test checkout' : 'Continue to Razorpay'} <ArrowRight size={16}/></>}
              </button>}
              {pending && current.provider === 'razorpay' && <button className="premium-cancel" onClick={() => void checkPayment(current.id)} disabled={busy}>Check payment status</button>}
              {current?.provider === 'razorpay' && !current.cancel_at_period_end && <button className="premium-cancel" onClick={() => void cancel()} disabled={busy}>
                {pending ? 'Cancel checkout' : testPayment ? 'Cancel test renewal' : 'Cancel renewal'}
              </button>}
            </div>
            {canStartCheckout && checkoutMode === 'live' && <p className="subscription-renewal-note">Renews automatically. Cancel anytime.</p>}
          </section>
          <section className="subscription-card" aria-labelledby="compare-title">
            <h2 id="compare-title">Compare plans</h2>
            <table className="subscription-comparison">
              <thead><tr><th scope="col">Feature</th><th scope="col">Free</th><th scope="col">Premium</th></tr></thead>
              <tbody>
                <tr><th scope="row">Daily AI reading</th><td>{allowances ? tokenLabel(allowances.free_reading_tokens) : 'Standard allowance'}</td><td>{allowances ? tokenLabel(allowances.premium_reading_tokens) : 'Higher allowance'}</td></tr>
                <tr><th scope="row">Official answers and AI explanations</th><td>—</td><td>{allowances ? `${tokenLabel(allowances.premium_review_tokens)} for AI per day` : 'Included'}</td></tr>
                <tr><th scope="row">Test history and score comparisons</th><td>—</td><td>Included</td></tr>
                <tr><th scope="row">Custom AI cartoons</th><td>—</td><td>{allowances ? `${allowances.premium_cartoon_generations} per day` : 'Included'}</td></tr>
              </tbody>
            </table>
          </section>
        </div>
        {historyRows.length > 0 && <details className="subscription-card premium-billing-history subscription-past">
          <summary>Subscription history</summary>
          <div className="premium-history">{historyRows}</div>
        </details>}
      </>}
    </div>
  </main>
}
