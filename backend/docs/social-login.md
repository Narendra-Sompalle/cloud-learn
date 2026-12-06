# Social sign-in

Google, Facebook, and Apple use server-side authorization code flows. A new user
chooses a provider account and accepts the Cloudpath terms to create a learner
profile without a password. From **Log in → Continue with Google**, first-time users
accept the terms after returning from Google. Returning users go straight into
the app and are identified by Google's stable subject ID.

Instagram's current login API is for professional business and creator accounts,
not general consumer sign-in, so the portal does not offer an Instagram button.
See [Meta's Instagram documentation](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/).

## Install and migrate

From `backend/`, with your backend Python environment active:

```sh
python -m pip install -e '.[dev]'
alembic upgrade head
python -m uvicorn app.main:app --reload
```

Migration `0040_social_login` adds `social_identities` and `oauth_attempts`.
Migration `0065_google_signups` adds the temporary consent step for new Google users.
Your configured PostgreSQL credentials must work before starting a login flow.

## Configure provider applications

Put these settings in the backend's ignored `.env`. Restart the backend after
changes. The Google API key used for AI is separate from Google OAuth credentials.
No OAuth client secret or Apple private key belongs in frontend configuration.

For local Google/Facebook testing use the same hostname throughout:

```dotenv
OAUTH_FRONTEND_URL=http://localhost:5173
OAUTH_CALLBACK_BASE_URL=http://localhost:5173
GOOGLE_OAUTH_CLIENT_ID=your-web-client-id
GOOGLE_OAUTH_CLIENT_SECRET=your-web-client-secret
FACEBOOK_OAUTH_CLIENT_ID=your-meta-app-id
FACEBOOK_OAUTH_CLIENT_SECRET=your-meta-app-secret
FACEBOOK_GRAPH_VERSION=v25.0
```

The Vite development server already proxies `/api` to the backend. Open the portal
at `http://localhost:5173`, and register these exact callback URLs:

| Provider | Registered redirect URI |
| --- | --- |
| Google | `http://localhost:5173/api/v1/auth/oauth/google/callback` |
| Facebook | `http://localhost:5173/api/v1/auth/oauth/facebook/callback` |
| Apple | `https://YOUR-DOMAIN/api/v1/auth/oauth/apple/callback` |

- **Google:** Create an OAuth client with type Web application, configure its
  consent screen and test users, then register the redirect URI. The requested
  scopes are `openid email profile`. See [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).
- **Facebook:** Configure Facebook Login for your Meta app, register its valid
  OAuth redirect URI, and request `email` and `public_profile`. Configure app
  roles/test users during development, and complete Meta's requirements before
  enabling public access. Use the Graph API version enabled for your app via
  `FACEBOOK_GRAPH_VERSION`. A user must share an email to create a new account.
  See [Facebook Login](https://developers.facebook.com/docs/facebook-login/manually-build-a-login-flow/).
- **Apple:** Configure a Services ID associated with an enabled primary App ID,
  a registered HTTPS web domain and return URL, and a Sign in with Apple private
  key. Set `APPLE_OAUTH_CLIENT_ID` to the Services ID, `APPLE_TEAM_ID`,
  `APPLE_KEY_ID`, and `APPLE_PRIVATE_KEY` to the PEM signing key. For example,
  use a single quoted dotenv value with literal `\n` between PEM lines.
  The backend generates a short lived client secret signed with ES256. Apple
  replies with a form POST, so its temporary browser cookie uses Secure and
  SameSite=None. Apple is disabled when the callback origin is HTTP. Use a real
  registered HTTPS development domain to test Apple; a localhost callback does
  not work. Apple private relay email addresses are supported. Display names
  default to the email prefix because Apple's unsigned first-login name form
  field is not used as an identity claim. See [Apple web configuration](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web/).

For production, set both OAuth origins to the public HTTPS portal origin, route
`/api` to the backend, and configure matching `CORS_ALLOWED_ORIGINS`. Both settings
accept origins only, with no path/query/fragment. A separate backend origin may
be used when it shares the portal's site, but all API calls and callbacks must
use the same backend host so session cookies work. Unrelated sites are not
supported by the current SameSite=Lax session cookie policy. Register the final
production callbacks in each provider console. Only configured providers are
enabled by `GET /api/v1/auth/providers`; this endpoint returns no secrets.

## Account handling and callback protection

An email match never silently merges provider identities with an existing
password account or another provider account. Users with an existing matching
email are directed to their original sign-in method. Account linking is not part
of this flow. This protects existing accounts, including administrators, from
email-based takeover. A new social account is always a normal learner.

The backend checks state against a browser cookie, provider, and ten-minute
database expiry, then atomically consumes it before exchanging the code. Google
also uses PKCE. Google/Apple ID tokens require an RS256 signature from their
fixed JWKS endpoint, issuer, audience, expiry, issued-at, subject, and nonce.
Facebook access tokens are checked against the application and subject using
`debug_token` before reading the user's profile. Provider tokens are discarded
after login. The frontend receives only the existing HttpOnly Cloudpath session
cookie and a fixed error code on failures. Do not enable query-string access
logging for callback endpoints at your production proxy, because OAuth codes
are delivered in their query string by Google and Facebook.

Expired login attempts are removed when a new attempt starts. Single use state
works across backend workers because attempts are stored in PostgreSQL.

## Checks

```sh
python -m pytest tests/test_social_auth.py tests/test_auth_api.py
```

The automated checks use SQLite and signed test tokens. Complete a real browser
login, cancellation, and repeat login for each configured provider before rollout;
provider console configuration cannot be validated by unit tests.
