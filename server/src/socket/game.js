const crypto = require("crypto");
const { db } = require("../data");
const { newId, filterProfanity, ackFn } = require("../utils");
const runtime = require("./runtime");
const { recordGameResults } = require("../services/progression");
const { saveRoomMessage } = require("./chat");
const { generateCard } = require("../services/generator");
const { captureCommunityCard, communityCandidates } = require("../services/communityPool");
const { awardForAccept, awardForSkip, computeTitles } = require("../services/scoring");
const config = require("../config");

// Points master switch (config.pointsEnabled, env POINTS_ENABLED). While
// OFF: accepts award nothing, skips deduct nothing, no score ever reaches
// winScore (games never end by points and have no winner), and no XP /
// coins / win stats accrue at game end. The scoring module itself is
// untouched — flipping the env var restores V3 scoring exactly.
const POINTS_ENABLED = config.pointsEnabled;

const PROOF_TYPES = ["photo", "video", "voice"];
// Max base64 data-URL lengths per proof type (chars ≈ bytes of payload).
const PROOF_LIMITS = { photo: 2_200_000, video: 28_000_000, voice: 12_000_000 };
// Multi-item proofs: a photo proof may carry a small set of images at
// once (multi-image proof); video/voice proofs stay single-file.
const PROOF_MAX_ITEMS = { photo: 4, video: 1, voice: 1 };
// Cap on the summed data-URL length of one submission (chars), so a
// proof can never crowd out the socket buffer. This must NEVER be lower
// than what the per-type limits above allow for a single submission:
// video/voice proofs are single-file, so their total IS their per-item
// length — when this cap sat at 12M, every video over ~9 MB was rejected
// here even though the client (20 MB) and PROOF_LIMITS.video (28M) both
// allowed it, and the socket buffer (30 MB in index.js) was sized for it.
// Multi-photo sums stay far below this (4 × 2.2M ≈ 8.8M by construction).
const PROOF_TOTAL_LIMIT = 28_000_000;
const PROOF_PREFIX = { photo: "data:image/", video: "data:video/", voice: "data:audio/" };
// Answer mediums a dealer can require when sending a card. "text" is a
// written answer, photo/video/voice are media submissions, "any" lets the
// answerer pick the format themselves.
const ANSWER_MEDIA = ["text", "photo", "video", "voice", "any"];

/**
 * Resolve the answer medium for a card being sent (client value wins when
 * valid). TRUTH IS TEXT ONLY (user rule, 2026-12-06): a truth card's answer
 * medium is ALWAYS "text" — photo/video/voice formats exist for Dare only.
 */
function resolveMedium(medium, type, fallback) {
  if (type === "truth") return "text";
  if (ANSWER_MEDIA.includes(medium)) return medium;
  return fallback || "any";
}

/**
 * True when a dealer explicitly asked for a non-text format on a Truth
 * card. That is a bypass attempt (the client only offers Text for Truth),
 * so the send is rejected outright instead of silently downgraded.
 */
function truthMediumViolation(medium, type) {
  return type === "truth" && ANSWER_MEDIA.includes(medium) && medium !== "text";
}

/** The effective answer medium of a live card (legacy cards fall back by type). */
function cardMedium(card) {
  if (!card) return "text";
  if (ANSWER_MEDIA.includes(card.answerMedium)) return card.answerMedium;
  return card.type === "truth"
    ? "text"
    : (PROOF_TYPES.includes(card.proofType) ? card.proofType : "photo");
}

/** Post a system "feed" line into the room chat. Best-effort. */
async function feed(io, room, text) {
  try {
    const msg = await saveRoomMessage(room, null, text, "system");
    io.to(room.code).emit("chat:message", msg);
  } catch { /* feed is best-effort */ }
}

/**
 * Who reviews the current submission. The dealer reviews while they are
 * present AND connected; an offline dealer (seat held by the reconnect
 * grace) must not stall the dealer stage for minutes, so the host takes
 * over — the same fallback that already applied when the dealer left.
 * The answerer is NEVER their own reviewer: if the only fallback would
 * be the answerer themselves, there is no reviewer (null) and the turn
 * resolves via the host force-skip instead of a self-accept. Keep
 * runtime.js roomView's copy of this logic in sync.
 */
function reviewerId(room) {
  const g = room.game;
  if (!g || !g.card) return room.hostId;
  const answererId = g.currentPlayerId;
  const dealer = room.players.get(g.card.dealtById);
  if (dealer && dealer.connected && dealer.userId !== answererId) return dealer.userId;
  const host = room.players.get(room.hostId);
  if (host && host.userId !== answererId) return host.userId;
  if (dealer && dealer.userId !== answererId) return dealer.userId;
  return null;
}

/**
 * Server-authoritative Truth & Dare game engine.
 *
 * Flow (the user's proven design):
 *   host starts -> game waits for the host to press Spin -> bottle spin
 *   (server picks the player) -> selected player
 *   chooses Truth or Dare -> the player the bottle's BACK points at (the
 *   seat opposite the answerer, picked geometrically at spin time — see
 *   dealerSeatIndex) deals the card: either a Custom
 *   card (typed in, first submission wins) or a Random card — random cards
 *   are drawn as a PRIVATE preview that only the requesting dealer can see;
 *   they may redraw until they like one, then SEND it (first send wins and
 *   everyone else's preview expires). When sending, the dealer also picks
 *   the answer medium (text / photo / video / voice / any) the answerer
 *   must respond with -> selected player sees a loading card meanwhile ->
 *   the answerer submits in that medium -> the submission goes to a
 *   VOTE: every other seated active player votes 👍/👎 on it (see
 *   beginVote). A majority YES (or a tie) hands the final call to the
 *   dealer (host as fallback), whose Accept closes the turn and whose
 *   Reject (বাতিল) sends the same card back to be answered again; a
 *   majority NO rejects it automatically, with no dealer step.
 *   POINTS (currently OFF — see POINTS_ENABLED above): with points on,
 *   Accept scores via services/scoring.js, Skip = -2 first / -5 later
 *   (configurable limit), first to winScore wins. With points off an
 *   Accept simply closes the turn, skips cost nothing, and the game
 *   runs until the host ends it, closes the room, or returns to lobby.
 *
 * Every transition is validated here on the server; clients only send
 * intents. Scores/turns are never trusted from the client.
 */

const ALL_CATEGORIES = [
  "funny", "friendship", "personal", "relationship", "romantic",
  "embarrassing", "creative", "adventure", "random",
];

/**
 * Per-mode category profiles — the first layer of mode-aware generation.
 * The curated pool is filtered by these categories, and the generator
 * only draws families whose cats intersect them; on top of that the
 * generator applies per-mode family affinity weighting (see
 * services/generator.js), so each mode genuinely deals different cards.
 * "adult" is the 18+ mode: its categories only steer the adult generator
 * families — adult content itself is gated by the mode flag in
 * drawFromPool, never by categories alone.
 */
const MODE_CATEGORIES = {
  classic: ALL_CATEGORIES,
  friends: ["friendship", "funny", "personal", "random"],
  party: ["funny", "embarrassing", "creative", "adventure", "random"],
  funny: ["funny", "embarrassing", "random", "creative"],
  couples: ["relationship", "romantic", "personal"],
  challenge: ["adventure", "creative", "embarrassing", "random"],
  random: ALL_CATEGORIES,
  tournament: ALL_CATEGORIES,
  solo: ["personal", "creative", "funny", "random"],
  adult: ["romantic", "relationship", "personal"],
};

function categoriesFor(room) {
  if (room.settings.mode === "custom") {
    const cats = (room.settings.categories || []).filter((c) => ALL_CATEGORIES.includes(c));
    return cats.length ? cats : ALL_CATEGORIES;
  }
  return MODE_CATEGORIES[room.settings.mode] || ALL_CATEGORIES;
}

function emitRoom(io, room) {
  io.to(room.code).emit("room:update", runtime.roomView(room));
}

function schedule(room, fn, ms) {
  clearTimeout(room.game && room.game.timerHandle);
  if (!room.game) return;
  room.game.timerHandle = setTimeout(() => {
    if (!room.game) return;
    if (room.game.paused) {
      schedule(room, fn, 1000);
      return;
    }
    fn();
  }, ms);
}

