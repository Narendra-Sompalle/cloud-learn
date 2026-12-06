export type RazorpayConfirmation = {
  razorpay_payment_id: string
  razorpay_subscription_id: string
  razorpay_signature: string
}

type CheckoutDetails = {
  subscription_id: string
  key_id: string
  email: string
}

type RazorpayOptions = {
  key: string
  subscription_id: string
  name: string
  prefill: { email: string }
  handler: (confirmation: RazorpayConfirmation) => void
  modal: { ondismiss: () => void }
}

type Razorpay = new (options: RazorpayOptions) => { open(): void }

declare global {
  interface Window {
    Razorpay?: Razorpay
  }
}

let loading: Promise<Razorpay> | undefined

function loadRazorpay(): Promise<Razorpay> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay)
  if (!loading) {
    loading = new Promise<Razorpay>((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://checkout.razorpay.com/v1/checkout.js'
      script.async = true
      script.onload = () => {
        if (window.Razorpay) resolve(window.Razorpay)
        else reject(new Error('Razorpay checkout is unavailable.'))
      }
      script.onerror = () => reject(new Error('Could not load Razorpay checkout. Try again.'))
      document.head.append(script)
    }).catch(error => {
      loading = undefined
      throw error
    })
  }
  return loading
}

export async function openRazorpayCheckout(details: CheckoutDetails, checkout?: Razorpay): Promise<RazorpayConfirmation | null> {
  const Checkout = checkout ?? await loadRazorpay()
  return new Promise(resolve => {
    const modal = new Checkout({
      key: details.key_id,
      subscription_id: details.subscription_id,
      name: 'Cloud Learning Premium',
      prefill: { email: details.email },
      handler: resolve,
      modal: { ondismiss: () => resolve(null) },
    })
    modal.open()
  })
}
