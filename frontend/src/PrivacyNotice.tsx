import { X } from 'lucide-react'

export default function PrivacyNotice({ onClose }: { onClose: () => void }) {
  return <div className="terms-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="terms-dialog" role="dialog" aria-modal="true" aria-labelledby="privacy-title" onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
      <header><div><span className="terms-eyebrow">CLOUD LEARNING · PRIVACY</span><h2 id="privacy-title">Privacy Notice</h2><p>Effective date: November 21, 2026</p></div><button type="button" onClick={onClose} aria-label="Close Privacy Notice"><X size={19}/></button></header>
      <div className="terms-body">
        <p>This notice explains how Cloud Learning handles information when you use the website and learning services. It should be read with the Terms and Conditions. Privacy laws where you live may give you additional rights.</p>

        <h3>Information we handle</h3>
        <ul>
          <li><b>Account and profile:</b> email address, display name, password hash, profile details, and sign-in provider identifiers.</li>
          <li><b>Learning activity:</b> enrolled courses, saved lessons, progress, quiz and practice answers, exam attempts and results, certificates, rewards, and challenge activity.</li>
          <li><b>Community and support:</b> follow relationships, public questions and answers, reports, blocks, notifications, and support requests and replies.</li>
          <li><b>Security and service records:</b> authentication sessions and activity needed to operate, troubleshoot, and protect the Service.</li>
          <li><b>Purchases:</b> package, amount, currency, payment status, and payment-provider transaction identifiers. If checkout is enabled, Razorpay processes payment credentials; Cloud Learning does not ask you to submit full card details through its own forms.</li>
          <li><b>AI requests:</b> prompts and the lesson context you choose to send when using an AI learning feature.</li>
        </ul>

        <h3>How we use information</h3>
        <p>We use this information to create and secure accounts; provide lessons, practice tests, community features, and support; remember progress; deliver rewards; process purchases; prevent abuse and fraud; maintain and improve the Service; and comply with legal obligations.</p>

        <h3>When information is shared</h3>
        <p>We share information with service providers only as needed to run a feature or operate the Service. Connected sign-in options include Google, Facebook, and Apple; AI learning requests are sent to Google’s Gemini service; and, if checkout is enabled, Razorpay processes payment requests. Hosting and database providers depend on the Cloud Learning operator’s deployment configuration. These providers may process information in locations where they or their systems operate and under their own privacy terms. Public questions, answers, profile details, and other content you choose to make public can be seen by other users. Voucher issuers or merchants may receive information needed to provide an offer when you choose to redeem it. We may also disclose information when required by law or needed to protect users, rights, or the Service.</p>

        <h3>Cookies and device storage</h3>
        <p>Cloud Learning uses an essential sign-in session cookie to keep you authenticated. Lessons you save for offline access are stored in your browser on that device. Setup checks for practice exams run locally: camera access is checked on the device, the camera turns off after the check, and Cloud Learning does not record or upload camera video through these checks. Display detection checks the number of connected screens.</p>

        <h3>Retention and deletion</h3>
        <p>We keep information while needed to provide the Service and for legitimate security, support, payment, fraud-prevention, and legal purposes. The retention period depends on the type of record and applicable requirements; this notice does not set a fixed retention schedule. You can delete your account in Settings. Deletion removes the account and associated learner data, but records we must or may keep for legal, security, payment, or fraud-prevention purposes may remain for the required period. Public discussion contributions may be retained with the author identity removed to preserve the conversation. Offline lessons must be removed from the browser or device separately.</p>

        <h3>Your choices and rights</h3>
        <p>You can update some profile information in the Service and request account deletion in Settings. Depending on your location, you may also have rights to access, correct, restrict, object to, or request a copy of your personal information. To ask a question or make a privacy request, submit a Support request through Cloud Learning and choose “Privacy request.” We may need to verify your identity before acting. You may also have the right to complain to your local privacy regulator.</p>

        <h3>Children and age requirements</h3>
        <p>The Service is not intended for anyone below the minimum age stated in the Terms and Conditions. Where law requires parental consent or authorization, an account may be used only after that consent or authorization is obtained in the legally required form. If you believe a child has provided personal information in violation of these requirements, contact Support.</p>

        <h3>Security and changes</h3>
        <p>We use reasonable safeguards designed to protect information, but no online service can guarantee absolute security. We may update this notice as the Service or legal requirements change and will provide notice of material updates. For privacy questions or requests, use the Support area in Cloud Learning.</p>
      </div>
      <footer><button className="button primary" type="button" onClick={onClose}>Close</button></footer>
    </section>
  </div>
}