function activePlayers(room) {
  return [...room.players.values()].filter((p) => !p.spectator);
}

/**
 * Players who may take part in the LIVE turn: seated players who are not
 * in the mid-game WAITING state. A player who gains a seat while a turn is
 * already running (accepted join request, or a direct mid-game join) waits
 * that turn out — they see everything a player sees, but cannot deal,
 * answer, review or be chosen as the spin target — until doSpin clears
 * the flag at the start of the next spin.
 */
function rotationPlayers(room) {
  return [...room.players.values()].filter((p) => !p.spectator && !p.waiting);
}

// ---------------- bottle geometry: who answers, who asks ----------------

/**
 * Seats sit evenly around the bottle in room order (the exact order the
 * clients render them): seat i faces direction i * (360 / n) degrees,
 * measured clockwise from the top. The bottle's MOUTH lands on the
 * answerer; its BACK (the mouth direction + 180°) selects the DEALER —
 * the one player who may deal this turn's card (user rule, 2026-12-07),
 * replacing the old "any other player may deal" behaviour.
 */
function seatAngleDeg(index, count) {
  return (index * 360) / count;
}

function angularDistanceDeg(a, b) {
  const d = Math.abs(((a - b) % 360 + 360) % 360);
  return Math.min(d, 360 - d);
}

/** Clockwise offset of angle `a` measured from angle `from` (0..360). */
function clockwiseOffsetDeg(from, a) {
  return (((a - from) % 360) + 360) % 360;
}

/**
 * The seat the bottle's BACK points at: the seat nearest the direction
 * opposite the answerer's seat. Exact ties happen for every odd seat
 * count (the back direction falls exactly halfway between two seats);
 * the tie breaks toward the direction of spin travel — seats are laid
 * out clockwise and the bottle spins clockwise, so the tied seat at the
 * larger angle (the next seat clockwise from the back direction) wins.
 * Equivalent closed form: (answererIdx + floor((n + 1) / 2)) % n.
 */
function dealerSeatIndex(seatCount, answererIdx) {
  if (seatCount < 2 || answererIdx < 0 || answererIdx >= seatCount) return -1;
  const back = (seatAngleDeg(answererIdx, seatCount) + 180) % 360;
  let best = -1;
  let bestDist = Infinity;
  let bestOffset = Infinity;
  for (let i = 0; i < seatCount; i++) {
    if (i === answererIdx) continue;
    const ang = seatAngleDeg(i, seatCount);
    const dist = angularDistanceDeg(ang, back);
    const off = clockwiseOffsetDeg(back, ang);
    if (dist < bestDist - 1e-9 || (Math.abs(dist - bestDist) <= 1e-9 && off < bestOffset)) {
      best = i;
      bestDist = dist;
      bestOffset = off;
    }
  }
  return best;
}

/**
 * The non-answerer seats ordered by how well they match the bottle's
 * back direction (nearest first, ties toward spin travel). The dealer
 * is the first CONNECTED player in this order; if nobody else is
 * connected, the geometric pick deals anyway (their reconnect restores
 * the turn, and the host force-skip remains the escape hatch — the same
 * situation as before this rule, when every other player was offline).
 */
function dealerCandidates(seats, answererId) {
  const answererIdx = seats.findIndex((p) => p.userId === answererId);
  if (answererIdx < 0 || seats.length < 2) return [];
  const n = seats.length;
  const back = (seatAngleDeg(answererIdx, n) + 180) % 360;
  return seats
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.userId !== answererId)
    .sort((a, b) => {
      const da = angularDistanceDeg(seatAngleDeg(a.i, n), back);
      const db = angularDistanceDeg(seatAngleDeg(b.i, n), back);
      if (Math.abs(da - db) > 1e-9) return da - db;
      return clockwiseOffsetDeg(back, seatAngleDeg(a.i, n)) -
        clockwiseOffsetDeg(back, seatAngleDeg(b.i, n));
    })
    .map(({ p }) => p);
}

function selectDealerId(room, seats, answererId) {
  const ordered = dealerCandidates(seats, answererId);
  const connected = ordered.find((p) => p.connected);
  if (connected) return connected.userId;
  if (ordered.length) return ordered[0].userId;
  // Degenerate: the answerer is the only seated player. The host deals
  // if they are someone else; otherwise there is no dealer this turn
  // (dealerId stays null and nobody can deal — the answerer's own skip
  // or the host force-skip still resolves the turn).
  if (room.hostId && room.hostId !== answererId && room.players.has(room.hostId)) {
    return room.hostId;
  }
  return null;
}

/** True while `userId` can still deal this turn (seated, active, online). */
function dealerStillEligible(room, userId) {
  if (!userId) return false;
  const p = room.players.get(userId);
  return Boolean(p) && !p.spectator && !p.waiting && p.connected;
}

/**
 * Re-pick the dealer when the selected one can no longer deal (left the
 * room, disconnected into the reconnect grace, or was seated out)
 * BEFORE the card is dealt. Runs only in the spinning / chooseType /
 * dealing window: once a card exists, the dealer is recorded on it and
 * the review fallback (dealer, else host) already covers their absence.
 * Never deadlocks — the replacement comes from the same bottle-back
 * ordering used at spin time, applied to the current seat layout.
 */
async function onDealerGone(io, room) {
  const g = room.game;
  if (!g || room.status !== "playing") return;
  if (!["spinning", "chooseType", "dealing"].includes(g.phase)) return;
  if (dealerStillEligible(room, g.dealerId)) return;
  const answererId = g.currentPlayerId || g.spinTargetId;
  const answerer = answererId ? room.players.get(answererId) : null;
  if (!answerer || answerer.spectator) return; // answerer gone: that path resolves the turn
  const next = selectDealerId(room, rotationPlayers(room), answererId);
  if (next === g.dealerId) return;
  g.dealerId = next;
  // A stale private preview held by the old dealer is meaningless now.
  if (g.phase === "dealing" && g.previews) g.previews.clear();
  const dealer = next ? room.players.get(next) : null;
  if (dealer && g.phase !== "spinning") {
    void feed(io, room, `❓ ${dealer.username} will deal this turn's card.`);
  }
  emitRoom(io, room);
}

/** Reject a gameplay action attempted by a waiting player. */
function rejectIfWaiting(room, user, socket) {
  const me = room.players.get(user.id);
  if (me && me.waiting) {
    fail(socket, "You're in — you'll play from the next spin.");
    return true;
  }
  return false;
}

function fail(socket, message) {
  socket.emit("error:toast", { message });
}

// ---------------- lifecycle ----------------

async function startGame(io, room, byUser, socket) {
  if (room.hostId !== byUser.id) return fail(socket, "Only the host can start the game.");
  if (room.status === "playing") return fail(socket, "Game already in progress.");
  const players = activePlayers(room);
  if (players.length < (room.settings.minPlayers || 2)) {
    return fail(socket, `Need at least ${room.settings.minPlayers || 2} players to start.`);
  }
  const notReady = players.filter((p) => p.connected && !p.ready);
  if (notReady.length) {
    return fail(socket, `Waiting for: ${notReady.map((p) => p.username).join(", ")} to be ready.`);
  }
  for (const p of players) {
    p.score = 0; p.skipsUsed = 0; p.truths = 0; p.dares = 0;
    p.streak = 0; p.bestStreak = 0; p.quickAnswers = 0;
    p.waiting = false;
  }
  // Direct player reports are limited to one per reporter→target PER
  // GAME (see reportPlayer) — a fresh game resets the pairs.
  if (room.playerReportPairs) room.playerReportPairs.clear();
  // Claim the room SYNCHRONOUSLY, before the first await: two host
  // sockets (two tabs) emitting game:start in the same tick must not
  // both pass the status guard above and create duplicate sessions /
  // overwrite each other's game state.
  room.status = "playing";
  let session;
  try {
    session = await db.collections.sessions.create({
      _id: newId(),
      roomCode: room.code,
      mode: room.settings.mode,
      playerIds: players.map((p) => p.userId),
      winnerId: "",
      winScore: room.settings.winScore,
      startedAt: Date.now(),
      endedAt: 0,
      status: "active",
    });
  } catch {
    room.status = "lobby";
    return fail(socket, "Could not start the game. Please try again.");
  }
  room.game = {
    sessionId: session.id,
    phase: "awaitingSpin",
    paused: false,
    currentPlayerId: null,
    spinTargetId: null,
    dealerId: null,
    spinId: 0,
    chosenType: null,
    card: null,
    previews: new Map(), // userId -> server-held random card preview (dealing phase only)
    cardReports: new Map(), // reportKey -> { snapshot, reporters:Set } for card reports (see reportCard)
    previewSeen: { truth: new Set(), dare: new Set() }, // pool ids previewed this dealing phase
    submission: null,
    vote: null, // answer-voting state while a submission is under review (see beginVote)
    lastAnswer: null,
    lastProof: null,
    turnNumber: 0,
    deadline: null,
    winnerId: null,
    timerHandle: null,
    usedIds: { truth: new Set(), dare: new Set() },
    history: [],
    lastPlayerId: null,
    recentCategories: [], // last few card categories, so cards rotate
    answerStartedAt: 0,
    lastAward: null,
  };
  emitRoom(io, room);
  // No automatic spin: the game waits in "awaitingSpin" until the host
  // presses the Spin button (game:spin -> requestSpin).
}

