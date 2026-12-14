/**
 * In-memory authoritative runtime state.
 * Live rooms and socket presence live here (single-process). For horizontal
 * scaling, run the Socket.IO Redis adapter (see index.js) and move this
 * store behind Redis — the game engine only touches rooms through this API.
 */

const rooms = new Map(); // code -> room
const userSockets = new Map(); // userId -> Set<socketId>

function trackSocket(userId, socketId) {
  if (!userSockets.has(userId)) userSockets.set(userId, new Set());
  userSockets.get(userId).add(socketId);
}
function untrackSocket(userId, socketId) {
  const set = userSockets.get(userId);
  if (!set) return;
  set.delete(socketId);
  if (set.size === 0) userSockets.delete(userId);
}
function isOnline(userId) {
  return userSockets.has(userId) && userSockets.get(userId).size > 0;
}
function socketsOf(userId) {
  return [...(userSockets.get(userId) || [])];
}

function createRoomRecord({ code, name, host, settings, passwordHash }) {
  const room = {
    code,
    name: name || "Truth & Dare Room",
    hostId: host.id,
    passwordHash: passwordHash || "",
    isPublic: settings.isPublic !== false,
    settings,
    players: new Map(),
    joinRequests: new Map(), // userId -> { userId, username, avatarColor, avatarUrl, requestedAt }
    status: "lobby", // lobby | playing | finished
    game: null,
    createdAt: Date.now(),
    lastActivityAt: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

function getRoom(code) {
  return rooms.get(String(code || "").toUpperCase()) || null;
}
function deleteRoom(code) {
  rooms.delete(code);
}
function allRooms() {
  return [...rooms.values()];
}

/**
 * A room is "active" while it is live and its game has not ended. Rooms are
 * removed from the map when they close (last player leaves), so a finished
 * game lingering on the summary screen no longer blocks its host's next
 * room or holds its name.
 */
function isActiveRoom(room) {
  return Boolean(room) && room.status !== "finished";
}

function touchRoom(room) {
  if (room) room.lastActivityAt = Date.now();
}

/**
 * A room is stale when nobody is connected and it has been idle past
 * the reconnect grace with room to spare (10 min), or when it has had
 * no activity at all for 12 hours even if a forgotten tab still holds
 * a socket. Stale rooms are closed by the sweeper in roomLifecycle
 * and hidden from public listing immediately, so an abandoned game
 * from yesterday can never linger in Public Rooms.
 */
const STALE_EMPTY_MS = 10 * 60 * 1000;
const STALE_IDLE_MS = 12 * 60 * 60 * 1000;
function isStaleRoom(room, now = Date.now()) {
  if (!room) return true;
  const idleMs = now - (room.lastActivityAt || room.createdAt || now);
  if (idleMs > STALE_IDLE_MS) return true;
  const anyConnected = [...room.players.values()].some((pl) => pl.connected);
  return !anyConnected && idleMs > STALE_EMPTY_MS;
}

function normalizeRoomName(name) {
  return String(name || "").trim().toLowerCase();
}

/** The active room this user currently hosts, if any (one-room-per-host rule). */
function hostedActiveRoom(userId) {
  for (const room of rooms.values()) {
    if (room.hostId === userId && isActiveRoom(room)) return room;
  }
  return null;
}

/** The active room using this name (trimmed, case-insensitive), if any. */
function activeRoomWithName(name) {
  const wanted = normalizeRoomName(name);
  if (!wanted) return null;
  for (const room of rooms.values()) {
    if (isActiveRoom(room) && normalizeRoomName(room.name) === wanted) return room;
  }
  return null;
}

/**
 * Room player limits (user rule, 2026-12-07): a room seats at least 2
 * and at most 12 players. Settings are clamped to this range at create /
 * edit time; rooms created earlier with a higher max keep their stored
 * setting but can never GAIN players past the hard cap — every join /
 * seat check goes through maxPlayersOf().
 */
const MIN_PLAYERS_LIMIT = 2;
const HARD_MAX_PLAYERS = 12;

function maxPlayersOf(room) {
  const configured = parseInt(room && room.settings && room.settings.maxPlayers, 10) || HARD_MAX_PLAYERS;
  return Math.max(MIN_PLAYERS_LIMIT, Math.min(HARD_MAX_PLAYERS, configured));
}

function playerView(p) {
  return {
    userId: p.userId,
    username: p.username,
    displayName: p.displayName || "",
    avatarColor: p.avatarColor,
    avatarUrl: p.avatarUrl || "",
    isHost: p.isHost,
    ready: p.ready,
    connected: p.connected,
    spectator: Boolean(p.spectator),
    // Seated mid-game but sitting out the live turn; activates at the
    // next spin (see game.js doSpin / rotationPlayers).
    waiting: Boolean(p.waiting),
    score: p.score || 0,
    skipsUsed: p.skipsUsed || 0,
    truths: p.truths || 0,
    dares: p.dares || 0,
    streak: p.streak || 0,
    bestStreak: p.bestStreak || 0,
    typeStreakType: p.typeStreakType || null,
    typeStreakCount: p.typeStreakCount || 0,
  };
}

function roomView(room) {
  const players = [...room.players.values()].map(playerView);
  const g = room.game;
  return {
    code: room.code,
    name: room.name,
    hostId: room.hostId,
    isPublic: room.isPublic,
    hasPassword: Boolean(room.passwordHash),
    status: room.status,
    settings: {
      maxPlayers: room.settings.maxPlayers,
      minPlayers: room.settings.minPlayers,
      mode: room.settings.mode,
      language: room.settings.language,
      difficulty: room.settings.difficulty,
      categories: room.settings.categories,
      turnTimerSec: room.settings.turnTimerSec,
      skipLimit: room.settings.skipLimit,
      maxConsecutiveTruth: room.settings.maxConsecutiveTruth || 0,
      maxConsecutiveDare: room.settings.maxConsecutiveDare || 0,
      winScore: room.settings.winScore,
    },
    players,
    playerCount: players.filter((p) => !p.spectator).length,
    spectatorCount: players.filter((p) => p.spectator).length,
    // Pending join requests: spectators asking for a seat (public rooms)
    // and mid-game code/invite joiners waiting on the host. The host's
    // client renders Accept/Decline prompts from this list; the decision
    // itself travels over room:join-decision and is validated server-side.
    joinRequests: [...(room.joinRequests ? room.joinRequests.values() : [])].map((r) => ({
      userId: r.userId,
      username: r.username,
      displayName: r.displayName || "",
      avatarColor: r.avatarColor,
      avatarUrl: r.avatarUrl || "",
      requestedAt: r.requestedAt || 0,
      // "watch" = spectator already in the room; "code" = mid-game join
      // by room code/invite, not yet a member. The host prompt labels
      // them differently; the decision flow is the same event.
      source: r.source || "watch",
    })),
    game: g
      ? {
          phase: g.phase,
          paused: Boolean(g.paused),
          currentPlayerId: g.currentPlayerId,
          spinTargetId: g.spinTargetId,
          // The player the bottle's BACK selected at spin time — the
          // only player who may deal this turn (see game.js).
          dealerId: g.dealerId || null,
          spinId: g.spinId || 0,
          chosenType: g.chosenType,
          card: g.card
            ? {
                type: g.card.type,
                text: g.card.text,
                source: g.card.source,
                dealtById: g.card.dealtById,
                category: g.card.category || "",
                difficulty: g.card.difficulty || "",
                proofType: g.card.proofType || "photo",
                twist: Boolean(g.card.twist),
                twistBonus: g.card.twistBonus || 0,
                answerMedium: g.card.answerMedium || "",
                // Identifies this dealt card for the Report action
                // (game:report-card); empty for legacy cards.
                reportKey: g.card.reportKey || "",
              }
            : null,
          submission: g.submission
            ? {
                kind: g.submission.kind,
                text: g.submission.kind === "answer" ? g.submission.text : "",
                data: g.submission.kind === "proof" ? g.submission.data : "",
                items: g.submission.kind === "proof" && Array.isArray(g.submission.items)
                  ? g.submission.items
                  : [],
                mediaType: g.submission.mediaType || "",
                byId: g.submission.byId,
                at: g.submission.at || 0,
              }
            : null,
          // Mirror of game.js reviewerId() (kept in sync manually — this
          // module cannot import game.js without a cycle): the dealer
          // reviews while present AND connected, else the host, but
          // never the answerer themselves (null = no valid reviewer).
          reviewerId: g.card
            ? (() => {
                const dealer = room.players.get(g.card.dealtById);
                if (dealer && dealer.connected && dealer.userId !== g.currentPlayerId) return dealer.userId;
                const host = room.players.get(room.hostId);
                if (host && host.userId !== g.currentPlayerId) return host.userId;
                if (dealer && dealer.userId !== g.currentPlayerId) return dealer.userId;
                return null;
              })()
            : null,
          // Answer voting (see game.js beginVote): the ballot stage,
          // every cast ballot (clients render the live tally and their
          // own vote from it), who may vote, how many present voters
          // are still outstanding, and the outcome once resolved. It
          // rides the shared view, so room:sync restores the full vote
          // state for a reconnecting voter.
          vote: g.vote
            ? {
                stage: g.vote.stage,
                votes: { ...g.vote.votes },
                eligible: [...g.vote.eligible],
                yes: Object.values(g.vote.votes).filter((v) => v === "yes").length,
                no: Object.values(g.vote.votes).filter((v) => v === "no").length,
                pendingCount: g.vote.stage === "voting"
                  ? g.vote.eligible.filter((id) => {
                      const p = room.players.get(id);
                      return p && !p.spectator && !p.waiting && p.connected && !(id in g.vote.votes);
                    }).length
                  : 0,
                outcome: g.vote.outcome || null,
              }
            : null,
          lastAward: g.lastAward || null,
          lastAnswer: g.lastAnswer || null,
          lastProof: g.lastProof
            ? { ...g.lastProof, mediaType: g.lastProof.mediaType || "photo" }
            : null,
          turnNumber: g.turnNumber,
          deadline: g.deadline || null,
          winnerId: g.winnerId || null,
          history: (g.history || []).slice(-30),
        }
      : null,
  };
}

function publicRoomView(room) {
  const v = roomView(room);
  const host = room.players.get(room.hostId);
  return {
    code: v.code,
    name: v.name,
    hostId: v.hostId,
    hostName: host ? host.username : "",
    hasPassword: v.hasPassword,
    status: v.status,
    mode: v.settings.mode,
    language: v.settings.language,
    playerCount: v.playerCount,
    spectatorCount: v.spectatorCount,
    // Effective cap (hard limit applied) so discovery / quick-match
    // never treats an over-limit legacy room as having free seats.
    maxPlayers: maxPlayersOf(room),
    players: v.players.map((p) => ({
      userId: p.userId, username: p.username, avatarColor: p.avatarColor,
    })),
  };
}

module.exports = {
  rooms, userSockets, trackSocket, untrackSocket, isOnline, socketsOf,
  createRoomRecord, getRoom, deleteRoom, allRooms, roomView, publicRoomView,
  isActiveRoom, touchRoom, isStaleRoom, normalizeRoomName, hostedActiveRoom, activeRoomWithName,
  MIN_PLAYERS_LIMIT, HARD_MAX_PLAYERS, maxPlayersOf,
};
