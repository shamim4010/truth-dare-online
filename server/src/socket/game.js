const crypto = require("crypto");
const { db } = require("../data");
const { newId, filterProfanity } = require("../utils");
const runtime = require("./runtime");
const { recordGameResults } = require("../services/progression");

/**
 * Server-authoritative Truth & Dare game engine.
 *
 * Flow (the user's proven design):
 *   host starts -> bottle spin (server picks the player) -> selected player
 *   chooses Truth or Dare -> the OTHER players deal either a Random card
 *   (server draws from the DB pool) or a Custom card (first submission wins)
 *   -> selected player sees a loading card meanwhile -> Truth = written
 *   answer visible to all (+5) / Dare = photo proof required (+5)
 *   -> Skip = -5 (configurable limit) -> first to winScore wins.
 *
 * Every transition is validated here on the server; clients only send
 * intents. Scores/turns are never trusted from the client.
 */

const ALL_CATEGORIES = [
  "funny", "friendship", "personal", "relationship", "romantic",
  "embarrassing", "creative", "adventure", "random",
];

const MODE_CATEGORIES = {
  classic: ALL_CATEGORIES,
  friends: ["friendship", "funny", "personal", "random"],
  party: ALL_CATEGORIES,
  funny: ["funny", "embarrassing", "random", "creative"],
  couples: ["relationship", "romantic", "personal"],
  challenge: ["adventure", "creative", "embarrassing", "random"],
  random: ALL_CATEGORIES,
  tournament: ALL_CATEGORIES,
  solo: ALL_CATEGORIES,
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
  }
  const session = await db.collections.sessions.create({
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
  room.status = "playing";
  room.game = {
    sessionId: session.id,
    phase: "spinning",
    paused: false,
    currentPlayerId: null,
    spinTargetId: null,
    chosenType: null,
    card: null,
    lastAnswer: null,
    lastProof: null,
    turnNumber: 0,
    deadline: null,
    winnerId: null,
    timerHandle: null,
    usedIds: { truth: new Set(), dare: new Set() },
    history: [],
    lastPlayerId: null,
  };
  emitRoom(io, room);
  schedule(room, () => doSpin(io, room), 500);
}

function doSpin(io, room) {
  if (!room.game || room.status !== "playing") return;
  const g = room.game;
  const players = activePlayers(room);
  if (players.length === 0) return endGame(io, room, null, "abandoned");
  const connected = players.filter((p) => p.connected);
  const pool = connected.length ? connected : players;
  let candidates = pool.filter((p) => p.userId !== g.lastPlayerId);
  if (!candidates.length) candidates = pool;
  const target = candidates[crypto.randomInt(0, candidates.length)];
  g.phase = "spinning";
  g.spinTargetId = target.userId;
  g.currentPlayerId = null;
  g.chosenType = null;
  g.card = null;
  g.deadline = null;
  emitRoom(io, room);
  io.to(room.code).emit("game:spin", { targetId: target.userId, durationMs: 3000 });
  schedule(room, () => {
    if (!room.game || room.game.phase !== "spinning") return;
    g.phase = "chooseType";
    g.currentPlayerId = target.userId;
    g.lastPlayerId = target.userId;
    g.turnNumber += 1;
    emitRoom(io, room);
  }, 3200);
}

// ---------------- turn actions ----------------

function chooseType(io, room, user, socket, type) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "chooseType") return fail(socket, "Not the time to choose.");
  if (g.currentPlayerId !== user.id) return fail(socket, "It is not your turn.");
  if (!["truth", "dare"].includes(type)) return fail(socket, "Invalid choice.");
  g.chosenType = type;
  g.phase = "dealing";
  emitRoom(io, room);
}