function doSpin(io, room) {
  if (!room.game || room.status !== "playing") return;
  const g = room.game;
  // A new spin ends the waiting state BEFORE the target is picked:
  // players who gained a seat mid-game sat out only the turn that was
  // already running, so this spin — the first one after their acceptance —
  // already includes them as full players (spin target and dealer alike).
  const activated = [...room.players.values()].filter((p) => p.waiting);
  for (const p of activated) p.waiting = false;
  const players = rotationPlayers(room);
  if (players.length === 0) return endGame(io, room, null, "abandoned");
  const connected = players.filter((p) => p.connected);
  const pool = connected.length ? connected : players;
  let candidates = pool.filter((p) => p.userId !== g.lastPlayerId);
  if (!candidates.length) candidates = pool;
  const target = candidates[crypto.randomInt(0, candidates.length)];
  g.phase = "spinning";
  g.spinId = (g.spinId || 0) + 1;
  g.spinTargetId = target.userId;
  // The bottle's BACK selects this turn's dealer: the eligible player
  // seated nearest the direction opposite the answerer (see
  // dealerSeatIndex / selectDealerId). `players` here is the exact seat
  // layout the clients render (rotation players, in room order), and
  // the bottle's final visual angle is driven by the answerer's seat —
  // so the front lands on the answerer and the back on/near the dealer.
  g.dealerId = selectDealerId(room, players, target.userId);
  g.currentPlayerId = null;
  g.chosenType = null;
  g.card = null;
  g.turnClosing = false; // a new turn begins — it may close again (see completeTurn)
  if (g.previews) g.previews.clear();
  g.previewSeen = { truth: new Set(), dare: new Set() };
  g.submission = null;
  g.vote = null;
  g.lastAward = null;
  g.deadline = null;
  emitRoom(io, room);
  io.to(room.code).emit("game:spin", { targetId: target.userId, dealerId: g.dealerId, durationMs: 3000, spinId: g.spinId });
  for (const p of activated) {
    void feed(io, room, `🎉 ${p.username} is now in the game!`);
  }
  schedule(room, () => {
    if (!room.game || room.game.phase !== "spinning") return;
    const stillThere = room.players.get(target.userId);
    if (!stillThere || stillThere.spectator) {
      // The spin target left during the animation: there is nobody to
      // answer this turn. Fall back to awaitingSpin so the host can
      // spin again — installing a departed player as the answerer
      // would wedge the turn (their record is gone, so not even the
      // host force-skip can close it).
      g.phase = "awaitingSpin";
      g.spinTargetId = null;
      g.dealerId = null;
      emitRoom(io, room);
      return;
    }
    g.phase = "chooseType";
    g.currentPlayerId = target.userId;
    g.lastPlayerId = target.userId;
    g.turnNumber += 1;
    emitRoom(io, room);
  }, 3200);
}

/**
 * Host-triggered spin. The game idles in the "awaitingSpin" phase (after
 * start and after every round) until the HOST presses the Spin button;
 * anyone else's request is rejected. The server still picks the target.
 */
function requestSpin(io, room, user, socket) {
  const g = room.game;
  if (!g || room.status !== "playing") return;
  if (room.hostId !== user.id) return fail(socket, "Only the host can spin the bottle.");
  if (g.paused) return;
  if (g.phase !== "awaitingSpin") {
    return fail(socket, "The bottle can only be spun at the start of a round.");
  }
  doSpin(io, room);
}

// ---------------- turn actions ----------------

function chooseType(io, room, user, socket, type) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "chooseType") return fail(socket, "Not the time to choose.");
  if (rejectIfWaiting(room, user, socket)) return;
  if (g.currentPlayerId !== user.id) return fail(socket, "It is not your turn.");
  if (!["truth", "dare"].includes(type)) return fail(socket, "Invalid choice.");
  g.chosenType = type;
  g.phase = "dealing";
  if (g.previews) g.previews.clear();
  g.previewSeen = { truth: new Set(), dare: new Set() };
  emitRoom(io, room);
}

/**
 * Draw a card from the pool WITHOUT committing it to the game's used set.
 * `extraExclude` holds pool ids to avoid on top of the used set (used for
 * private previews, so redraws differ while the pool has fresh cards).
 * The caller commits the id via usedIds when the card is actually sent.
 */
// Share of random cards that come from the procedural generator (the rest
// come from the curated pool). Generated cards are fresh and can name players.
const GENERATED_SHARE = 0.7;

// Of the pool draws, the share that serves a community-fed card (custom
// cards captured from public rooms — see services/communityPool.js) when
// a fresh one is available. Modest on purpose: the curated pool stays
// the backbone, community cards season it.
const COMMUNITY_SHARE = 0.35;

function weightedPick(weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = (crypto.randomInt(0, 1_000_000) / 1_000_000) * total;
  for (const [key, w] of entries) {
    r -= w;
    if (r <= 0) return key;
  }
  return entries[entries.length - 1][0];
}

/** Game progress 0..1 from the leader's score (drives the difficulty ramp). */
function gameProgress(room) {
  const win = room.settings.winScore || 50;
  const top = Math.max(0, ...activePlayers(room).map((p) => p.score || 0));
  return Math.min(1, top / win);
}

/**
 * Difficulty for the next card. A fixed room difficulty is honoured; in
 * "mixed" mode the game starts gentle and gets spicier as scores climb.
 */
function targetDifficulty(room) {
  const d = room.settings.difficulty;
  if (d && d !== "mixed") return d;
  const p = gameProgress(room);
  return weightedPick({ easy: 0.55 - 0.4 * p, medium: 0.35 + 0.05 * p, hard: 0.1 + 0.35 * p });
}

/** Pick a category, avoiding the last few used so cards keep rotating. */
function targetCategory(room, cats) {
  const recent = room.game.recentCategories || [];
  const fresh = cats.filter((c) => !recent.includes(c));
  const from = fresh.length ? fresh : cats;
  return from[crypto.randomInt(0, from.length)];
}

function otherPlayerName(room, excludeId) {
  const others = activePlayers(room).filter((p) => p.userId !== excludeId);
  if (!others.length) return "";
  return others[crypto.randomInt(0, others.length)].username;
}

/**
 * Draw a card WITHOUT committing it to the game's used set. Mixes the curated
 * pool with generated cards, rotates categories, ramps difficulty, and
 * personalises generated cards with the current player's name.
 * `extraExclude` holds ids to avoid on top of the used set (private previews,
 * so redraws differ). The caller commits the id via usedIds when it is sent.
 */
