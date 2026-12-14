/**
 * Room lifecycle: reconnect grace + presence transitions, player
 * add/remove, room close, and detaching users between rooms.
 * Split out of the original socket/index.js monolith (2026-12-08);
 * index.js remains the facade with the same exports. Behaviour is
 * identical — this file only groups the code.
 */

const config = require("../config");
const appSettings = require("../services/appSettings");
const { db } = require("../data");
const { newId, makeRateLimiter } = require("../utils");
const runtime = require("./runtime");
const game = require("./game");
const { saveRoomMessage } = require("./chat");
const {
  presenceKey, offlineTimers, hasLiveRoomSocket, cancelSeatRelease,
  cancelOfflineTransition, dropRoomPresence, clearRoomPresence,
  unbindRoomSocket,
} = require("./presence");

/**
 * RECONNECT GRACE: when a player's last room socket drops, their seat is
 * reserved for this long instead of being freed immediately. A reconnect
 * inside the window (same account/guest identity) restores them into the
 * SAME room with seat, score and state intact; only when the grace
 * expires is the seat released through the normal leave path. The env
 * override exists so tests can shorten the window; production uses 3 min.
 */
const RECONNECT_GRACE_MS = config.reconnectGraceMs;

// Admin advanced setting overrides the env default at schedule time,
// so changing it in the panel applies to the next dropped seat.
function reconnectGraceMs() {
  const mins = appSettings.getSettings().reconnectGraceMinutes;
  return Number.isFinite(mins) ? mins * 60 * 1000 : RECONNECT_GRACE_MS;
}

/**
 * ROOM PRESENCE (flapping fix): presence is tracked per (room, user) as
 * the set of LIVE socket ids currently bound to that room channel. A
 * player counts as present while the set is non-empty — an extra tab, a
 * socket re-created after a token change, or a reconnect whose new
 * socket re-attaches before the old one's disconnect is processed can
 * no longer mark them offline while another of their sockets is live in
 * the room. (The old handler decided from a one-off fetchSockets()
 * snapshot taken at disconnect time, so any rebind that landed a moment
 * later lost the race and broadcast a bogus "offline".)
 *
 * When the LAST bound socket goes away, the offline transition is
 * DEBOUNCED by a few seconds: a rebind inside the window cancels it
 * silently, so a brief network blip never broadcasts an "offline" state
 * — and never triggers the dealer handover / vote completion that ride
 * on it. Only a confirmed offline runs the transition, and the
 * 3-minute seat grace above starts from there, unchanged.
 */
const PRESENCE_DEBOUNCE_MS = config.presenceOfflineDebounceMs;

function scheduleSeatRelease(io, room, userId) {
  cancelSeatRelease(room.code, userId);
  const key = `${room.code}:${userId}`;
  const handle = setTimeout(async () => {
    seatReleaseTimers.delete(key);
    const r2 = runtime.getRoom(room.code);
    if (!r2) return;
    const p2 = r2.players.get(userId);
    if (!p2 || p2.connected) return;
    // A socket of theirs may be bound to the room without the player
    // record being marked connected (mid-handshake) — never release then.
    if (hasLiveRoomSocket(r2.code, userId)) return;
    await removePlayer(io, r2, userId);
  }, reconnectGraceMs());
  seatReleaseTimers.set(key, handle);
}

/**
 * The confirmed-offline transition: mark the player offline, broadcast
 * it, hand the dealer role over if they held it, close any ballot they
 * were blocking, and start the reconnect grace that reserves the seat.
 * Runs ONLY through the debounce below (or never, when a rebind cancels
 * it) — this is exactly what the disconnect handler used to do inline,
 * minus the race.
 */
