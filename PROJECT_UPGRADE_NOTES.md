# V3 upgrade: smarter cards, richer scoring, calmer UI

## Random questions
- New `server/src/services/generator.js`: 27 bilingual card families (would-you-rather, rankings, rate-a-player, scenarios, deep questions, acting, voice styles, ads, speed lists, drawing, tongue twisters, story words, compliments, photo hunts...). Thousands of combinations; no placeholders or untranslated slots in 6,000 sampled cards.
- ~70% of random draws are generated, the rest come from the curated pool.
- Category rotation (last 3 categories avoided), difficulty ramp in "mixed" mode, and personalisation with real player names.
- Dares can carry a ⚡ Twist (worth +2).

## Points
- Base by difficulty, video-proof, twist, streak, quick-answer and comeback bonuses, capped at 14/turn. First skip is -2, later -5. Details in README "Scoring (V3)".
- Round-end "Points earned" panel with the breakdown; streak flame and animated counters on the scoreboard; end-of-game titles.

## UI
- Smoother motion (one easing curve), softer buttons, page transitions (`app/template.jsx`), paper-grain overlay, card difficulty/twist pills, animated leaderboard reordering.

## Verified here
- `node --check` on all server files; `npm run build` (13 routes; Google Fonts stubbed because the sandbox cannot reach it).
- A real 3-player game over Socket.IO against the in-memory server: spin, choose, deal random card, answer, review, scoring, skip, comeback, win and titles.

## NOT verified (needs you)
- Looking at the new UI in a browser (no visual check was run), real-device feel, the Bangla wording of generated cards by a native reader, MongoDB mode, and voice chat.

---

# V2 upgrade: design system, 3D, production polish

## Design direction
A late-night house party around one table. Palette: plum ink `#170C1F`, amber glass `#F4B53F` (bottle, primary actions), ice `#7FD0FF` (Truth), flare `#FF5535` (Dare), paper `#F4EADB` (cards).
Fonts: Bricolage Grotesque (display + UI) with Hind Siliguri for Bangla, loaded through `next/font`.

## 3D (three.js via @react-three/fiber + drei)
- `components/three/BottleStage.jsx`: room table with a glass bottle. The server still picks the target; the client animates a 3.3s decelerating spin, ticks per seat, and only highlights the chosen player after the bottle lands.
- `components/three/HeroScene.jsx`: landing hero with a draggable, throwable bottle and floating Truth/Dare cards.
- Lazy-loaded (`ssr: false`), so the 3D code is not in first-load JS.
- Automatic fallback to the original 2D bottle when WebGL is missing, the render crashes, or Settings > Visual effects is "Off" (also the default for prefers-reduced-motion).
- Quality modes: High (light transmission glass), Light, Off.

## New features
- Dealt cards are paper playing cards that flip in 3D and tilt toward the pointer.
- Synthesized sound effects (no audio files) and haptics, with Settings toggles. Sounds fire for spin ticks, landing, card deal, accept, reject, win.
- Confetti on game win.
- Settings: visual effects level, sound, vibration (persisted in localStorage).
- Offline banner, error boundary around all pages, skip-to-content link, safe-area insets.
- PWA manifest and icon (installable on phones).
- Avatars without a colour now get a stable colour from the username.

## Files added / changed
Added: `components/three/*`, `Bottle2D.jsx` (the previous bottle), `PlayingCard.jsx`, `Confetti.jsx`, `ErrorBoundary.jsx`, `ConnectionBanner.jsx`, `lib/fx.js`, `public/manifest.webmanifest`, `public/icon.svg`.
Changed: `tailwind.config.js`, `globals.css`, `layout.jsx`, `page.jsx`, `Bottle.jsx` (now a wrapper), `Avatar.jsx`, `lib/store.js`, `lib/i18n.js`, `settings/page.jsx`, `room/[code]/page.jsx`.
Dependencies added: `three`, `@react-three/fiber`, `@react-three/drei`. Run `npm install`.

## Verified here
- `npm run build` compiles and generates all 13 routes.
- Headless Chromium (software WebGL): landing hero renders on desktop and mobile widths; the table, seat avatars, bottle spin, landing on the target and card flip render with no page errors.
- The Google Fonts download could not be reached from the build sandbox, so the build was checked with the font import stubbed. It works on a connected machine / Vercel.

## NOT verified (needs you)
- A real two-browser game against the backend (spin event, choose, deal, review, win, sounds in context).
- Real GPU performance on low-end Android phones; use Settings > Visual effects > Light/Off if it is slow.
- The other pages (friends, profile, admin, tournaments, leaderboard) inherit the new colours through shared classes but were not individually reviewed.

---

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
