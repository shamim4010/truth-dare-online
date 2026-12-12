/**
 * Game engine — turn state machine: lifecycle (start/spin), turn
 * completion, answer voting, submissions and review, end/pause.
 * Split out of the original game.js monolith (2026-12-08) — the
 * game.js facade re-exports the full public API, so no consumer
 * changed. Behaviour is identical; this file only groups the code.
 */

const crypto = require("crypto");
const { db } = require("../data");
const { newId, filterProfanity } = require("../utils");
const { recordGameResults } = require("../services/progression");
const { awardForAccept, awardForSkip, computeTitles } = require("../services/scoring");
const {
  POINTS_ENABLED, PROOF_TYPES, PROOF_LIMITS, PROOF_MAX_ITEMS, PROOF_TOTAL_LIMIT,
  PROOF_PREFIX, cardMedium, feed, reviewerId, emitRoom, schedule,
  activePlayers, rotationPlayers, fail, rejectIfWaiting,
} = require("./gameCore");
const { selectDealerId } = require("./gameDealer");
const typeStreak = require("./typeStreak");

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
    typeStreak.resetStreak(p);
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
  const player = room.players.get(user.id);
  if (player && typeStreak.isBlocked(player, room.settings, type)) {
    const limit = typeStreak.limitFor(room.settings, type);
    const other = type === "truth" ? "Dare" : "Truth";
    return fail(socket, `You took ${type === "truth" ? "Truth" : "Dare"} ${limit} time${limit > 1 ? "s" : ""} in a row. This time you must take ${other}.`);
  }
  if (player) typeStreak.recordChoice(player, type);
  g.chosenType = type;
  g.phase = "dealing";
  if (g.previews) g.previews.clear();
  g.previewSeen = { truth: new Set(), dare: new Set() };
  emitRoom(io, room);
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
    // Photo proofs must be a raster image. The prefix check above maps
    // ANY data:image/* URL to "photo" — including SVG, the one image
    // format that can carry script if a proof is ever rendered outside
    // an <img> context. The real client only produces JPEG (canvas
    // pipeline) and gallery PNG/WebP/GIF, so the allowlist costs
    // nothing and closes the hole.
    if (it.mediaType === "photo" && !/^data:image\/(png|jpe?g|webp|gif)[;,]/i.test(it.data)) {
      return fail(socket, notMediaMsg(it.mediaType));
    }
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
    typeStreak.resetStreak(p);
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
  startGame, doSpin, requestSpin, chooseType, armAnswerTimer, beginAnswering,
  submitAnswer, submitProof, reviewSubmission, castVote, checkVoteComplete,
  skipTurn, endGame, endGameByHost, backToLobby, setPaused, onCurrentPlayerGone,
};