function runOfflineTransition(io, room, userId) {
  const p = room.players.get(userId);
  if (!p || !p.connected) return;
  if (hasLiveRoomSocket(room.code, userId)) return;
  // Mark offline and reserve the seat for the reconnect grace window
  // (lobby and mid-game alike). The turn they dropped in is recorded so
  // a later re-entry can tell whether that turn is still pending on
  // them (restore) or has resolved without them (waiting until the
  // next spin). While offline, the game never deadlocks on them: the
  // answering turn timer, other dealers and the host force-skip keep
  // play moving exactly as before.
  p.connected = false;
  p.disconnectedAt = Date.now();
  // The turn this drop belongs to. During "spinning" the counter still
  // holds the PREVIOUS turn's number — it increments only when the spin
  // lands — so a drop mid-spin belongs to the turn about to start, and
  // dcTurn must name that turn or the re-entry check in
  // applyReconnectState parks the returning player (possibly the spin
  // target themselves) in WAITING for a turn that is still theirs.
  p.dcTurn = room.game
    ? room.game.turnNumber + (room.game.phase === "spinning" ? 1 : 0)
    : 0;
  game.emitRoom(io, room);
  // If they were this turn's selected dealer and no card is dealt yet,
  // hand the dealer role to the next-nearest eligible player — the
  // dealing phase has no timer of its own, so the turn would stall.
  // (Their seat itself is still reserved by the grace below.)
  void game.onDealerGone(io, room);
  // An offline voter no longer blocks an open ballot: if everyone
  // still present has voted, the vote closes with the ballots cast.
  game.checkVoteComplete(io, room);
  scheduleSeatRelease(io, room, userId);
}
function scheduleOfflineTransition(io, room, userId) {
  cancelOfflineTransition(room.code, userId);
  const key = presenceKey(room.code, userId);
  const handle = setTimeout(() => {
    offlineTimers.delete(key);
    const r2 = runtime.getRoom(room.code);
    if (r2) runOfflineTransition(io, r2, userId);
  }, PRESENCE_DEBOUNCE_MS);
  offlineTimers.set(key, handle);
}

/**
 * State fix-ups when a player re-attaches after being offline (Feature:
 * reconnect). If the turn that was pending on them when they dropped is
 * STILL live (their choice/answer, or their review as dealer), they are
 * restored normally and can act. If the game has moved past that turn,
 * they sit out the remainder of the live turn in the WAITING state and
 * are activated at the next spin — the same pattern as mid-game joins.
 */
function applyReconnectState(room, userId, wasOffline) {
  if (!wasOffline) return;
  const p = room.players.get(userId);
  if (!p) return;
  p.disconnectedAt = 0;
  if (room.status !== "playing" || !room.game) return;
  const g = room.game;
  const liveTurn = ["chooseType", "dealing", "answering", "review"].includes(g.phase);
  if (!liveTurn) return;
  // A player holding a live role in this turn — the answerer, or the
  // dealer whose deal/review is pending — is restored to that role,
  // never parked: the turn is waiting on THEM.
  if (g.currentPlayerId === userId || (g.dealerId && g.dealerId === userId)) {
    p.waiting = false;
    return;
  }
  // The turn counter has moved past the turn they dropped in: that turn
  // resolved without them (timeout / skip / force-skip), so they sit out
  // the rest of the live turn and play again from the next spin.
  if ((p.dcTurn || 0) !== g.turnNumber) p.waiting = true;
  // Same turn: whatever was pending on them (their choice or answer, or
  // their review as the dealer) is still live — restore normally.
}

// Room create/join limit: 8 per minute per user (shared limiter factory
// in utils.js — the chat limiter in chat.js uses the same one).
const roomJoinRateLimited = makeRateLimiter(8, 60_000);

function addPlayer(room, user, { spectator = false } = {}) {
  const existing = room.players.get(user.id);
  if (existing) {
    // Re-attach (reconnect): the reserved seat is theirs again, so any
    // pending grace-period release is cancelled.
    cancelSeatRelease(room.code, user.id);
    existing.connected = true;
    existing.username = user.username;
    existing.displayName = user.displayName || "";
    return existing;
  }
  const p = {
    userId: user.id,
    username: user.username,
    displayName: user.displayName || "",
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl || "",
    isHost: room.hostId === user.id,
    ready: room.hostId === user.id,
    connected: true,
    spectator,
    waiting: false,
    score: 0,
    skipsUsed: 0,
    truths: 0,
    dares: 0,
  };
  room.players.set(user.id, p);
  return p;
}