async function drawFromPool(room, kind, extraExclude) {
  const g = room.game;
  const cats = categoriesFor(room);
  const used = g.usedIds[kind];
  const exclude = new Set([...used, ...(extraExclude || [])]);
  const difficulty = targetDifficulty(room);
  const category = targetCategory(room, cats);
  const lang =
    room.settings.language === "mixed"
      ? (Math.random() < 0.5 ? "en" : "bn")
      : room.settings.language;
  const player = room.players.get(g.currentPlayerId);
  const playerName = player ? player.username : "";
  const otherName = otherPlayerName(room, g.currentPlayerId);

  // Adult (18+) rooms draw ONLY from the adult generator families and
  // adult-flagged pool cards; every other mode is hard-filtered to
  // non-adult content on both paths, so adult cards can never leak.
  const adultMode = room.settings.mode === "adult";
  const genOpts = {
    kind, difficulty, player: playerName, other: otherName,
    excludeIds: exclude, mode: room.settings.mode, adult: adultMode,
  };
  const fromGenerator = () => {
    // Try the rotated category first, then fall back to every allowed one.
    const generated =
      generateCard({ ...genOpts, categories: [category] }) ||
      generateCard({ ...genOpts, categories: cats });
    if (!generated) return null;
    return {
      questionId: generated.id,
      text: lang === "bn" ? generated.textBn : generated.textEn,
      category: generated.category,
      difficulty: generated.difficulty,
      proofType: generated.proofType,
      twist: generated.twist,
      twistBonus: generated.twistBonus,
      generated: true,
    };
  };

  const fromPool = async () => {
    const coll = kind === "truth" ? db.collections.truthQuestions : db.collections.dareChallenges;
    let pool = (await coll.find({ active: true, adult: adultMode })).filter((c) => cats.includes(c.category));
    // Community-fed cards (custom cards captured from public rooms) draw
    // alongside the curated pool under the same adult/language/category
    // discipline — see services/communityPool.js.
    const community = await communityCandidates({ kind, adult: adultMode, lang, cats });
    if (!pool.length && !community.length) return null;
    // Prefer the rotated category and target difficulty, relaxing if empty.
    const narrow = (list, pred) => { const x = list.filter(pred); return x.length ? x : list; };
    pool = narrow(pool, (c) => c.category === category);
    pool = narrow(pool, (c) => c.difficulty === difficulty);
    let fresh = pool.filter((c) => !exclude.has(c.id));
    if (!fresh.length) fresh = pool.filter((c) => !used.has(c.id));
    if (!fresh.length && pool.length) { used.clear(); fresh = pool; }
    let commFresh = community.filter((c) => !exclude.has(c.id));
    if (!commFresh.length) commFresh = community.filter((c) => !used.has(c.id));
    if (!fresh.length && !commFresh.length) return null;
    // Community cards take a modest share of pool draws when they have
    // fresh stock; otherwise the curated pool serves as before.
    const useCommunity = commFresh.length > 0 && (fresh.length === 0 || Math.random() < COMMUNITY_SHARE);
    const card = useCommunity
      ? commFresh[crypto.randomInt(0, commFresh.length)]
      : fresh[crypto.randomInt(0, fresh.length)];
    if (!card) return null;
    return {
      questionId: card.id,
      text: lang === "bn" ? card.textBn || card.textEn : card.textEn,
      category: card.category,
      difficulty: card.difficulty,
      // Suggestion only (the sender picks the real answer medium at send time).
      proofType: PROOF_TYPES.includes(card.proofType) ? card.proofType : "photo",
      twist: false, twistBonus: 0, generated: false,
      community: useCommunity,
    };
  };

  const useGenerator = Math.random() < GENERATED_SHARE;
  const first = useGenerator ? fromGenerator() : await fromPool();
  const drawn = first || (useGenerator ? await fromPool() : fromGenerator());
  if (!drawn) return null;
  // Remember the category so the next cards rotate away from it.
  g.recentCategories = [...(g.recentCategories || []), drawn.category].slice(-3);
  return drawn;
}

/** Discard all private previews, telling the other dealers theirs expired. */
function clearPreviews(io, room, exceptUserId = null) {
  const g = room.game;
  if (!g || !g.previews) return;
  for (const dealerId of g.previews.keys()) {
    if (dealerId === exceptUserId) continue;
    for (const sid of runtime.socketsOf(dealerId)) {
      io.to(sid).emit("game:preview-clear", {});
    }
  }
  g.previews.clear();
}

function checkDealer(room, user, socket) {
  const g = room.game;
  const me = room.players.get(user.id);
  if (!me) { fail(socket, "You are not in this room."); return false; }
  // Spectators watch only — they must never deal (their previews would also
  // leak nothing, but dealing changes the game, so it is rejected here).
  if (me.spectator) { fail(socket, "Spectators cannot deal cards."); return false; }
  // Waiting players (seated mid-game) watch this turn only — no dealing
  // until the next spin activates them. These membership checks run BEFORE
  // the phase check: a waiting player who taps Deal during chooseType /
  // answering gets the message that actually applies to them, not a
  // misleading "no card is being dealt".
  if (me.waiting) { fail(socket, "You're in — you'll play from the next spin."); return false; }
  if (g.phase !== "dealing") { fail(socket, "No card is being dealt right now."); return false; }
  if (g.currentPlayerId === user.id) { fail(socket, "You cannot deal your own card."); return false; }
  // Bottle-back rule: only the player the bottle's back selected at
  // spin time may deal this turn (random preview/send and custom deal
  // alike). dealerId is null only in the degenerate solo-seat case,
  // where the checks above already leave nobody able to deal.
  if (g.dealerId && g.dealerId !== user.id) {
    fail(socket, "Only the player chosen by the bottle can deal this turn.");
    return false;
  }
  return true;
}

/**
 * PRIVATE random preview: draw a card and send it ONLY to the requesting
 * dealer's socket. It never enters the public room state — everyone else
 * (including the answerer) keeps seeing the dealing/loading state. The
 * dealer may redraw freely; each redraw avoids cards already previewed in
 * this dealing phase while the pool has fresh ones.
 */
async function previewRandom(io, room, user, socket) {
  const g = room.game;
  if (!g || g.paused) return;
  if (!checkDealer(room, user, socket)) return;
  const kind = g.chosenType;
  const turnNo = g.turnNumber;
  const drawn = await drawFromPool(room, kind, g.previewSeen[kind]);
  if (!drawn) return fail(socket, "The question pool is empty for these settings.");
  // The draw awaited the data layer; the turn may have moved on while
  // it was in flight (the dealer dealt a Custom card, the turn was
  // skipped). Never store or emit a preview for a dealing phase that
  // no longer exists — it would surface as a stray popup mid-answer.
  if (!room.game || room.game.phase !== "dealing" || room.game.turnNumber !== turnNo || room.game.dealerId !== user.id) return;
  if (drawn.questionId) g.previewSeen[kind].add(drawn.questionId);
  const preview = { type: kind, ...drawn };
  g.previews.set(user.id, preview);
  socket.emit("game:preview", {
    card: {
      type: preview.type, text: preview.text, category: preview.category,
      difficulty: preview.difficulty, proofType: preview.proofType,
      twist: Boolean(preview.twist), twistBonus: preview.twistBonus || 0,
    },
  });
}

/**
 * Send the server-held preview as the public card. The client only chooses
 * the answer medium — the card itself always comes from the server's
 * preview state, never from the client. First send wins.
 */
function sendCard(io, room, user, socket, medium) {
  const g = room.game;
  if (!g || g.paused) return;
  if (!checkDealer(room, user, socket)) return;
  const preview = g.previews.get(user.id);
  if (!preview) return fail(socket, "Generate a random card first, then send it.");
  if (truthMediumViolation(medium, preview.type)) {
    return fail(socket, "Truth answers are text only.");
  }
  const fallback = preview.type === "dare" ? preview.proofType : "text";
  const answerMedium = resolveMedium(medium, preview.type, fallback);
  if (preview.questionId) g.usedIds[preview.type].add(preview.questionId);
  clearPreviews(io, room, user.id);
  g.card = {
    type: preview.type, text: preview.text, source: "random",
    dealtById: user.id, questionId: preview.questionId,
    category: preview.category, difficulty: preview.difficulty,
    proofType: preview.proofType,
    twist: Boolean(preview.twist), twistBonus: preview.twistBonus || 0,
    answerMedium,
  };
  registerReportable(room);
  beginAnswering(io, room);
}

