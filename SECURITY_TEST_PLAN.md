# TRUTH & DARE — Security Upgrade 2
## Deployment & Regression Test Plan

This checklist validates Security Upgrade 1 without changing the existing game protocol or UI.

> Important: These are test procedures, not claims that the production deployment has passed. Run staging tests first. Never run destructive tests against production accounts or data.

## 0. Before testing

- [ ] Keep a copy of the currently deployed frontend and backend versions.
- [ ] Take a MongoDB Atlas backup/snapshot.
- [ ] Confirm the existing `JWT_SECRET` is preserved. Rotating it signs out existing users.
- [ ] Configure backend environment variables: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET` (at least 32 characters), and exact `CLIENT_URL` origin(s).
- [ ] If Google login is enabled, verify `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and exact `GOOGLE_CALLBACK_URL` in Google Cloud Console.
- [ ] Deploy backend to a staging service first, then point a staging frontend at it.

Generate a secret only if creating a new deployment secret intentionally:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## 1. Production configuration fail-closed tests

Run each test in a disposable local process/environment, not on the live service.

- [ ] With `NODE_ENV=production` and no `MONGODB_URI`, backend startup must fail.
- [ ] With `NODE_ENV=production` and `JWT_SECRET` shorter than 32 characters, backend startup must fail.
- [ ] With `NODE_ENV=production` and no `CLIENT_URL`, backend startup must fail.
- [ ] With all required values set, backend should proceed to MongoDB initialization.
- [ ] If MongoDB is unreachable in production, backend must exit rather than switch to in-memory storage.
- [ ] In development only, the documented local development data behavior should remain available.

## 2. HTTP security and authentication tests

Use the staging API base URL below:

```bash
export API="https://YOUR-STAGING-BACKEND"
```

### Headers and CORS

```bash
curl -i "$API/api/health"
curl -i -H 'Origin: https://untrusted.example' "$API/api/health"
curl -i -H 'Origin: https://YOUR-FRONTEND-DOMAIN' "$API/api/health"
```

- [ ] `X-Powered-By` is absent.
- [ ] Security headers from Helmet are present.
- [ ] The configured frontend origin is accepted.
- [ ] An untrusted browser origin is not granted `Access-Control-Allow-Origin`.
- [ ] Confirm the deployed `CLIENT_URL` contains the exact origin only (scheme + host + optional port; no page path).

### Authentication

- [ ] Register a new account with a password of 7 characters: expect HTTP 400.
- [ ] Register with a valid password of 8+ characters: expect HTTP 201.
- [ ] Register with a password exceeding bcrypt's 72-byte UTF-8 limit: expect HTTP 400.
- [ ] Login with correct credentials: expect success.
- [ ] Login with an incorrect password: expect HTTP 401 and a generic error.
- [ ] Call `/api/auth/me` without a token: expect HTTP 401.
- [ ] Call `/api/auth/me` with a valid token: expect HTTP 200.
- [ ] Confirm a public/social user response does not expose email, `isAdmin`, `banned`, or `passwordHash`.
- [ ] Confirm own-profile response includes only intended private account fields and never `passwordHash`.
- [ ] Change password with an incorrect current password: expect HTTP 401.
- [ ] Change password with the correct current password: expect success; old password must stop working and new password must work.
- [ ] Confirm a banned account cannot authenticate or use an existing token after the ban is applied.

### Rate limits

In staging, issue repeated requests to the login endpoint and confirm HTTP 429 after the configured threshold. Do not perform this test from a shared office/public IP where other users may be affected.

- [ ] Login limiter is enforced.
- [ ] Auth/global API limiters are enforced.
- [ ] Rate-limit responses do not include stack traces or secrets.
- [ ] Confirm proxy/IP behavior using the actual hosting provider. Do not increase `trust proxy` blindly.

## 3. Google OAuth tests (only if enabled)

- [ ] Start Google login and confirm the state cookie is HttpOnly and SameSite=Lax; Secure must be present in production.
- [ ] Complete a normal OAuth flow and confirm the user returns to `/login#token=...`.
- [ ] Confirm the frontend removes the token fragment from browser history after reading it.
- [ ] Modify or omit the `state` parameter: callback must reject the request with HTTP 400.
- [ ] Attempt callback without the state cookie: callback must reject the request.
- [ ] Confirm unverified Google email is rejected.
- [ ] Confirm the callback URL exactly matches Google Cloud Console configuration.
- [ ] Confirm Google login still works for an existing linked account and does not create duplicate accounts.