async function persistRoomRecord(room) {
  try {
    const existing = await db.collections.roomRecords.findOne({ code: room.code });
    const data = {
      name: room.name, hostId: room.hostId, isPublic: room.isPublic,
      hasPassword: Boolean(room.passwordHash), status: room.status,
      mode: room.settings.mode,
      playerCount: [...room.players.values()].filter((p) => !p.spectator).length,
      maxPlayers: room.settings.maxPlayers,
    };
    if (existing) await db.collections.roomRecords.update(existing.id, data);
    else await db.collections.roomRecords.create({ _id: newId(), code: room.code, ...data });
  } catch { /* best-effort */ }
}

/**
 * Close a room for EVERYONE (host action, or nobody left who can play).
 * Notifies every connected client with `room:closed` so they can show a
 * message and return to the dashboard, detaches their sockets, frees the
 * room name and the host's one-room slot (the room leaves the runtime map),
 * and records the room as closed.
 */
async function closeRoom(io, room, reason = "host") {
  if (room.game) clearTimeout(room.game.timerHandle);
  if (room.game && room.game.sessionId) {
    try {
      await db.collections.sessions.update(room.game.sessionId, { status: "closed", endedAt: Date.now() });
    } catch { /* best-effort */ }
  }
  io.to(room.code).emit("room:closed", { code: room.code, reason });
  try {
    const sockets = await io.in(room.code).fetchSockets();
    for (const s of sockets) {
      s.leave(room.code);
      if (s.data.roomCode === room.code) s.data.roomCode = null;
    }
  } catch { /* best-effort */ }
  try {
    await Promise.all([...room.players.keys()].map(async (userId) => {
      const member = await db.collections.roomMembers.findOne({ roomCode: room.code, userId, leftAt: 0 });
      if (member) await db.collections.roomMembers.update(member.id, { leftAt: Date.now() });
    }));
  } catch { /* best-effort */ }
  runtime.deleteRoom(room.code);
  clearRoomPresence(room.code);
  await persistRoomRecord({ ...room, status: "closed", players: new Map() }).catch(() => {});
}



async function removePlayer(io, room, userId, { explicit = false } = {}) {
  const player = room.players.get(userId);
  if (!player) return;
  cancelSeatRelease(room.code, userId);
  dropRoomPresence(room.code, userId);
  const wasCurrent = room.game && room.game.currentPlayerId === userId;
  room.players.delete(userId);
  // A departing spectator takes any pending join request with them.
  if (room.joinRequests) room.joinRequests.delete(userId);
  try {
    const member = await db.collections.roomMembers.findOne({ roomCode: room.code, userId, leftAt: 0 });
    if (member) await db.collections.roomMembers.update(member.id, { leftAt: Date.now() });
  } catch { /* best-effort */ }

  if (room.players.size === 0) {
    if (room.game) clearTimeout(room.game.timerHandle);
    runtime.deleteRoom(room.code);
    clearRoomPresence(room.code);
    await persistRoomRecord({ ...room, status: "closed", players: new Map() }).catch(() => {});
    return;
  }
  if (gameActiveCount(room) === 0) {
    // Only spectators remain — nobody can play, so the room closes for them
    // too instead of lingering as a zombie with a spectator "host".
    await closeRoom(io, room, "empty");
    return;
  }
  if (room.hostId === userId) {
    const next = [...room.players.values()].find((p) => !p.spectator) || [...room.players.values()][0];
    room.hostId = next.userId;
    next.isHost = true;
    next.ready = true;
    const msg = await saveRoomMessage(room, null, `${next.username} is now the host.`);
    io.to(room.code).emit("chat:message", msg);
  }
  if (wasCurrent && room.status === "playing") {
    await game.onCurrentPlayerGone(io, room);
  }
  // If the departed player was this turn's selected dealer (bottle-back
  // rule) and no card has been dealt yet, the dealer role passes to the
  // next-nearest eligible player so the turn never stalls.
  if (room.status === "playing") {
    await game.onDealerGone(io, room);
  }
  if (room.status === "playing" && gameActiveCount(room) < 2) {
    // Only seated players can be the last player standing — a spectator
    // (score 0) must never be sorted into the winner slot.
    const top = [...room.players.values()]
      .filter((p) => !p.spectator)
      .sort((a, b) => (b.score || 0) - (a.score || 0))[0];
    await game.endGame(io, room, top ? top.userId : null, "finished");
  }
  // A departed voter no longer blocks an open ballot either.
  if (room.status === "playing") game.checkVoteComplete(io, room);
  game.emitRoom(io, room);
  void persistRoomRecord(room);
  void explicit;
}

