# TRUTH & DARE — Full Project Upgrade Notes

This upgrade is based on the supplied `TRUTH_DARE_security_testing_pack.zip` source.

## UI/UX changes

- Reworked the global dark theme into a consistent premium gaming visual system.
- Added reusable styles for glass surfaces, cards, buttons, inputs, navigation, room rows, game stages, and auth panels.
- Updated the signed-in navigation with a compact brand mark, clearer active states, and a horizontally scrollable mobile navigation.
- Redesigned the public landing page with a responsive hero and feature cards.
- Redesigned the dashboard header with account progression and live-stat tiles.
- Improved room creation controls and room-code input behavior.
- Updated login and registration panels to use the new visual system.
- Improved keyboard focus visibility and reduced-motion support.
- Added basic Open Graph metadata and a configurable site URL.

## Functional and security fixes

- Room creation now validates client-side room name/player count and reports a connection timeout instead of leaving the button in a permanent loading state if Socket.IO does not connect.
- Room code input strips unsupported characters and caps the value at six characters.
- Room page cleanup emits `room:leave` when navigating away or changing room codes.
- The server now keeps a player's room membership if another socket for the same user remains in that room after one tab leaves.
- WebRTC signaling accepts only SDP descriptions or ICE candidate payloads and keeps the 64 KB payload ceiling.

## Files changed

- `src/app/globals.css`
- `src/app/layout.jsx`
- `src/app/page.jsx`
- `src/components/Navbar.jsx`
- `src/app/login/page.jsx`
- `src/app/register/page.jsx`
- `src/app/room/[code]/page.jsx`
- `server/src/socket/index.js`

## Validation performed

- `node --check` passed for all JavaScript files under `server/src`.
- TypeScript compiler parser check passed for all files under `src` (`--allowJs --jsx preserve --noEmit --noResolve`).
- Production config fail-fast behavior was manually checked.

## Validation not performed

- `npm ci` / dependency installation could not complete because the environment could not resolve `registry.npmjs.org` (`EAI_AGAIN`).
- Therefore a full Next.js production build, browser-based responsive test, live Socket.IO test, MongoDB integration test, and deployed Vercel/Render regression test have NOT been run.

## Before deployment

1. Run `npm ci` in the project root and `npm run build`.
2. Run `npm ci` in `server/` and `npm start` with a staging MongoDB database and valid environment variables.
3. Check `/api/health` and verify `dataLayer` reports MongoDB.
4. Test two users in separate browsers: create/join room, ready, start game, select Truth/Dare, submit answer/proof, chat, leave, reconnect, and open the same account in two tabs.
5. Test voice signaling with a configured STUN/TURN service and real browser permissions.
6. Only then deploy to production.

Do not commit `.env` files or production secrets.
