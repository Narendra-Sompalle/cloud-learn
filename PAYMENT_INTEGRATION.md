# Premium subscriptions and payment testing

CloudPath starts new Premium subscriptions through Razorpay. Monthly and yearly prices come from **Admin → Subscription pricing**. The backend creates a Razorpay plan when a price is first used and saves the agreed amount and currency with each subscription. Price edits apply to future checkouts. Unfinished Razorpay checkouts can be resumed or cancelled from `/subscribe` during the 24-hour authorization window. Razorpay subscriptions are created for up to 120 monthly or 10 yearly billing cycles.

## Run a Razorpay Test Mode checkout locally

Generate the Test Mode API keys in the Razorpay Dashboard. Add them to `backend/.env` and restart the backend. Keep the API secret on the backend.

```dotenv
PAYMENT_PROVIDER=razorpay
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...
```

Run both commands from the `cloudpath-backend` directory in separate terminals after starting the local PostgreSQL database.

```sh
cd backend
.venv/bin/python -m alembic upgrade head && .venv/bin/python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

```sh
cd frontend
VITE_API_PROXY_TARGET=http://127.0.0.1:8000 npm run dev
```

Sign in at `http://localhost:5173/subscribe` with a test learner. Select Monthly or Yearly and then **Continue to Razorpay**. Use [Razorpay's Test Mode payment instructions](https://razorpay.com/docs/payments/subscriptions/test/). When checkout returns, CloudPath validates its signature, matches the paid invoice to a captured payment through the Razorpay API, and records the payment mode. A mandate awaiting its first confirmed charge shows **Checkout pending**. Use **Check payment status** if the charge confirmation is delayed. A successful simulation appears as **Test payment** in subscription history, and the learner stays Free.

Premium access requires a captured Live Mode payment and a current paid period. For older Razorpay receipts awaiting mode verification, use **Verify payment** in subscription history with the matching Razorpay account and mode configured on the backend.

Use a separate test learner to exercise the other plan. Also check that dismissing the payment modal lets you resume and that cancelling a pending checkout lets you select a different plan.

## Test webhooks and renewals

To receive actual Razorpay webhooks, configure a publicly reachable HTTPS endpoint in Test Mode at `/api/v1/webhooks/razorpay-subscriptions`. Set `RAZORPAY_WEBHOOK_SECRET` in `backend/.env` to the matching secret. Subscribe to `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.paused`, `subscription.resumed`, `subscription.cancelled`, `subscription.completed`, and `subscription.updated`. The initial checkout and manual payment status check can use the server-side Razorpay API directly from localhost. [Razorpay webhook testing](https://razorpay.com/docs/webhooks/validate-test/)

Local regression tests simulate provider responses with a disposable database. They cover both plans, pending and paid states, signature checks, duplicate deliveries, renewal failures and cancellation.

```sh
cd backend
.venv/bin/python -m pytest tests/test_razorpay_subscriptions.py
```

```sh
cd frontend
npm test
npm run build
```
