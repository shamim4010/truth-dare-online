# TRUTH & DARE — Advanced Online Multiplayer Party Game

A production-style, real-time online multiplayer Truth & Dare platform:
Next.js frontend, Express + Socket.IO game server, MongoDB (with an
in-memory development fallback), JWT auth, server-authoritative game
engine, live chat, friends, leaderboards, achievements and an admin
dashboard.

> **Plain JavaScript throughout** (no TypeScript), by design.

> **Current state:** the points / leaderboard system described below is
> implemented but **temporarily OFF** (since 2026-12-07) — no points are
> awarded, no game ends by score, and the host ends the game with
> End Game. It is switched by `POINTS_ENABLED` on the server plus
> `POINTS_ENABLED` in the client's `src/lib/features.js`; all stored
> scores/XP/coins are untouched while it is off.

---

## 1. Gameplay (server-authoritative)

1. The host creates a room (public/private, optional password, 2–12 players)
   and shares the 6-letter code or invite link.
2. Players join, tap **Ready**, and the host starts the game.
3. A **bottle spin** picks a player — the *server* picks; clients animate.
4. The selected player chooses **Truth** or **Dare**.
5. The **other players** deal the card (custom form on top, random at the
   bottom of the deal panel). A **Random** card is first drawn as a
   **private preview** that only the requesting dealer can see (drawn by the
   server from the database pool — category/difficulty/language filtered, no
   repeats until the pool cycles). The dealer can **Generate again** as many
   times as they like, then **Send** the previewed card; the first send wins
   and everyone else's preview expires. A **Custom** card is typed into the
   form instead (send button reads **Send Question** / **Send Task**). When
   sending either kind, the dealer picks the **answer medium** the answerer
   must respond with: ✍️ text, 📷 photo, 🎥 video, 🎤 voice — or **any**
   (the answerer picks). The pool's proof type survives only as the
   preselected suggestion for random dares. The selected player sees an
   animated **loading card** meanwhile.
6. The answerer submits **in the card's answer medium** (the server rejects
   any other kind): a **written answer** for text, or a **media proof** —
   📷 photo (compressed in the browser), 🎥 video upload, or 🎤 voice
   (in-browser recording or audio upload). Payloads are size-validated on
   the server.
7. **Review board:** the submission is shown LARGE to everyone on the
   **Answer Board**. The dealer (host as fallback) taps **Accept** → the
   answerer gets **+5 points** and the turn closes — or **Reject (বাতিল)** →
   the submission is cleared and the answerer must submit again for the
   same card. No points move before an accept.
8. **Skip:** first skip −2, later skips −5 (streak resets), with a configurable
   per-player limit (not available once a submission is under review).
9. **First to the win score (default 50) wins.** The server validates every
   action, score and turn — clients only send intents.
10. Game-end summary, full turn history, XP/levels/coins and achievements
    are recorded to the database.

Extras: emoji reactions that float across everyone's screen, pause/resume
(host), turn timer (optional), spectators for mid-game joins, reconnect
handling, room chat with slash commands, direct messages, friends,
notifications, reports/blocks, and an admin dashboard.

**Bilingual UI:** the whole interface ships in **English and বাংলা** — use
the **EN | বাং** toggle in the navbar (persisted per browser, Bangla by
default). Server feed messages stay as authored.

### Scoring (V3)

An accepted card is worth a base amount plus bonuses, capped at 14 per turn.
The server computes it; clients only display the breakdown.

| Part | Points |
| --- | --- |
| Base: easy / medium / hard / custom card | 4 / 5 / 7 / 5 |
| Video-proof dare | +1 |
| Dare with a ⚡ Twist | +2 |
| Streak (2nd / 3rd / 4th+ completed turn in a row) | +1 / +2 / +3 |
| Quick answer (first 35% of the timer, or within 25 s without a timer) | +2 (+1 without a timer) |
| Comeback (last place, 3+ players, 10+ behind the leader) | +2 |
| Skip: first / later | −2 / −5, streak resets |
| Timeout | 0, streak resets |

Game-end awards (Truth King, Daredevil, Streak Master, Quickest Draw) are shown
on the results screen. Tuning lives in `server/src/services/scoring.js`.

### Random cards (V3)

Random cards come from two sources: the curated pool (`seedData.js`) and a
procedural bilingual generator (`server/src/services/generator.js`, ~27 card
families, thousands of distinct combinations). About 70% of draws are generated.
Draws rotate categories (no category three times in a row), ramp difficulty
with score in "mixed" mode (gentle early, harder late), and generated cards
can name players in the room. Dares occasionally carry a ⚡ Twist worth bonus
points. Add new families or word banks in `generator.js`; each slot item is an
`[English, Bangla]` pair.

---

## 2. Architecture

