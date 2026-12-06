import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(() => vite.close())
const { openRazorpayCheckout } = await vite.ssrLoadModule('/src/razorpayCheckout.ts')

const details = { key_id: 'rzp_test_example', subscription_id: 'sub_example', email: 'learner@example.com' }

test('Razorpay checkout sends the subscription and returns its signed confirmation', async () => {
  const signed = { razorpay_subscription_id: 'sub_example', razorpay_payment_id: 'pay_example', razorpay_signature: 'signed' }
  class Razorpay {
    constructor(options) {
      assert.equal(options.key, details.key_id)
      assert.equal(options.subscription_id, details.subscription_id)
      assert.deepEqual(options.prefill, { email: details.email })
      this.confirm = options.handler
    }
    open() { this.confirm(signed) }
  }
  assert.deepEqual(await openRazorpayCheckout(details, Razorpay), signed)
})

test('closing the Razorpay modal produces no payment confirmation', async () => {
  class Razorpay {
    constructor(options) { this.dismiss = options.modal.ondismiss }
    open() { this.dismiss() }
  }
  assert.equal(await openRazorpayCheckout(details, Razorpay), null)
})
