# TRUTH & DARE — Security Upgrade 1

This upgrade hardens the existing application without replacing the current Next.js, Express, Socket.IO, MongoDB, or game-engine architecture.

## Changes by file

### Backend

- `server/src/config.js`
  - Production startup now requires `MONGODB_URI`, an explicit `CLIENT_URL`, and a `JWT_SECRET` of at least 32 characters.
  - The insecure development fallback secret is only available outside production.
- `server/src/data/index.js`
  - In-memory storage remains available for local development.
  - Production no longer falls back to volatile memory when MongoDB is missing or unavailable; startup fails instead.
- `server/src/middleware/auth.js`
  - JWT signing and verification explicitly use HS256.
  - Async authentication middleware forwards unexpected errors to Express error handling.
  - Authenticated Socket.IO sockets also store their user ID in `socket.data` for safe moderation/revocation workflows.
- `server/src/index.js`
  - Adds proxy awareness in production, disables the `X-Powered-By` header, and sets a no-referrer policy.
  - Adds global API, authentication, login, and guest rate limits.
  - Exposes the Socket.IO server to protected admin routes for account connection revocation.
- `server/src/routes/auth.js`
  - New registrations require at least 8 characters; bcrypt's 72-byte limit is validated correctly.
  - Guest usernames are restricted to the same safe character set as registered usernames.
  - Password changes verify the current password for password-based accounts and use bcrypt cost 12.
  - Production forgot-password requests return an explicit unavailable response until a real email provider is configured; no fake reset email is claimed.
  - Google OAuth now uses a random state value stored in an HttpOnly, SameSite=Lax cookie and validates it on callback.
  - Google account email verification is required, OAuth network calls have a timeout, and the app token is returned in a URL fragment instead of a query string.
- `server/src/socket/index.js`
  - Room join attempts are rate-limited per user.
  - Room passwords are capped at bcrypt's safe 72-byte input limit.
  - WebRTC signaling now checks that sender and recipient are members of the same active room, requires a connected RTC recipient in that room, and limits signaling payload size.
  - Main-namespace disconnect handling checks room-specific remaining sockets so one tab/device does not incorrectly mark another same-room tab offline, and a socket in a different room does not keep the old room player online.
- `server/src/routes/admin.js`
  - Banning a user disconnects their active main and RTC sockets immediately.
  - Admin user listing still includes the email and moderation flags needed by the admin UI.
- `server/src/utils.js`
  - Public user payloads no longer expose account email, admin status, or ban status.
  - A separate `privateUser` serializer includes owner-only account details without exposing password hashes.
- `server/src/routes/users.js`
  - Own-profile responses use the private serializer; public/social responses continue to use the public serializer.
- `server/.env.example`
  - Documents the production JWT secret requirement and exact frontend origin configuration.

### Frontend

- `src/app/login/page.jsx`
  - Reads the Google OAuth token from the URL fragment and removes it from browser history after capture. A query-string fallback remains for older deployments.
- `src/app/register/page.jsx`
  - Registration password input now matches the backend's 8-character minimum.
- `src/app/settings/page.jsx`
  - Password changes include the current password when the account already has a password; Google-only accounts can set their first password.
- `src/lib/i18n.js`
  - Registration password guidance updated to 8 characters in English and Bangla.

## Required production environment

Set these in the backend hosting provider:

```env
NODE_ENV=production
MONGODB_URI=mongodb+srv://...
JWT_SECRET=<random secret with at least 32 characters>
CLIENT_URL=https://your-frontend-domain.example
```

Generate a strong JWT secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

If Google login is enabled, also configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL`, and add the exact callback URL to the Google OAuth client configuration.

## Compatibility notes

- Existing JWTs remain compatible as long as the existing `JWT_SECRET` value is retained; do not rotate it during this deployment unless you intend to sign users out.
- Existing 6- or 7-character account passwords can still be used to log in. New registrations and password changes require at least 8 characters.
- Existing room, game, chat, and Socket.IO event names are unchanged.
- Google OAuth callback behavior changes from `?token=` to `#token=`; the updated login page supports both formats during rollout.
- Production password-reset email delivery is intentionally not advertised as working until an email provider and one-time reset-token flow are implemented.

## Verification performed

- Node syntax checks were run for all backend JavaScript source files.
- Public/private user serializer behavior was tested with Node assertions.
- Production configuration guard and production MongoDB fail-closed behavior were reviewed in source.
- Full dependency installation and Next.js production build could not be run in this environment because the npm package cache did not contain the required packages and network installation was unavailable.

## Remaining security work

- The frontend currently stores bearer tokens in `localStorage`. A future same-site/BFF deployment can move authentication to Secure, HttpOnly cookies with CSRF protection to reduce token theft risk from any future XSS.
- Add a real email provider and expiring, single-use password-reset tokens before enabling production password recovery.
- Configure TURN servers for reliable WebRTC connectivity; TURN credentials should be short-lived and generated server-side.
- Add Redis-backed rate limits and presence before running multiple backend instances.
- Add automated integration tests and dependency vulnerability scans in CI.