```
truth-dare-online/
├── src/                        # Next.js (App Router) frontend — JavaScript
│   ├── app/
│   │   ├── page.jsx            # Dashboard (landing / rooms / quick match)
│   │   ├── login/ register/    # Auth pages (email+password, guest, Google)
│   │   ├── room/[code]/        # Game room: lobby, bottle, cards, chat
│   │   ├── leaderboard/ history/ profile/ settings/
│   │   ├── friends/ messages/[userId]/   # Social + DMs
│   │   ├── tournaments/        # Phase 2 module (basics live)
│   │   └── admin/              # Admin dashboard
│   ├── components/             # Navbar, Toasts, Avatar, Bottle, ChatPanel,
│   │                           # VoicePanel (Phase 2 WebRTC), AuthGuard
│   └── lib/                    # api.js (REST client), socket.js, store.js (Zustand)
├── server/                     # Express + Socket.IO + Mongoose — JavaScript
│   └── src/
│       ├── index.js            # HTTP API + Socket.IO bootstrap
│       ├── config.js           # Environment configuration
│       ├── models.js           # All Mongoose models (see §5)
│       ├── data/index.js       # Data layer: Mongo impl OR in-memory fallback
│       ├── middleware/auth.js  # JWT (REST + Socket), admin guard
│       ├── routes/             # auth, users, rooms, admin, tournaments
│       ├── socket/
│       │   ├── runtime.js      # Live rooms + presence (authoritative state)
│       │   ├── game.js         # Server-validated game engine
│       │   ├── chat.js         # Room chat, commands, DMs, reactions
│       │   └── index.js        # Room management, invites, /rtc signaling
│       ├── services/progression.js  # XP, levels, achievements, notifications
│       ├── seedData.js         # Card bank (EN + BN, 9 categories, 3 difficulties)
│       ├── seedPools.js        # Idempotent pool seeder (also auto-runs on boot)
│       └── seed.js             # `npm run seed`
├── .env.example                # Frontend env
├── server/.env.example         # Backend env
└── README.md
```

**Data layer:** every repository call goes through one async interface
(`create/get/find/findOne/update/remove/count` with equality/operator
filters). If `MONGODB_URI` is set, Mongoose backs it; otherwise an
in-memory implementation is used so the whole platform runs locally with
zero accounts. **The in-memory mode loses data on restart — production
must use MongoDB Atlas.**

**Real-time:** one Socket.IO server. Namespaces: `/` (rooms, game, chat)
and `/rtc` (WebRTC signaling, Phase 2). If `USE_REDIS_ADAPTER=true` and
`REDIS_URL` are set, plug in `@socket.io/redis-adapter` for horizontal
scaling (single-process by default).

---

## 3. Quick start (local, no accounts needed)

```bash
# 1) Backend
cd server
cp .env.example .env          # defaults work as-is for local dev
npm install
npm run seed                  # optional — server also auto-seeds on boot
npm run dev                   # http://localhost:4000

# 2) Frontend (new terminal)
cd ..
cp .env.example .env.local
npm install
npm run dev                   # http://localhost:3000
```

Open http://localhost:3000, create an account (or use **Guest**), create a
room, and open the invite link in a second browser/profile to play.

Admin access: set `ADMIN_EMAILS=you@example.com` in `server/.env`
*before registering* that account (or set `isAdmin` in the DB).

---

## 4. Environment variables

### Frontend (`.env.local`)
| Variable | Description |
|---|---|
| `NEXT_PUBLIC_API_URL` | Backend REST base URL |
| `NEXT_PUBLIC_SOCKET_URL` | Backend Socket.IO URL |

### Backend (`server/.env`)
| Variable | Description |
|---|---|
| `PORT` | Server port (default 4000) |
| `MONGODB_URI` | MongoDB connection string. **Unset = in-memory dev fallback.** |
| `JWT_SECRET` | JWT signing secret (use a long random string in production) |
| `JWT_EXPIRES_IN` | Token lifetime (default `7d`) |
| `ADMIN_EMAILS` | Comma-separated admin emails |
| `CLIENT_URL` | Frontend origin(s) for CORS, comma-separated |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth keys. Empty = Google login disabled gracefully (button hidden, routes return 501) |
| `GOOGLE_CALLBACK_URL` | OAuth callback, e.g. `https://api.example.com/api/auth/google/callback` |
| `REDIS_URL` / `USE_REDIS_ADAPTER` | Optional Socket.IO Redis adapter for scaling |
| `WIN_SCORE` / `DEFAULT_SKIP_LIMIT` | Game defaults (50 / 3) |
| `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` / `GMAIL_REFRESH_TOKEN` / `GMAIL_SENDER` | **Chosen mail transport for password-reset emails** — the Gmail API over HTTPS (works on Render, whose outbound SMTP ports are blocked). All three credential vars must be set to enable it. `GMAIL_SENDER` is the authorised Gmail account mail is sent from (defaults to `MAIL_FROM` \|\| `SMTP_USER`) |
| `BREVO_API_KEY` | Alternative mail transport — Brevo HTTPS API, used when the Gmail API vars are not all set. The sender (`MAIL_FROM`) must be a Brevo-verified sender address |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | Last-fallback SMTP mail (only used when neither the Gmail API nor Brevo is configured), for hosts that allow outbound SMTP. Unset in development (with no transport configured) = the reset link is logged to the server console; **production needs one of the transports set** or reset emails cannot be delivered |