## 4. Socket.IO and multiplayer regression tests

Use two or more real browser sessions with separate accounts. Do not use mocked clients for final acceptance.

- [ ] User A creates a private room; User B joins with the correct password.
- [ ] Joining with a wrong password is rejected.
- [ ] A user who is not a member cannot receive room-private events.
- [ ] Room join rate limit activates under repeated join attempts.
- [ ] Existing game events still work: ready, start, player selection, truth/dare selection, answer/proof, vote/review, score update, next turn, pause/resume, and game end.
- [ ] Chat messages still reach only the intended room/conversation.
- [ ] Disconnect one tab while another tab for the same user remains in the same room; the player must not incorrectly appear offline.
- [ ] Disconnect the user from all tabs; presence should update according to the existing reconnect grace period.
- [ ] Reconnect during the grace period; the player should recover the expected room/game state.
- [ ] Join a different room in another tab and verify it does not incorrectly keep the old room presence online.

## 5. WebRTC signaling authorization tests

Use two authorized players in one staging room and a third account outside that room.

- [ ] A room member can join the RTC namespace for their active room.
- [ ] A user who is not an active room member cannot join that room's RTC channel.
- [ ] A sender cannot signal a user outside the same active room.
- [ ] A sender cannot signal a user who has not joined the RTC room.
- [ ] Oversized signaling payloads are rejected.
- [ ] Leaving the RTC room stops peer signaling to that user.
- [ ] Test voice/video on at least two different networks (for example, home Wi-Fi and mobile data). STUN-only connectivity may fail behind restrictive NAT; configure a TURN service for reliable production calls.

## 6. Admin and moderation tests

- [ ] A normal user receives HTTP 403 from admin-only endpoints.
- [ ] An admin can access intended admin endpoints.
- [ ] Banning a user immediately disconnects their active main Socket.IO and RTC sockets.
- [ ] A banned user cannot reconnect using an old JWT.
- [ ] Unban behavior matches the intended admin policy.
- [ ] User listing still shows the fields required by the admin interface without exposing password hashes or tokens.

## 7. Production smoke test after deployment

- [ ] `/api/health` reports the expected data layer (`mongodb`), not memory.
- [ ] Register/login works on the deployed frontend.
- [ ] Google login works if enabled.
- [ ] Create/join private room works.
- [ ] At least 3 players complete a full round.
- [ ] Chat, reconnect, and presence work.
- [ ] Game history and user stats remain after backend restart.
- [ ] Browser console and backend logs show no uncaught errors or secret values.
- [ ] Verify HTTPS for frontend, backend, and OAuth callback.

## 8. Known remaining work (not covered by this upgrade)

- Frontend bearer tokens remain in `localStorage`; an HttpOnly-cookie/BFF migration needs a coordinated API + Socket.IO + frontend change and CSRF design.
- Password reset email delivery and one-time expiring reset tokens are not implemented. Production endpoint intentionally returns HTTP 503 until configured.
- Rate limits and presence are process-local; use Redis-backed stores/adapters before horizontal scaling.
- TURN credentials should be short-lived and generated server-side; do not expose static TURN secrets in frontend code.
- Add automated CI tests, dependency auditing (`npm audit`), and a supported Node.js version policy.

## 9. Rollback

If staging or production smoke tests fail:

1. Stop rollout; do not apply further schema or environment changes.
2. Redeploy the previous known-good backend and frontend builds.
3. Preserve the existing `JWT_SECRET` and MongoDB data.
4. Review logs and identify the failing test before retrying.
5. Do not restore an old database snapshot unless data corruption is confirmed and the impact is understood.

## Additional regression checks from the full-project upgrade

- Open the same account in two tabs and join the same room in both. Leave from one tab; the other tab should remain a room member.
- Navigate from one room code to another; the previous room should release the current socket membership.
- Attempt WebRTC signaling with a recipient who is not a member of the room; the server must reject it.
- Attempt WebRTC signaling with arbitrary object payloads; only SDP descriptions and ICE candidate payloads should be relayed.
- Disconnect the network during room creation; the create-room control should recover with a timeout message rather than remaining stuck.
- Check the public room list while the API is unavailable; show a recoverable error state rather than presenting an empty list as if no rooms exist.
