/**
 * Game engine — card drawing and dealing: pool/generator draws,
 * private dealer previews, sending a random card, custom cards.
 * Split out of the original game.js monolith (2026-12-08) — the
 * game.js facade re-exports the full public API, so no consumer
 * changed. Behaviour is identical; this file only groups the code.
 */

const crypto = require("crypto");
const { db } = require("../data");
const runtime = require("./runtime");
const { filterProfanity } = require("../utils");
const { generateCard } = require("../services/generator");
const { captureCommunityCard, communityCandidates } = require("../services/communityPool");
const appSettings = require("../services/appSettings");
const {
  PROOF_TYPES, categoriesFor, resolveMedium, truthMediumViolation, fail,
  activePlayers,
} = require("./gameCore");
const { registerReportable } = require("./gameReports");
const { beginAnswering } = require("./gameFlow");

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
    const adv = appSettings.getSettings();
    const community = adv.communityPoolEnabled
      ? await communityCandidates({ kind, adult: adultMode, lang, cats })
      : [];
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
    // Admin-tunable share (advanced settings); COMMUNITY_SHARE is the
    // default the setting ships with.
    const communityShare = Number.isFinite(adv.communityPoolSharePct)
      ? adv.communityPoolSharePct / 100
      : COMMUNITY_SHARE;
    const useCommunity = commFresh.length > 0 && (fresh.length === 0 || Math.random() < communityShare);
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

module.exports = { previewRandom, sendCard, dealCustom };