function dealCustom(io, room, user, socket, text, medium) {
  const g = room.game;
  if (!g || g.paused) return;
  if (!checkDealer(room, user, socket)) return;
  const clean = filterProfanity(String(text || "").trim()).slice(0, 300);
  if (clean.length < 3) return fail(socket, "Card text is too short.");
  if (truthMediumViolation(medium, g.chosenType)) {
    return fail(socket, "Truth answers are text only.");
  }
  const answerMedium = resolveMedium(medium, g.chosenType, g.chosenType === "dare" ? "any" : "text");
  clearPreviews(io, room, user.id);
  g.card = {
    type: g.chosenType, text: clean, source: "custom",
    dealtById: user.id, questionId: "", category: "custom", difficulty: "",
    proofType: PROOF_TYPES.includes(answerMedium) ? answerMedium : "photo",
    answerMedium,
  };
  registerReportable(room);
  beginAnswering(io, room);
  // Community-fed random pool: a custom card dealt in a PUBLIC room joins
  // the random pool for future games. Fire-and-forget — capture is
  // deduped/blocklist-filtered inside the service and can never fail or
  // delay the game (see services/communityPool.js).
  void captureCommunityCard(room, g.card, text, categoriesFor(room));
}

function armAnswerTimer(io, room) {
  const g = room.game;
  g.answerStartedAt = Date.now();
  const timer = room.settings.turnTimerSec || 0;
  if (timer > 0) {
    g.deadline = Date.now() + timer * 1000;
    const turnNo = g.turnNumber;
    schedule(room, () => {
      if (!room.game || room.game.phase !== "answering" || room.game.turnNumber !== turnNo) return;
      void completeTurn(io, room, { outcome: "timeout", points: 0 });
    }, timer * 1000 + 250);
  } else {
    g.deadline = null;
  }
}

function beginAnswering(io, room) {
  const g = room.game;
  g.phase = "answering";
  g.submission = null;
  armAnswerTimer(io, room);
  emitRoom(io, room);
}

// ---------------- reports (safety): cards & players ----------------

/**
 * Preset report reasons (client sends one of these keys; no free text).
 * Behaviour-focused since reports became REPORT PLAYER (2026-12-08): the
 * in-card report and the direct player report share this one list. Older
 * records carry the retired keys ("abusive", "minor-safety", "spam") —
 * the admin panel keeps labels for those so history still renders.
 */
const REPORT_REASONS = ["bad-behaviour", "abusive-language", "chat-abuse", "cheating", "other"];

/**
 * Register the just-dealt card as reportable: a snapshot (text, type,
 * source, difficulty, twist, dealer, target — names included, so the
 * admin record stays complete even if someone leaves) under a fresh
 * reportKey that travels to clients in the room view. Only the last few
 * cards stay reportable ("current/recent card"), and each keeps its own
 * reporter set so the one-report-per-user-per-card rule survives turns.
 */
function registerReportable(room) {
  const g = room.game;
  if (!g || !g.card) return;
  if (!g.cardReports) g.cardReports = new Map();
  const key = newId();
  g.card.reportKey = key;
  const dealer = room.players.get(g.card.dealtById);
  const target = room.players.get(g.currentPlayerId);
  g.cardReports.set(key, {
    reporters: new Set(),
    snapshot: {
      text: g.card.text,
      type: g.card.type,
      source: g.card.source,
      difficulty: g.card.difficulty || "",
      category: g.card.category || "",
      twist: Boolean(g.card.twist),
      dealerId: g.card.dealtById,
      dealerName: dealer ? dealer.username : "",
      targetId: g.currentPlayerId,
      targetName: target ? target.username : "",
    },
  });
  while (g.cardReports.size > 5) {
    g.cardReports.delete(g.cardReports.keys().next().value);
  }
}

/**
 * Report the dealt card (answer stage / review board). Any room member
 * except the dealer may report; one report per user per card, enforced
 * here. The Report record carries the full context the admin panel
 * shows: the card itself, who dealt it, who had to answer it, who
 * reported it, and a snapshot of the room's configuration.
 */
async function reportCard(io, room, user, socket, payload = {}, ack) {
  const reply = ackFn(ack);
  const g = room.game;
  if (!g || !g.cardReports) {
    fail(socket, "There is no card to report.");
    return reply({ ok: false, error: "no-card" });
  }
  const entry = g.cardReports.get(String(payload.reportKey || ""));
  if (!entry) {
    fail(socket, "That card can no longer be reported.");
    return reply({ ok: false, error: "stale-card" });
  }
  const me = room.players.get(user.id);
  if (!me) {
    fail(socket, "You are not in this room.");
    return reply({ ok: false, error: "not-in-room" });
  }
  if (me.spectator) {
    fail(socket, "Spectators cannot report.");
    return reply({ ok: false, error: "spectator" });
  }
  const snap = entry.snapshot;
  if (snap.dealerId === user.id) {
    fail(socket, "You cannot report your own card.");
    return reply({ ok: false, error: "own-card" });
  }
  if (entry.reporters.has(user.id)) {
    fail(socket, "You already reported this card.");
    return reply({ ok: false, error: "duplicate" });
  }
  const reason = REPORT_REASONS.includes(payload.reason) ? payload.reason : "other";
  entry.reporters.add(user.id);
  try {
    await db.collections.reports.create({
      _id: newId(),
      kind: "card",
      reporterId: user.id,
      reporterName: me.username,
      targetUserId: snap.targetId,
      targetName: snap.targetName,
      dealerId: snap.dealerId,
      dealerName: snap.dealerName,
      roomCode: room.code,
      reason,
      status: "open",
      cardText: snap.text,
      cardType: snap.type,
      cardSource: snap.source,
      cardDifficulty: snap.difficulty,
      cardCategory: snap.category,
      cardTwist: snap.twist,
      roomMode: room.settings.mode,
      roomLanguage: room.settings.language,
      roomType: room.isPublic ? "public" : "private",
      roomWinScore: room.settings.winScore,
      roomMaxPlayers: room.settings.maxPlayers,
    });
  } catch {
    entry.reporters.delete(user.id);
    fail(socket, "Could not save the report. Please try again.");
    return reply({ ok: false, error: "save-failed" });
  }
  socket.emit("game:report-done", { reportKey: String(payload.reportKey || "") });
  return reply({ ok: true });
}

/**
 * Report a PLAYER directly (players panel, any time — not tied to a
 * card). Any SEATED player may report any other seated player in the
 * room; spectators cannot report and cannot be reported, self-reports
 * are rejected, and each reporter→target pair is limited to one report
 * per game (the pair set lives on the room and startGame clears it).
 * The Report record (kind "user") carries the reported player, the
 * reporter, the preset reason and a snapshot of the room's
 * configuration — the same fields the admin panel shows for card
 * reports, minus the card context.
 */
async function reportPlayer(io, room, user, socket, payload = {}, ack) {
  const reply = ackFn(ack);
  const me = room.players.get(user.id);
  if (!me || me.spectator) {
    fail(socket, "Only players in the room can report.");
    return reply({ ok: false, error: "not-a-player" });
  }
  const targetId = String(payload.targetId || "");
  if (targetId === user.id) {
    fail(socket, "You cannot report yourself.");
    return reply({ ok: false, error: "self-report" });
  }
  const target = room.players.get(targetId);
  if (!target || target.spectator) {
    fail(socket, "That player is not in this room.");
    return reply({ ok: false, error: "no-target" });
  }
  if (!room.playerReportPairs) room.playerReportPairs = new Set();
  const pair = `${user.id}->${targetId}`;
  if (room.playerReportPairs.has(pair)) {
    fail(socket, "You already reported this player.");
    return reply({ ok: false, error: "duplicate" });
  }
  const reason = REPORT_REASONS.includes(payload.reason) ? payload.reason : "other";
  room.playerReportPairs.add(pair);
  try {
    await db.collections.reports.create({
      _id: newId(),
      kind: "user",
      reporterId: user.id,
      reporterName: me.username,
      targetUserId: targetId,
      targetName: target.username,
      roomCode: room.code,
      reason,
      status: "open",
      roomMode: room.settings.mode,
      roomLanguage: room.settings.language,
      roomType: room.isPublic ? "public" : "private",
      roomMaxPlayers: room.settings.maxPlayers,
    });
  } catch {
    room.playerReportPairs.delete(pair);
    fail(socket, "Could not save the report. Please try again.");
    return reply({ ok: false, error: "save-failed" });
  }
  socket.emit("game:report-done", { targetId });
  return reply({ ok: true });
}