### Password reset (email flow)

Registered accounts can reset a forgotten password from the login page
("Forgot password?"): `POST /api/auth/forgot-password` emails a
single-use link (30-minute expiry; only the token's SHA-256 hash is
stored, and requesting a new link invalidates the old one) to the
frontend `/reset-password` page, which posts the token + new password
to `POST /api/auth/reset-password`. The request endpoint always returns
the same generic success (no account enumeration) and both endpoints
are rate-limited. A completed reset signs out all existing sessions.
Guest accounts have no email/password and cannot use this flow. The
same `/reset-password` endpoint also serves the authenticated
change-password form in Settings (current-password proof required).
**Production step (owner's chosen path — Gmail API):** in the Render
dashboard set `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`,
`GMAIL_REFRESH_TOKEN` and `GMAIL_SENDER`. To obtain them: create a
Google Cloud project → enable the **Gmail API** → create an OAuth
client (APIs & Services → Credentials) → run an authorised flow with
the `https://www.googleapis.com/auth/gmail.send` scope (e.g. the OAuth
2.0 Playground with your own client credentials) to get a refresh
token for the Gmail account that will send the mail. **Warning:**
while the OAuth consent screen is in "Testing" publishing status,
Google expires refresh tokens after 7 days — publish the consent
screen to "In Production" so the token keeps working (Google may
request verification for sensitive scopes such as `gmail.send`; for a
personal-use app treat that as a caveat, not a blocker). Mail goes
over HTTPS APIs because **Render blocks outbound SMTP ports
(25/465/587)** — the older Gmail App Password SMTP setup
(`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, …) can never connect
from Render and every send times out. If the Gmail vars are not all
set, the Brevo HTTPS API (`BREVO_API_KEY`, with `MAIL_FROM` as a
Brevo-verified sender) is used instead; the SMTP variables remain as
a last fallback for hosts that do allow outbound SMTP.

### Accounts the owner must create for production
1. **MongoDB Atlas** (free M0 cluster) → `MONGODB_URI`.
2. **Render or Railway** account → deploy `server/` (build: `npm install`,
   start: `npm start`), set the backend env vars above.
3. **Vercel** → import this repo (root = frontend), set the two
   `NEXT_PUBLIC_*` variables to the backend URL.
4. **Google Cloud Console** (optional) → OAuth client ID/secret for
   Google login; authorized redirect URI = `GOOGLE_CALLBACK_URL`.
5. **Google Cloud** (Gmail API) → `GMAIL_CLIENT_ID` /
   `GMAIL_CLIENT_SECRET` / `GMAIL_REFRESH_TOKEN` for password-reset
   email delivery from the owner's own Gmail account (see the
   production step above). **Brevo** (free account) is the alternative
   transport → `BREVO_API_KEY`; verify the `MAIL_FROM` sender address
   in the Brevo account.
6. **Redis Cloud** (optional) → `REDIS_URL` for multi-instance scaling.
7. **TURN server** (optional, Phase 2 voice/video) → coturn or a hosted
   TURN service; STUN alone is preconfigured in the client.

---

## 5. Database models (Mongoose, `server/src/models.js`)

Users, Profiles, Friendships, Blocks, RoomRecords, RoomMembers, Messages,
Conversations, GameSessions, GameTurns, TruthQuestions, DareChallenges,
PlayerScores, AchievementDefs, UserAchievements, Notifications, Reports,
Tournaments, TournamentParticipants — all with string UUID `_id`s,
timestamps, validation and indexes. Live room/game state is held in the
server runtime (authoritative) and persisted to sessions/turns/scores.

## 6. Socket.IO events (main namespace)

Client → Server: `room:create`, `room:join`, `room:leave`, `room:ready`,
`room:kick`, `room:transfer-host`, `room:update-settings`, `game:start`,
`game:choose-type`, `game:preview-random`, `game:send-card`, `game:deal-custom`,
`game:answer`, `game:proof`, `game:review`, `game:skip`, `game:force-skip`, `game:pause`, `game:resume`,
`game:back-to-lobby`, `game:react`, `chat:message`, `chat:typing`,
`chat:react`, `chat:delete`, `chat:dm`, `friend:invite`.

Server → Client: `room:update` (full authoritative state), `game:spin`,
`game:preview` (private random card, dealer only), `game:preview-clear`,
`game:paused`, `game:reaction`, `game:ended`, `room:kicked`,
`chat:message`, `chat:history`, `chat:typing`, `chat:reaction-update`,
`chat:message-deleted`, `chat:dm`, `notification:new`, `error:toast`,
`presence:online`.

Chat commands: `/help`, `/players`, `/rules`, `/score`.

## 7. REST API (summary)

- `POST /api/auth/register|login|guest|forgot-password|reset-password`,
  `GET /api/auth/me|check-username|google|google/callback|google/status`
- `GET/PATCH /api/users/me/profile`, `GET /api/users/profile/:username`,
  `GET /api/users/me/history|notifications|recent-players|blocks|conversations`,
  `POST /api/users/me/notifications/read`
- Friends: `GET /api/users/friends`, `POST /api/users/friends/request|respond|remove`
- Safety: `POST /api/users/report|block|unblock`
- `GET /api/users/leaderboard`
- Rooms: `GET /api/rooms/public`, `GET /api/rooms/:code`, `GET /api/rooms/meta/stats`
- Tournaments: `GET/POST /api/tournaments`, `GET /api/tournaments/:id`,
  `POST /api/tournaments/:id/join|leave|start`
- Admin (ADMIN_EMAILS): `GET /api/admin/stats|users|reports`,
  `POST /api/admin/users/:id/ban|unban`, `POST /api/admin/reports/:id/resolve`,
  CRUD `/api/admin/questions` and `/api/admin/challenges`
- `GET /api/health`

## 8. Content & safety

- Seed bank: 72 cards (36 Truth + 36 Dare) in **English + Bangla**, across
  Funny, Friendship, Personal, Relationship, Romantic, Embarrassing,
  Creative, Adventure and Random, in Easy/Medium/Hard.
- **Safe content only.** No adult/dangerous/illegal/humiliating cards are
  seeded; the `adult` flag exists in the schema and is **always excluded**
  by the engine. Custom cards and chat pass a profanity filter; chat is
  rate-limited; players can report/block; hosts can kick; admins can ban.
- Skipping is always allowed (within the room's configured limit) — nobody
  is forced to complete a challenge.

## 9. Phase 2 modules (scaffolded, wired into navigation)

- **Voice & Video (WebRTC):** `/rtc` signaling namespace on the server +
  permission-gated `VoicePanel` in every room (join/leave, mute, camera,
  peer mesh for audio). Needs TURN infrastructure for production NATs.
- **Tournaments:** models + create/register/start + lobby UI are live;
  automated bracket progression is the next step.
- **Rewards:** XP, levels, coins, win streaks and 7 achievements are fully
  implemented and awarded by the engine at game end; daily missions/rewards
  and unlockable avatar items are schema-ready extensions.

## 10. Deployment guide

**Backend (Render):** New Web Service from this repo, root directory
`server`, build `npm install`, start `npm start`, add env vars
(`MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL=<vercel-url>`, `ADMIN_EMAILS`,
optional Google/Redis). Health check: `/api/health`.

**Backend (Railway):** deploy the `server` directory as a service with the
same env vars; Railway sets `PORT` automatically.

**Frontend (Vercel):** import the repo (root directory = repo root),
framework Next.js, env: `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SOCKET_URL`
= the backend's public URL. Redeploy after changing them.

**Database (MongoDB Atlas):** create a free cluster, add a database user,
allow network access (0.0.0.0/0 for hosted backends), copy the connection
string into `MONGODB_URI`. Run `npm run seed` once against production
(or let the server's first-boot auto-seed do it).

## 11. Scripts

| Where | Command | Purpose |
|---|---|---|
| root | `npm run dev` / `npm run build` / `npm start` | Frontend |
| server | `npm run dev` (watch) / `npm start` | Backend |
| server | `npm run seed` | Fill card pools + achievement defs |

## Live deployment (2026-12-02)

| Part | URL |
|---|---|
| Frontend (Vercel) | https://truth-dare-online-shamim4010s-projects.vercel.app |
| Backend (Render, free) | https://truth-dare-server-6dsb.onrender.com |
| Database | MongoDB Atlas, project `truth-dare-online`, cluster `truthdare` (M0 free, Singapore) |

Frontend env: `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SOCKET_URL` both point to the
backend URL. Backend env is configured in the Render dashboard (MONGODB_URI,
JWT_SECRET, ADMIN_EMAILS, CLIENT_URL = the frontend URL above). Note: the Render
free instance spins down when idle, so the first request after a quiet period can
take ~50 seconds to wake.