async function drawCard(room, kind) {
  const coll = kind === "truth" ? db.collections.truthQuestions : db.collections.dareChallenges;
  const cats = categoriesFor(room);
  let pool = await coll.find({ active: true, adult: false });
  pool = pool.filter((c) => cats.includes(c.category));
  if (room.settings.difficulty && room.settings.difficulty !== "mixed") {
    const byDiff = pool.filter((c) => c.difficulty === room.settings.difficulty);
    if (byDiff.length) pool = byDiff;
  }
  if (!pool.length) return null;
  const used = room.game.usedIds[kind];
  let fresh = pool.filter((c) => !used.has(c.id));
  if (!fresh.length) {
    used.clear();
    fresh = pool;
  }
  const card = fresh[crypto.randomInt(0, fresh.length)];
  used.add(card.id);
  const lang =
    room.settings.language === "mixed"
      ? Math.random() < 0.5 ? "en" : "bn"
      : room.settings.language;
  const text = lang === "bn" ? card.textBn || card.textEn : card.textEn;
  return { questionId: card.id, text, category: card.category, difficulty: card.difficulty };
}

async function dealRandom(io, room, user, socket) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "dealing") return fail(socket, "No card is being dealt right now.");
  if (g.currentPlayerId === user.id) return fail(socket, "You cannot deal your own card.");
  if (!room.players.has(user.id)) return fail(socket, "You are not in this room.");
  const drawn = await drawCard(room, g.chosenType);
  if (!drawn) return fail(socket, "The question pool is empty for these settings.");
  g.card = {
    type: g.chosenType, text: drawn.text, source: "random",
    dealtById: user.id, questionId: drawn.questionId,
    category: drawn.category, difficulty: drawn.difficulty,
  };
  beginAnswering(io, room);
}

function dealCustom(io, room, user, socket, text) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "dealing") return fail(socket, "No card is being dealt right now.");
  if (g.currentPlayerId === user.id) return fail(socket, "You cannot deal your own card.");
  if (!room.players.has(user.id)) return fail(socket, "You are not in this room.");
  const clean = filterProfanity(String(text || "").trim()).slice(0, 300);
  if (clean.length < 3) return fail(socket, "Card text is too short.");
  g.card = {
    type: g.chosenType, text: clean, source: "custom",
    dealtById: user.id, questionId: "", category: "custom", difficulty: "",
  };
  beginAnswering(io, room);
}

function beginAnswering(io, room) {
  const g = room.game;
  g.phase = "answering";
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
  emitRoom(io, room);
}

async function recordTurn(room, { playerId, outcome, points, answer = "", proofImage = "" }) {
  const g = room.game;
  const entry = {
    turnNumber: g.turnNumber,
    playerId,
    username: room.players.get(playerId)?.username || "",
    type: g.card ? g.card.type : g.chosenType || "",
    cardText: g.card ? g.card.text : "",
    source: g.card ? g.card.source : "",
    answer,
    hasProof: Boolean(proofImage),
    outcome,
    points,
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
      proofImage: proofImage ? "[stored-on-client-summary]" : "",
      outcome,
      points,
    });
  } catch {
    /* persistence is best-effort during play */
  }
  return entry;
}

async function completeTurn(io, room, { outcome, points, answer = "", proofImage = "" }) {
  const g = room.game;
  if (!g) return;
  clearTimeout(g.timerHandle);
  const player = room.players.get(g.currentPlayerId);
  if (player) {
    if (outcome === "completed") {
      if (g.card?.type === "truth") player.truths = (player.truths || 0) + 1;
      if (g.card?.type === "dare") player.dares = (player.dares || 0) + 1;
    }
    if (answer) g.lastAnswer = { userId: player.userId, username: player.username, text: answer };
    if (proofImage) g.lastProof = { userId: player.userId, username: player.username, image: proofImage };
  }
  await recordTurn(room, { playerId: g.currentPlayerId, outcome, points, answer, proofImage });
  if (player && points) {
    player.score = Math.max(0, (player.score || 0) + points);
  }
  emitRoom(io, room);

  if (player && (player.score || 0) >= room.settings.winScore) {
    return endGame(io, room, player.userId, "finished");
  }
  g.phase = "roundEnd";
  g.card = null;
  g.chosenType = null;
  g.currentPlayerId = null;
  g.deadline = null;
  emitRoom(io, room);
  schedule(room, () => doSpin(io, room), 3500);
}