async function recordTurn(room, { playerId, outcome, points, breakdown = [], answer = "", proof = null }) {
  const g = room.game;
  const entry = {
    turnNumber: g.turnNumber,
    playerId,
    username: room.players.get(playerId)?.username || "",
    displayName: room.players.get(playerId)?.displayName || "",
    type: g.card ? g.card.type : g.chosenType || "",
    cardText: g.card ? g.card.text : "",
    source: g.card ? g.card.source : "",
    answerMedium: g.card ? cardMedium(g.card) : "",
    answer,
    hasProof: Boolean(proof),
    proofType: proof ? proof.mediaType : "",
    outcome,
    points,
    breakdown,
    twist: Boolean(g.card && g.card.twist),
    difficulty: g.card ? g.card.difficulty || "" : "",
    at: Date.now(),
  };
  g.history.push(entry);
  try {
    await db.collections.turns.create({
      _id: newId(),
      sessionId: g.sessionId,
      roomCode: room.code,
      turnNumber: g.turnNumber,
      playerId,
      type: entry.type || "truth",
      cardText: entry.cardText,
      cardSource: entry.source || "random",
      dealtById: g.card ? g.card.dealtById : "",
      answer,
      proofImage: proof ? "[stored-on-client-summary]" : "",
      outcome,
      points,
    });
  } catch {
    /* persistence is best-effort during play */
  }
  return entry;
}

async function completeTurn(io, room, { outcome, points = 0, award = null, answer = "", proof = null }) {
  const g = room.game;
  if (!g) return;
  // Re-entry guard: several paths can try to close the SAME turn in the
  // same tick — the dealer's Accept, the host force-skip, the answer
  // timer, the current-player-gone path. The flag flips SYNCHRONOUSLY,
  // before the first await (the turn-record write below), so a second
  // caller returns at once instead of interleaving a second execution:
  // duplicate history entries, duplicate turn rows and (with points on)
  // double-awarded scores. doSpin clears the flag for the next turn.
  if (g.turnClosing) return;
  g.turnClosing = true;
  clearTimeout(g.timerHandle);
  if (g.previews) g.previews.clear();
  const player = room.players.get(g.currentPlayerId);
  // Points off: every award collapses to zero with an empty breakdown —
  // the turn still closes, streaks/truths/dares bookkeeping below is
  // unchanged, but no score moves and nothing is shown as points.
  const finalPoints = POINTS_ENABLED && award ? award.points : 0;
  const breakdown = POINTS_ENABLED && award ? award.breakdown : [];
  if (player) {
    if (outcome === "completed") {
      if (g.card?.type === "truth") player.truths = (player.truths || 0) + 1;
      if (g.card?.type === "dare") player.dares = (player.dares || 0) + 1;
      player.streak = award ? award.streak : (player.streak || 0) + 1;
      player.bestStreak = Math.max(player.bestStreak || 0, player.streak);
      if (breakdown.some((b) => b.key === "quick")) player.quickAnswers = (player.quickAnswers || 0) + 1;
    } else {
      player.streak = 0; // skip / timeout breaks the streak
    }
    if (answer) g.lastAnswer = { userId: player.userId, username: player.username, displayName: player.displayName || "", text: answer };
    if (proof) {
      g.lastProof = {
        userId: player.userId, username: player.username, displayName: player.displayName || "",
        image: proof.data, mediaType: proof.mediaType || "photo",
        ...(Array.isArray(proof.items) && proof.items.length ? { items: proof.items } : {}),
      };
    }
  }
  g.submission = null;
  g.vote = null;
  await recordTurn(room, { playerId: g.currentPlayerId, outcome, points: finalPoints, breakdown, answer, proof });
  if (player && finalPoints) {
    player.score = Math.max(0, (player.score || 0) + finalPoints);
  }
  g.lastAward = player
    ? {
        userId: player.userId, username: player.username, displayName: player.displayName || "", outcome,
        points: finalPoints, breakdown, streak: player.streak || 0,
        cardType: g.card ? g.card.type : "", turnNumber: g.turnNumber,
      }
    : null;
  // No emit here: the roundEnd (or endGame) broadcast below already carries
  // the updated scores + lastAward, so a second full room:update in the same
  // tick would only make every client render twice per completed turn.

  // Win-by-points only exists while the points system is on. With it off
  // a game has no winner and never ends by score — it runs until the
  // host ends it (game:end), closes the room, or returns to the lobby.
  if (POINTS_ENABLED && player && (player.score || 0) >= room.settings.winScore) {
    return endGame(io, room, player.userId, "finished");
  }
  g.phase = "roundEnd";
  g.card = null;
  g.chosenType = null;
  g.currentPlayerId = null;
  g.deadline = null;
  emitRoom(io, room);
  // Show the round result briefly, then wait for the host to spin again.
  schedule(room, () => {
    if (!room.game || room.game.phase !== "roundEnd") return;
    room.game.phase = "awaitingSpin";
    emitRoom(io, room);
  }, 3500);
}

/** Move the active card into the REVIEW phase with a pending submission. */
function enterReview(io, room, submission) {
  const g = room.game;
  clearTimeout(g.timerHandle);
  g.deadline = null;
  g.submission = submission;
  g.phase = "review";
  beginVote(io, room);
  emitRoom(io, room);
}

// ---------------- answer voting ----------------

/**
 * ANSWER VOTING (user rule, 2026-12-07): a submission is no longer
 * reviewed by the dealer alone. Every OTHER seated active player votes
 * 👍 Accept / 👎 Reject on it — the answerer never votes on their own
 * answer, the dealer votes too, and WAITING players, spectators and
 * (at close time) offline players neither vote nor block. The state
 * lives on g.vote and travels in the room view, so room:sync shows a
 * reconnecting voter the live tally and their own cast ballot.
 *
 * Stages: "voting" (ballots open) -> "dealer" (the dealer — host as
 * fallback, the existing reviewerId pattern — makes the final call via
 * game:review). The ballot closes when every still-present eligible
 * voter has voted, or when the vote window expires with the votes
 * cast. The window reuses the room's turn timer (the same clock the
 * answering phase runs on): with a timer set, the deadline shows on
 * every client; with none, presence changes re-check completion, so an
 * absent voter can never deadlock the turn — and the host force-skip
 * remains the final escape hatch, exactly as before voting existed.
 *
 * Resolution, exactly once (resolveVote guards on the stage):
 *   YES > NO  -> dealer stage: dealer Accept closes the turn (scoring
 *                runs there iff POINTS_ENABLED), dealer Reject = redo;
 *   NO  > YES -> automatic reject: the same card is redone at once;
 *   TIE       -> dealer stage, the dealer decides directly.
 */
function beginVote(io, room) {
  const g = room.game;
  const eligible = rotationPlayers(room)
    .filter((p) => p.userId !== g.currentPlayerId)
    .map((p) => p.userId);
  g.vote = { stage: "voting", votes: {}, eligible, outcome: null };
  const timer = room.settings.turnTimerSec || 0;
  if (timer > 0) {
    g.deadline = Date.now() + timer * 1000;
    const turnNo = g.turnNumber;
    schedule(room, () => {
      if (!room.game || room.game.phase !== "review" || room.game.turnNumber !== turnNo) return;
      resolveVote(io, room);
    }, timer * 1000 + 250);
  }
  // Nobody else can vote (e.g. everyone else already left): resolve the
  // 0-0 tie straight into the dealer step instead of waiting forever.
  checkVoteComplete(io, room);
}

function voteCounts(vote) {
  let yes = 0;
  let no = 0;
  for (const v of Object.values(vote ? vote.votes : {})) {
    if (v === "yes") yes += 1;
    else if (v === "no") no += 1;
  }
  return { yes, no };
}

/**
 * Eligible voters who could still cast a ballot right now: still
 * seated, active (not spectator / waiting) and connected, and not yet
 * voted. Offline or departed voters never block the close; if they
 * return while the ballot is open they may still vote (they are in
 * `eligible`), and a ballot cast before dropping stays counted.
 */
function votePending(room) {
  const g = room.game;
  if (!g || !g.vote) return [];
  return g.vote.eligible.filter((id) => {
    const p = room.players.get(id);
    return p && !p.spectator && !p.waiting && p.connected && !(id in g.vote.votes);
  });
}

/** Close the ballot as soon as nobody present is left to vote. */
function checkVoteComplete(io, room) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "review" || !g.vote || g.vote.stage !== "voting") return;
  if (votePending(room).length === 0) resolveVote(io, room);
}

