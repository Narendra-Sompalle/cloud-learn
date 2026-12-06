import { X } from 'lucide-react'

export default function RefundPolicy({ onClose }: { onClose: () => void }) {
  return <div className="terms-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="terms-dialog" role="dialog" aria-modal="true" aria-labelledby="refund-title" onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
      <header><div><span className="terms-eyebrow">CLOUD LEARNING · PURCHASES</span><h2 id="refund-title">Refund Policy</h2><p>Effective date: November 21, 2026</p></div><button type="button" onClick={onClose} aria-label="Close Refund Policy"><X size={19}/></button></header>
      <div className="terms-body">
        <p>This policy applies to paid digital items offered by Cloud Learning, such as AI usage tokens, when checkout is enabled. It does not limit any refund, cancellation, or consumer rights that cannot legally be excluded where you live.</p>
        <h3>Before you pay</h3>
        <p>Review the package, amount, currency, and payment method shown by the checkout before confirming payment. Payments are processed by Razorpay when that provider is enabled. The payment provider may also apply its own terms.</p>
        <h3>Failed, pending, or duplicate payments</h3>
        <p>Pending, failed, or expired payments do not qualify for digital-item credit unless the payment provider confirms that payment was captured. If you were charged but the purchased item was not credited, or you see a duplicate charge, submit a Support request under “Billing and refunds.” Include the purchase or payment reference and date; do not include full card details, passwords, or verification codes.</p>
        <h3>Refund requests</h3>
        <p>We review refund requests under applicable law, the payment provider’s rules, and the circumstances of the transaction. Approved refunds are returned through the original payment method where supported. Refund timing depends on the payment provider and your bank. If a refund is processed, the related digital-item credit may be reversed or adjusted to prevent continued use of refunded items.</p>
        <h3>How to contact us</h3>
        <p>Submit a Support request in Cloud Learning and select “Billing and refunds.” We may ask for information needed to locate and verify the transaction. We will not ask you to share your password, full card number, or one-time verification code.</p>
      </div>
      <footer><button className="button primary" type="button" onClick={onClose}>Close</button></footer>
    </section>
  </div>
}