async function submitAnswer(io, room, user, socket, text) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "answering" || !g.card) return fail(socket, "No active card.");
  if (g.currentPlayerId !== user.id) return fail(socket, "It is not your turn.");
  if (g.card.type !== "truth") return fail(socket, "This card needs a photo proof, not an answer.");
  const clean = filterProfanity(String(text || "").trim()).slice(0, 1000);
  if (clean.length < 1) return fail(socket, "Answer cannot be empty.");
  await completeTurn(io, room, { outcome: "completed", points: 5, answer: clean });
}

async function submitProof(io, room, user, socket, image) {
  const g = room.game;
  if (!g || g.paused) return;
  if (g.phase !== "answering" || !g.card) return fail(socket, "No active card.");
  if (g.currentPlayerId !== user.id) return fail(socket, "It is not your turn.");
  if (g.card.type !== "dare") return fail(socket, "This card needs a written answer, not a photo.");
  const data = String(image || "");
  if (!data.startsWith("data:image/")) return fail(socket, "Proof must be an image.");
  if (data.length > 2_200_000) return fail(socket, "Image is too large (max ~1.6 MB).");
  await completeTurn(io, room, { outcome: "completed", points: 5, proofImage: data });
}

async function skipTurn(io, room, user, socket, { forced = false } = {}) {
  const g = room.game;
  if (!g || g.paused) return;
  if (!["chooseType", "dealing", "answering"].includes(g.phase)) return;
  if (!forced && g.currentPlayerId !== user.id) return fail(socket, "It is not your turn.");
  const player = room.players.get(g.currentPlayerId);
  if (!player) return;
  if (!forced) {
    if ((player.skipsUsed || 0) >= room.settings.skipLimit) {
      return fail(socket, `Skip limit reached (${room.settings.skipLimit}).`);
    }
    player.skipsUsed = (player.skipsUsed || 0) + 1;
  }
  await completeTurn(io, room, { outcome: "skipped", points: forced ? 0 : -5 });
}

// ---------------- end / pause ----------------

async function endGame(io, room, winnerId, status = "finished") {
  const g = room.game;
  if (!g) return;
  clearTimeout(g.timerHandle);
  g.winnerId = winnerId;
  g.phase = "summary";
  room.status = "finished";
  const players = activePlayers(room);
  try {
    await db.collections.sessions.update(g.sessionId, {
      status, winnerId: winnerId || "", endedAt: Date.now(),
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
        won: p.userId === winnerId,
      });
    }
    if (status === "finished") {
      await recordGameResults(
        players.map((p) => ({
          userId: p.userId,
          score: p.score || 0,
          truths: p.truths || 0,
          dares: p.dares || 0,
          skips: p.skipsUsed || 0,
          won: p.userId === winnerId,
          playerCount: players.length,
        }))
      );
    }
  } catch {
    /* best-effort */
  }
  emitRoom(io, room);
  io.to(room.code).emit("game:ended", {
    winnerId,
    summary: players
      .map((p) => ({
        userId: p.userId, username: p.username, score: p.score || 0,
        truths: p.truths || 0, dares: p.dares || 0, skips: p.skipsUsed || 0,
      }))
      .sort((a, b) => b.score - a.score),
    history: g.history,
  });
}

function backToLobby(io, room, user, socket) {
  if (room.hostId !== user.id) return fail(socket, "Only the host can return to the lobby.");
  if (room.game) clearTimeout(room.game.timerHandle);
  room.game = null;
  room.status = "lobby";
  for (const p of room.players.values()) {
    p.score = 0; p.skipsUsed = 0; p.truths = 0; p.dares = 0;
    if (p.spectator) p.spectator = false;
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
  if (!["chooseType", "dealing", "answering"].includes(g.phase)) return;
  await skipTurn(io, room, { id: g.currentPlayerId }, { emit() {} }, { forced: true });
}

module.exports = {
  ALL_CATEGORIES, MODE_CATEGORIES, emitRoom, startGame, doSpin, chooseType,
  dealRandom, dealCustom, submitAnswer, submitProof, skipTurn, endGame,
  backToLobby, setPaused, onCurrentPlayerGone, fail,
};