function resolveVote(io, room) {
  const g = room.game;
  if (!g || g.phase !== "review" || !g.vote || g.vote.stage !== "voting") return;
  clearTimeout(g.timerHandle);
  g.deadline = null;
  const { yes, no } = voteCounts(g.vote);
  const answerer = room.players.get(g.currentPlayerId);
  const answererName = answerer ? answerer.username : "The player";
  if (no > yes) {
    // Automatic reject: the same card goes straight back to the
    // answerer (the existing redo path — no dealer step).
    g.vote = null;
    g.submission = null;
    g.phase = "answering";
    armAnswerTimer(io, room);
    emitRoom(io, room);
    void feed(io, room, `👎 Players rejected ${answererName}'s answer (${yes} 👍 · ${no} 👎) — do it again!`);
    return;
  }
  const reviewer = room.players.get(reviewerId(room));
  const reviewerName = reviewer ? reviewer.username : "The dealer";
  g.vote.stage = "dealer";
  g.vote.outcome = yes > no ? "majority-yes" : "tie";
  emitRoom(io, room);
  if (yes > no) {
    void feed(io, room, `👍 Players accepted ${answererName}'s answer (${yes} 👍 · ${no} 👎)! ${reviewerName} makes the final call.`);
  } else {
    void feed(io, room, `⚖️ The vote on ${answererName}'s answer is tied (${yes} 👍 · ${no} 👎) — ${reviewerName} decides.`);
  }
}

/**
 * Cast (or change) a ballot on the live submission. Ballots are held
 * server-side, one per player: re-sending the SAME choice is a
 * duplicate and is rejected; sending the opposite choice changes the
 * ballot while voting is open. The answerer, spectators, waiting
 * players and anyone not on the eligible list cannot vote.
 */
function castVote(io, room, user, socket, accept) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "review" || !g.submission || !g.card || !g.vote) {
    return fail(socket, "There is no answer to vote on right now.");
  }
  if (g.vote.stage !== "voting") return fail(socket, "Voting has closed for this answer.");
  const me = room.players.get(user.id);
  if (!me) return fail(socket, "You are not in this room.");
  if (me.spectator) return fail(socket, "Spectators cannot vote.");
  if (me.waiting) return fail(socket, "You're in — you'll vote from the next spin.");
  if (user.id === g.currentPlayerId) return fail(socket, "You cannot vote on your own answer.");
  if (!g.vote.eligible.includes(user.id)) return fail(socket, "You are not a voter on this answer.");
  const choice = accept ? "yes" : "no";
  if (g.vote.votes[user.id] === choice) {
    return fail(socket, choice === "yes" ? "You already voted 👍 Accept." : "You already voted 👎 Reject.");
  }
  g.vote.votes[user.id] = choice;
  emitRoom(io, room);
  checkVoteComplete(io, room);
}

async function submitAnswer(io, room, user, socket, text) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "answering" || !g.card) return fail(socket, "No active card.");
  if (rejectIfWaiting(room, user, socket)) return;
  if (g.currentPlayerId !== user.id) return fail(socket, "It is not your turn.");
  // The dealer chose the answer medium when sending the card; a written
  // answer is only valid for "text" (or "any") cards.
  const medium = cardMedium(g.card);
  if (medium !== "text" && medium !== "any") {
    return fail(socket, `This card must be answered with a ${medium} submission, not written text.`);
  }
  const clean = filterProfanity(String(text || "").trim()).slice(0, 1000);
  if (clean.length < 1) return fail(socket, "Answer cannot be empty.");
  enterReview(io, room, { kind: "answer", text: clean, byId: user.id, at: Date.now() });
}

async function submitProof(io, room, user, socket, payload) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "answering" || !g.card) return fail(socket, "No active card.");
  if (rejectIfWaiting(room, user, socket)) return;
  if (g.currentPlayerId !== user.id) return fail(socket, "It is not your turn.");
  // Truth is text only — media proof for a truth turn is always rejected.
  if (g.card.type === "truth") {
    return fail(socket, "Truth answers are text only.");
  }
  const medium = cardMedium(g.card);
  if (medium === "text") {
    return fail(socket, "This card must be answered with written text, not a media submission.");
  }
  // Accept { items: [{ data, mediaType }, ...] } (multi-image proofs),
  // { data, mediaType } (single file), { data } / { image } or a bare
  // string (old clients — media type is then inferred from the data URL).
  const notMediaMsg = (mt) => (mt === "photo"
    ? "That file is not an image."
    : mt === "video" ? "That file is not a video." : "That file is not an audio recording.");
  const rawItems = payload && Array.isArray(payload.items) && payload.items.length
    ? payload.items
    : [{
        data: String(typeof payload === "string" ? payload : (payload && (payload.data || payload.image)) || ""),
        mediaType: payload && typeof payload === "object" ? payload.mediaType : undefined,
      }];
  const items = [];
  for (const raw of rawItems) {
    const d = String((raw && (raw.data || raw.image)) || "");
    const mt = raw && PROOF_TYPES.includes(raw.mediaType)
      ? raw.mediaType
      : PROOF_TYPES.find((pt) => d.startsWith(PROOF_PREFIX[pt])) || null;
    if (d && mt) items.push({ data: d, mediaType: mt });
  }
  if (!items.length) return fail(socket, "Submission must be a photo, video or voice recording.");
  const mediaType = items[0].mediaType;
  if (items.some((it) => it.mediaType !== mediaType)) {
    return fail(socket, "All proof files must be of the same type.");
  }
  for (const it of items) {
    if (!it.data.startsWith(PROOF_PREFIX[it.mediaType])) return fail(socket, notMediaMsg(it.mediaType));
  }
  if (items.length > (PROOF_MAX_ITEMS[mediaType] || 1)) {
    return fail(socket, mediaType === "photo"
      ? `You can send up to ${PROOF_MAX_ITEMS.photo} photos at once.`
      : "Please send one file at a time.");
  }
  // A fixed medium must match exactly; "any" accepts every media type.
  if (medium !== "any" && medium !== mediaType) {
    return fail(socket, `This card must be answered with a ${medium} submission.`);
  }
  for (const it of items) {
    if (it.data.length > PROOF_LIMITS[mediaType]) {
      return fail(socket, mediaType === "photo"
        ? "Image is too large (max ~1.6 MB)."
        : "File is too large — please send a smaller/shorter file.");
    }
  }
  if (items.reduce((sum, it) => sum + it.data.length, 0) > PROOF_TOTAL_LIMIT) {
    return fail(socket, "Those files are too large together — please send fewer or smaller files.");
  }
  // `data`/`mediaType` mirror the first item so older clients and the
  // round-end summary keep working; `items` carries the full set.
  enterReview(io, room, {
    kind: "proof", data: items[0].data, mediaType, items, byId: user.id, at: Date.now(),
  });
}

/**
 * Dealer's FINAL call on a submission (host is the fallback reviewer).
 * Since answer voting, this only unlocks once the ballot has closed
 * into the "dealer" stage (majority YES or a tie — a majority NO
 * already auto-rejected in resolveVote). Accept closes the turn
 * (scoring iff POINTS_ENABLED). Reject (বাতিল) -> the submission is
 * cleared and the SAME card goes back to the answering phase.
 */