function gameActiveCount(room) {
  return [...room.players.values()].filter((p) => !p.spectator).length;
}

/**
 * Detach THIS socket from a different room it was previously attached
 * to (the client no longer emits room:leave on plain page unmounts, so
 * membership survives navigation; attaching the socket to a NEW room is
 * what ends the old membership). Only this socket leaves the channel —
 * if the user has no other socket in the old room, their seat there is
 * released through the normal path; other tabs keep their own seats.
 */
async function detachSocketFromPreviousRoom(io, socket, user, exceptCode) {
  const prevCode = socket.data.roomCode;
  if (!prevCode || prevCode === exceptCode) return;
  socket.leave(prevCode);
  socket.data.roomCode = null;
  unbindRoomSocket(socket, prevCode);
  const prev = runtime.getRoom(prevCode);
  if (!prev || !prev.players.has(user.id)) return;
  if (hasLiveRoomSocket(prevCode, user.id)) return;
  await removePlayer(io, prev, user.id, { explicit: true });
}

/**
 * One active room per PLAYER (not just per socket): taking a seat in a
 * room ends any PLAYER seat the same account holds in another active
 * room. detachSocketFromPreviousRoom only sees the previous room of
 * THIS socket, so a second tab / fresh socket joining elsewhere used
 * to leave the account seated in two rooms at once (both games then
 * counted them as a player). Spectator seats elsewhere are untouched —
 * watching is not playing, and the seat-granting flows run their own
 * playing-elsewhere checks for those. Runs only at the moment a seat
 * is actually granted, so a failed join (wrong password, full room)
 * never ejects anyone from the room they are in.
 */
async function detachUserFromOtherRooms(io, user, exceptCode) {
  for (const other of runtime.allRooms()) {
    if (other.code === exceptCode || !runtime.isActiveRoom(other)) continue;
    const p = other.players.get(user.id);
    if (p && !p.spectator) {
      await removePlayer(io, other, user.id, { explicit: true });
    }
  }
}

/**
 * STALE ROOM SWEEPER: seat-release timers normally empty an abandoned
 * room within the reconnect grace, but a missed disconnect (dead tab,
 * dropped socket the server never saw close) can leave players marked
 * connected in a game nobody is in. This sweep closes any room that
 * runtime.isStaleRoom flags, so Public Rooms never shows yesterday's
 * abandoned game. Runs every minute; closeRoom notifies any socket
 * still attached.
 */
async function sweepStaleRooms(io) {
  for (const room of runtime.allRooms()) {
    if (runtime.isStaleRoom(room)) {
      await closeRoom(io, room, "expired").catch(() => {});
    }
  }
}
function startStaleRoomSweeper(io) {
  const handle = setInterval(() => { void sweepStaleRooms(io); }, 60 * 1000);
  if (handle.unref) handle.unref();
  return handle;
}

module.exports = {
  sweepStaleRooms, startStaleRoomSweeper,
  RECONNECT_GRACE_MS, PRESENCE_DEBOUNCE_MS, scheduleSeatRelease,
  runOfflineTransition, scheduleOfflineTransition, applyReconnectState,
  roomJoinRateLimited, addPlayer, persistRoomRecord, closeRoom, removePlayer,
  gameActiveCount, detachSocketFromPreviousRoom, detachUserFromOtherRooms,
};
