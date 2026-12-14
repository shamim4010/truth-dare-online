/**
 * Game engine — shared core: constants, answer-medium rules, room
 * helpers (emit/schedule/player sets), categories and the reviewer rule.
 * Split out of the original game.js monolith (2026-12-08) — the
 * game.js facade re-exports the full public API, so no consumer
 * changed. Behaviour is identical; this file only groups the code.
 */

const config = require("../config");
const runtime = require("./runtime");
const { saveRoomMessage } = require("./chat");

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
  runtime.touchRoom(room);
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

module.exports = {
  POINTS_ENABLED, PROOF_TYPES, PROOF_LIMITS, PROOF_MAX_ITEMS, PROOF_TOTAL_LIMIT,
  PROOF_PREFIX, ANSWER_MEDIA, resolveMedium, truthMediumViolation, cardMedium,
  feed, reviewerId, ALL_CATEGORIES, MODE_CATEGORIES, categoriesFor,
  emitRoom, schedule, activePlayers, rotationPlayers, fail, rejectIfWaiting,
};
