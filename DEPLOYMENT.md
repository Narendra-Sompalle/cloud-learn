# Deploy Cloud Learning

## Hosting choice

Put the web and backend source in a **private GitHub repository**. Connect it
to a **paid Render Docker web service**, and use **Supabase PostgreSQL** for the
database. Render builds the image directly from GitHub. The root Dockerfile
serves the web app, API, and course files from one HTTPS origin so session
cookies work for account verification, Google sign-in, and admin invitations.

Add a Render persistent disk for uploaded lessons and assets. The paid web
service can reach Gmail SMTP on port 587. Render Free blocks that port and
does not support persistent disks. Cloudflare Pages can host the Vite frontend
if the API and storage are hosted separately. Vercel Hobby is limited to
personal, noncommercial projects. Supabase provides the database in this
setup.

- [Render Docker hosting](https://render.com/docs/docker)
- [Render SMTP rules](https://render.com/articles/can-i-send-email-over-smtp-from-render)
- [Render persistent disks](https://render.com/docs/disks)
- [Supabase connection strings](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [Cloudflare Pages build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/)
- [Vercel Hobby plan](https://vercel.com/docs/plans/hobby)

## GitHub and Render setup

1. Use the `cloudpath-backend` directory as the Git repository. Review the
   files being committed, including the new migrations. Keep private database
   backups, local data, and backend `.env` files out of GitHub. The Docker
   build context only includes the application source and build files.
2. Create a Supabase project. Copy the **Session pooler** connection string
   from **Connect** for an IPv4-compatible connection. Replace the scheme
   with `postgresql+psycopg://` and set `sslmode=require`. Disable the
   [Supabase Data API](https://supabase.com/docs/guides/api/securing-your-api)
   because this app accesses PostgreSQL through FastAPI.
3. On Render, create a **Web Service** from the GitHub repository. Choose
   **Docker**, use the repository root as the build context, and use
   `./Dockerfile`. Set the health check path to `/health/ready`. Attach a
   persistent disk at `/var/data`.
4. Set these values in Render's **Environment** tab. Use your actual
   service URL in place of the example.

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Private Supabase PostgreSQL connection string |
   | `MIGRATION_DATABASE_URL` | Optional owner connection if different from the runtime role |
   | `OAUTH_FRONTEND_URL` | `https://your-service.onrender.com` |
   | `OAUTH_CALLBACK_BASE_URL` | Same public HTTPS origin |
   | `CORS_ALLOWED_ORIGINS` | Same public HTTPS origin |
   | `PUBLIC_CERTIFICATE_BASE_URL` | Same public HTTPS origin |
   | `STORAGE_LOCAL_DIR` | `/var/data/objects` |
   | `STORAGE_PUBLIC_BASE_URL` | `/media` |
   | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Values from the production Google Web OAuth client |
   | `SMTP_HOST`, `SMTP_PORT` | `smtp.gmail.com`, `587` |
   | `SMTP_USERNAME`, `SMTP_FROM_EMAIL`, `SMTP_APP_PASSWORD` | Production Gmail sender and a new Gmail app password |

5. In Google Auth Platform, register the exact redirect URI
   `https://your-service.onrender.com/api/v1/auth/oauth/google/callback`.
   Use fresh credentials before making a public release.
6. On a fresh database, wait for the backend to finish its migrations. Create
   only the intended administrator by running `python -m scripts.seed_admin`
   in the service shell with `ADMIN_EMAIL`, `ADMIN_PASSWORD` and optionally
   `ADMIN_DISPLAY_NAME` set privately for that command. Sign into `/admin`
   and onboard the course ZIP. If moving an existing course instead, transfer
   its database records and the files from the old storage directory together.
7. Keep Razorpay in Test Mode in staging. After testing, configure the live
   keys and signed webhook at `/api/v1/webhooks/razorpay-subscriptions` if
   launching paid plans. See [Payment integration](PAYMENT_INTEGRATION.md).

Before going public, open the deployed URL in a fresh browser. Verify password
signup by receiving a code in an inbox you control, sign in with Google, open the
published course and its assets, and check an admin invitation and a Razorpay
test checkout.