async function reviewSubmission(io, room, user, socket, accept) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "review" || !g.submission || !g.card) {
    return fail(socket, "Nothing is waiting for review.");
  }
  if (g.vote && g.vote.stage === "voting") {
    return fail(socket, "Voting is still open — the final call comes after the vote.");
  }
  if (!room.players.has(user.id)) return fail(socket, "You are not in this room.");
  if (room.players.get(user.id).spectator) return fail(socket, "Spectators cannot review submissions.");
  if (room.players.get(user.id).waiting) return fail(socket, "You're in — you'll play from the next spin.");
  if (user.id !== reviewerId(room)) {
    return fail(socket, "Only the player who dealt this card can review it.");
  }
  const answerer = room.players.get(g.currentPlayerId);
  const answererName = answerer ? answerer.username : "The player";
  const reviewer = room.players.get(user.id);
  const reviewerName = reviewer ? reviewer.username : "The dealer";

  if (!accept) {
    g.submission = null;
    g.vote = null;
    g.phase = "answering";
    armAnswerTimer(io, room);
    emitRoom(io, room);
    void feed(io, room, `❌ ${reviewerName} rejected ${answererName}'s submission — they must submit again.`);
    return;
  }
  const sub = g.submission;
  // Points off: the dealer's Accept simply accepts — no award is computed
  // and the feed line carries no points.
  const award = POINTS_ENABLED
    ? awardForAccept({
        card: g.card,
        player: answerer || { score: 0, streak: 0 },
        players: rotationPlayers(room),
        turnTimerSec: room.settings.turnTimerSec || 0,
        answerStartedAt: g.answerStartedAt,
        submittedAt: sub.at || Date.now(),
      })
    : null;
  if (POINTS_ENABLED && award) {
    const bonusNote = award.breakdown.length > 1 ? " with bonuses" : "";
    void feed(io, room, `✅ ${reviewerName} accepted ${answererName}'s ${sub.kind === "answer" ? "answer" : "proof"} (+${award.points} points${bonusNote}).`);
  } else {
    void feed(io, room, `✅ ${reviewerName} accepted ${answererName}'s ${sub.kind === "answer" ? "answer" : "proof"}.`);
  }
  if (sub.kind === "answer") {
    await completeTurn(io, room, { outcome: "completed", award, answer: sub.text });
  } else {
    await completeTurn(io, room, {
      outcome: "completed", award,
      proof: { data: sub.data, mediaType: sub.mediaType || "photo", items: sub.items },
    });
  }
}

async function skipTurn(io, room, user, socket, { forced = false } = {}) {
  const g = room.game;
  if (!g || g.paused) return;
  if (!["chooseType", "dealing", "answering", "review"].includes(g.phase)) return;
  // Skip is only available before a submission goes to review; a forced
  // skip (host / disconnect handling) may still close a turn under review.
  if (!forced && g.phase === "review") {
    return fail(socket, "This submission is under review — skipping is no longer possible.");
  }
  if (!forced && rejectIfWaiting(room, user, socket)) return;
  if (!forced && g.currentPlayerId !== user.id) return fail(socket, "It is not your turn.");
  const player = room.players.get(g.currentPlayerId);
  // A FORCED skip must still close the turn when the answerer's record
  // is already gone: removePlayer deletes the seat BEFORE calling
  // onCurrentPlayerGone, so bailing out here wedged the game in the
  // live phase forever (the host force-skip hit the same wall, since
  // it resolves the same departed currentPlayerId). completeTurn is
  // written to tolerate a missing player record — it just skips the
  // per-player bookkeeping. A voluntary skip always has its player.
  if (!player && !forced) return;
  if (!forced) {
    if ((player.skipsUsed || 0) >= room.settings.skipLimit) {
      return fail(socket, `Skip limit reached (${room.settings.skipLimit}).`);
    }
    player.skipsUsed = (player.skipsUsed || 0) + 1;
  }
  // Points off: a skip costs nothing (the skip LIMIT still applies).
  await completeTurn(io, room, { outcome: "skipped", award: POINTS_ENABLED ? awardForSkip({ player, forced }) : null });
}

// ---------------- end / pause ----------------

async function endGame(io, room, winnerId, status = "finished") {
  const g = room.game;
  if (!g) return;
  // Re-entry guard, flipped synchronously before the first await (the
  // same pattern as startGame / completeTurn): the host's game:end and
  // a simultaneous last-player leave (removePlayer's <2 branch) could
  // both run this to completion, double-writing the per-player score
  // rows and broadcasting game:ended twice. A game ends exactly once;
  // startGame builds a fresh game object, which resets the flag.
  if (g.ending) return;
  g.ending = true;
  clearTimeout(g.timerHandle);
  // The match is over — nobody stays in the waiting state.
  for (const p of room.players.values()) p.waiting = false;
  // Points off: there is never a winner, whatever path ended the game.
  const effectiveWinnerId = POINTS_ENABLED ? winnerId : null;
  g.winnerId = effectiveWinnerId;
  g.phase = "summary";
  room.status = "finished";
  const players = activePlayers(room);
  try {
    await db.collections.sessions.update(g.sessionId, {
      status, winnerId: effectiveWinnerId || "", endedAt: Date.now(),
    });
    for (const p of players) {
      await db.collections.scores.create({
        _id: newId(),
        sessionId: g.sessionId,
        userId: p.userId,
        score: p.score || 0,
        truths: p.truths || 0,
        dares: p.dares || 0,
        skips: p.skipsUsed || 0,
        won: p.userId === effectiveWinnerId,
      });
    }
    // Progression (XP / coins / wins / achievements) only accrues while
    // the points system is on; the session + per-player rows above are
    // still written either way, so history keeps working.
    if (POINTS_ENABLED && status === "finished") {
      await recordGameResults(
        players.map((p) => ({
          userId: p.userId,
          score: p.score || 0,
          truths: p.truths || 0,
          dares: p.dares || 0,
          skips: p.skipsUsed || 0,
          won: p.userId === effectiveWinnerId,
          playerCount: players.length,
        }))
      );
    }
  } catch {
    /* best-effort */
  }
  emitRoom(io, room);
  io.to(room.code).emit("game:ended", {
    winnerId: effectiveWinnerId,
    summary: players
      .map((p) => ({
        userId: p.userId, username: p.username, displayName: p.displayName || "", score: p.score || 0,
        truths: p.truths || 0, dares: p.dares || 0, skips: p.skipsUsed || 0,
        bestStreak: p.bestStreak || 0,
      }))
      .sort((a, b) => b.score - a.score),
    titles: POINTS_ENABLED ? computeTitles(players) : [],
    history: g.history,
  });
}

/**
 * Host ends the game manually (game:end). With points ON the current top
 * scorer is crowned, exactly like a points finish; with points OFF the
 * game simply ends — no winner — and everyone lands on the friendly
 * summary screen. This is the normal way a points-off game ends, besides
 * the host closing the room or returning to the lobby.
 */
async function endGameByHost(io, room, user, socket) {
  const g = room.game;
  if (!g || room.status !== "playing") return fail(socket, "No game is running.");
  if (room.hostId !== user.id) return fail(socket, "Only the host can end the game.");
  let winnerId = null;
  if (POINTS_ENABLED) {
    const top = activePlayers(room).slice().sort((a, b) => (b.score || 0) - (a.score || 0))[0];
    winnerId = top ? top.userId : null;
  }
  void feed(io, room, "🏁 The host ended the game. Thanks for playing!");
  await endGame(io, room, winnerId, "finished");
}

function backToLobby(io, room, user, socket) {
  if (room.hostId !== user.id) return fail(socket, "Only the host can return to the lobby.");
  if (room.game) clearTimeout(room.game.timerHandle);
  room.game = null;
  room.status = "lobby";
  for (const p of room.players.values()) {
    p.score = 0; p.skipsUsed = 0; p.truths = 0; p.dares = 0;
    p.streak = 0; p.bestStreak = 0; p.quickAnswers = 0;
    if (p.spectator) p.spectator = false;
    p.waiting = false;
  }
  emitRoom(io, room);
}

function setPaused(io, room, user, socket, paused) {
  if (room.hostId !== user.id) return fail(socket, "Only the host can pause/resume.");
  if (!room.game || room.status !== "playing") return;
  room.game.paused = paused;
  emitRoom(io, room);
  io.to(room.code).emit("game:paused", { paused });
}

/** Called when the current player leaves mid-turn. */
async function onCurrentPlayerGone(io, room) {
  const g = room.game;
  if (!g || room.status !== "playing") return;
  if (!["chooseType", "dealing", "answering", "review"].includes(g.phase)) return;
  await skipTurn(io, room, { id: g.currentPlayerId }, { emit() {} }, { forced: true });
}

module.exports = {
  ALL_CATEGORIES, MODE_CATEGORIES, emitRoom, activePlayers, rotationPlayers,
  startGame, doSpin, requestSpin, chooseType,
  previewRandom, sendCard, dealCustom, submitAnswer, submitProof,
  reviewSubmission, reviewerId, castVote, checkVoteComplete, skipTurn, endGame, endGameByHost, reportCard, reportPlayer, REPORT_REASONS,
  backToLobby, setPaused, onCurrentPlayerGone, onDealerGone,
  seatAngleDeg, dealerSeatIndex, dealerCandidates, selectDealerId,
  fail,
};
