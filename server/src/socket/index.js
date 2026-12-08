const bcrypt = require("bcryptjs");
const config = require("../config");
const { db } = require("../data");
const { newId, roomCode, filterProfanity } = require("../utils");
const runtime = require("./runtime");
const game = require("./game");
const { registerChat, roomHistory, saveRoomMessage } = require("./chat");
const { notify } = require("../services/progression");

/**
 * RECONNECT GRACE: when a player's last room socket drops, their seat is
 * reserved for this long instead of being freed immediately. A reconnect
 * inside the window (same account/guest identity) restores them into the
 * SAME room with seat, score and state intact; only when the grace
 * expires is the seat released through the normal leave path. The env
 * override exists so tests can shorten the window; production uses 3 min.
 */
const RECONNECT_GRACE_MS =
  parseInt(process.env.RECONNECT_GRACE_MS || "", 10) || 3 * 60 * 1000;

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
const PRESENCE_DEBOUNCE_MS =
  parseInt(process.env.PRESENCE_OFFLINE_DEBOUNCE_MS || "", 10) || 3000;

const roomSockets = new Map(); // `${code}:${userId}` -> Set<socketId>
const offlineTimers = new Map(); // `${code}:${userId}` -> timeout handle

function presenceKey(code, userId) {
  return `${code}:${userId}`;
}
function bindRoomSocket(socket, code) {
  if (!socket || !code || !socket.user) return;
  cancelOfflineTransition(code, socket.user.id);
  const key = presenceKey(code, socket.user.id);
  if (!roomSockets.has(key)) roomSockets.set(key, new Set());
  roomSockets.get(key).add(socket.id);
}
function unbindRoomSocket(socket, code) {
  if (!socket || !code || !socket.user) return 0;
  const key = presenceKey(code, socket.user.id);
  const set = roomSockets.get(key);
  if (!set) return 0;
  set.delete(socket.id);
  if (set.size === 0) roomSockets.delete(key);
  return set.size;
}
function hasLiveRoomSocket(code, userId) {
  const set = roomSockets.get(presenceKey(code, userId));
  return Boolean(set && set.size > 0);
}
function cancelOfflineTransition(code, userId) {
  const key = presenceKey(code, userId);
  const handle = offlineTimers.get(key);
  if (handle) {
    clearTimeout(handle);
    offlineTimers.delete(key);
  }
}
function dropRoomPresence(code, userId) {
  cancelOfflineTransition(code, userId);
  roomSockets.delete(presenceKey(code, userId));
}
function clearRoomPresence(code) {
  for (const key of [...roomSockets.keys()]) {
    if (key.startsWith(`${code}:`)) roomSockets.delete(key);
  }
  for (const key of [...offlineTimers.keys()]) {
    if (key.startsWith(`${code}:`)) {
      clearTimeout(offlineTimers.get(key));
      offlineTimers.delete(key);
    }
  }
}

const seatReleaseTimers = new Map(); // `${code}:${userId}` -> timeout handle
function cancelSeatRelease(code, userId) {
  const key = `${code}:${userId}`;
  const handle = seatReleaseTimers.get(key);
  if (handle) {
    clearTimeout(handle);
    seatReleaseTimers.delete(key);
  }
}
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
  }, RECONNECT_GRACE_MS);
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

const joinRateBuckets = new Map();
function roomJoinRateLimited(userId, limit = 8, windowMs = 60_000) {
  const now = Date.now();
  const recent = (joinRateBuckets.get(userId) || []).filter((time) => now - time < windowMs);
  recent.push(now);
  joinRateBuckets.set(userId, recent);
  return recent.length > limit;
}

const DEFAULT_SETTINGS = {
  maxPlayers: 8,
  minPlayers: 2,
  mode: "classic",
  language: "mixed",
  difficulty: "mixed",
  categories: [],
  turnTimerSec: 0,
  skipLimit: config.defaultSkipLimit,
  winScore: config.winScore,
  isPublic: true,
};

function sanitizeSettings(input = {}) {
  const s = { ...DEFAULT_SETTINGS, ...input };
  // Room size limits (user rule, 2026-12-07): minimum 2, maximum 12
  // players. Out-of-range values are clamped, matching the existing
  // sanitize-everything style of this function.
  s.maxPlayers = Math.min(runtime.HARD_MAX_PLAYERS, Math.max(runtime.MIN_PLAYERS_LIMIT, parseInt(s.maxPlayers, 10) || 8));
  s.minPlayers = Math.min(s.maxPlayers, Math.max(2, parseInt(s.minPlayers, 10) || 2));
  if (!game.MODE_CATEGORIES[s.mode] && s.mode !== "custom") s.mode = "classic";
  if (!["en", "bn", "mixed"].includes(s.language)) s.language = "mixed";
  if (!["easy", "medium", "hard", "mixed"].includes(s.difficulty)) s.difficulty = "mixed";
  s.categories = Array.isArray(s.categories)
    ? s.categories.filter((c) => game.ALL_CATEGORIES.includes(c))
    : [];
  s.turnTimerSec = Math.min(300, Math.max(0, parseInt(s.turnTimerSec, 10) || 0));
  // 0 is a legitimate skip limit ("no skips allowed") — it must not
  // fall through `|| default` just because 0 is falsy. Only a missing /
  // unparseable value gets the configured default.
  const skipLimitRaw = parseInt(s.skipLimit, 10);
  s.skipLimit = Math.min(10, Math.max(0, Number.isNaN(skipLimitRaw) ? config.defaultSkipLimit : skipLimitRaw));
  s.winScore = [25, 50, 75, 100].includes(parseInt(s.winScore, 10)) ? parseInt(s.winScore, 10) : 50;
  s.isPublic = s.isPublic !== false;
  return s;
}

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
 * Crash shield for socket handlers: most handlers below are async and
 * await the data layer. A rejected await (a transient Mongo error, a
 * malformed stored hash) used to surface as an unhandled rejection —
 * and Node's default behaviour terminates the whole process, killing
 * every live room (all room state is in-memory). Wrapping each socket's
 * `on` once, at connection time, routes every handler through a catch
 * that logs the error and answers a pending ack with a failure instead
 * of taking the server down. Behaviour on the happy path is unchanged.
 */
function shieldSocketHandlers(socket, label) {
  const rawOn = socket.on.bind(socket);
  socket.on = (event, handler) => rawOn(event, async (...args) => {
    try {
      return await handler(...args);
    } catch (err) {
      console.error(`[socket:${label}] "${event}" handler error:`, err && err.message);
      const ack = args[args.length - 1];
      if (typeof ack === "function") {
        try { ack({ ok: false, error: "Something went wrong. Please try again." }); } catch { /* ack already used */ }
      }
      return undefined;
    }
  });
}

/**
 * Guard for the fire-and-forget game-engine calls below: those handlers
 * are synchronous dispatchers that `void` an async engine function, so
 * the per-socket shield above never sees its rejection — the process net
 * in server/src/index.js kept the process alive, but the player got NO
 * feedback at all (a dead-feeling button: e.g. a dealer's random preview
 * silently never arriving after a transient data-layer error). Route
 * every such call through here so a failure is logged AND surfaced to
 * the acting player as the same generic toast the shield uses.
 */
function guardGameCall(socket, promise) {
  if (!promise || typeof promise.catch !== "function") return;
  promise.catch((err) => {
    console.error("[socket:game] async handler error:", err && err.message);
    try { socket.emit("error:toast", { message: "Something went wrong. Please try again." }); } catch { /* socket gone */ }
  });
}

const roomCreatesInFlight = new Set(); // userIds with a room:create between its guard check and the record write

function registerSocketHandlers(io) {
  const nsp = io.of("/");
  nsp.on("connection", (socket) => {
    shieldSocketHandlers(socket, "main");
    const user = socket.user;
    runtime.trackSocket(user.id, socket.id);
    db.updateAccount(user.id, { lastSeenAt: Date.now() }).catch(() => {});

    socket.emit("presence:online", { userIds: [...runtime.userSockets.keys()] });

    // ---------- rooms ----------
    socket.on("room:create", async ({ name, password, settings } = {}, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      if (password && Buffer.byteLength(String(password), "utf8") > 72) {
        return reply({ ok: false, error: "Room password must be 72 bytes or fewer." });
      }
      // One active room per host: if this user already hosts a live room
      // (lobby or playing), they must close it before creating another.
      // The ack carries errorCode + the existing room's name/code so the UI
      // can localise the message and offer a "go to your room" action.
      const mine = runtime.hostedActiveRoom(user.id);
      if (mine) {
        return reply({
          ok: false,
          errorCode: "already-have-room",
          roomCode: mine.code,
          roomName: mine.name,
          error: `You already have an active room: "${mine.name}" (${mine.code}). Close it before creating a new one.`,
        });
      }
      let code = roomCode();
      while (runtime.getRoom(code)) code = roomCode();
      const cleanSettings = sanitizeSettings(settings);
      // PRIVATE rooms MUST carry a password (user rule, 2026-12-06): a
      // private room is reached only by code/invite, so the password is
      // its only access control. Public rooms keep the password optional.
      if (!cleanSettings.isPublic && !password) {
        return reply({
          ok: false,
          errorCode: "password-required",
          error: "Private rooms require a password. Please set a room password.",
        });
      }
      const requestedName = filterProfanity(String(name || "").trim()).slice(0, 60);
      let roomName = requestedName || `${user.username}'s Room`;
      // Room names are unique among active rooms (trimmed, case-insensitive).
      // An explicitly typed name that clashes is rejected; an auto-generated
      // default name is disambiguated with the room code instead.
      if (runtime.activeRoomWithName(roomName)) {
        if (requestedName) {
          return reply({
            ok: false,
            errorCode: "room-name-taken",
            roomName,
            error: `The room name "${roomName}" is already taken. Please choose another name.`,
          });
        }
        roomName = `${roomName} (${code})`;
      }
      // The one-room-per-host check above and the record write below
      // straddle this await: two create emits from the same user (two
      // tabs) in the same tick could both pass the check and both
      // create a room. The in-flight set closes that window — it is
      // held only across the hash, the single await before creation.
      if (roomCreatesInFlight.has(user.id)) {
        return reply({ ok: false, error: "Your room is already being created — one moment." });
      }
      roomCreatesInFlight.add(user.id);
      let passwordHash = "";
      try {
        passwordHash = password ? await bcrypt.hash(String(password), 10) : "";
      } catch {
        return reply({ ok: false, error: "Could not create the room. Please try again." });
      } finally {
        roomCreatesInFlight.delete(user.id);
      }
      // The name check at the top straddles the bcrypt await above:
      // another host may have claimed the same name while this create
      // was hashing its password. Re-validate before the record exists
      // — an explicitly typed clash is rejected, an auto-generated
      // default name is disambiguated with the room code, exactly as
      // in the first pass.
      if (runtime.activeRoomWithName(roomName)) {
        if (requestedName) {
          return reply({
            ok: false,
            errorCode: "room-name-taken",
            roomName,
            error: `The room name "${roomName}" is already taken. Please choose another name.`,
          });
        }
        roomName = `${roomName} (${code})`;
      }
      // Visibility and password are independent: settings.isPublic (the
      // host's Public/Private choice) alone controls listing + spectating,
      // while a password — only its hash is stored — gates SEAT joins in
      // either kind of room. Setting a password never changes visibility.
      const room = runtime.createRoomRecord({
        code,
        name: roomName,
        host: user,
        settings: cleanSettings,
        passwordHash,
      });
      await detachSocketFromPreviousRoom(io, socket, user, code);
      await detachUserFromOtherRooms(io, user, code);
      addPlayer(room, user);
      socket.join(code);
      bindRoomSocket(socket, code);
      socket.data.roomCode = code;
      await db.collections.roomMembers.create({
        _id: newId(), roomCode: code, userId: user.id, role: "host", joinedAt: Date.now(), leftAt: 0,
      }).catch(() => {});
      await persistRoomRecord(room);
      reply({ ok: true, code });
      game.emitRoom(io, room);
    });

    socket.on("room:join", async ({ code, password } = {}, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      if (roomJoinRateLimited(user.id)) {
        return reply({ ok: false, error: "Too many room join attempts. Please wait a minute." });
      }
      if (password && Buffer.byteLength(String(password), "utf8") > 72) {
        return reply({ ok: false, error: "Room password must be 72 bytes or fewer." });
      }
      const room = runtime.getRoom(code);
      if (!room) return reply({ ok: false, error: "Room not found." });
      const existing = room.players.get(user.id);
      if (existing && !existing.spectator) {
        // RE-ATTACH of a seated player (reconnect, second tab, the
        // dashboard's auto-re-enter): restore presence and hand back
        // the state — but this is NOT a new join, so no "joined the
        // room" chat line and no duplicate member record. (Both used
        // to fire on every re-attach, spamming the chat on each
        // network blip and announcing joins that never happened.)
        const wasOffline = !existing.connected;
        await detachSocketFromPreviousRoom(io, socket, user, room.code);
        await detachUserFromOtherRooms(io, user, room.code);
        addPlayer(room, user);
        applyReconnectState(room, user.id, wasOffline);
        socket.join(room.code);
        bindRoomSocket(socket, room.code);
        socket.data.roomCode = room.code;
        reply({ ok: true, code: room.code, spectator: false });
        socket.emit("chat:history", await roomHistory(room.code));
        game.emitRoom(io, room);
        void persistRoomRecord(room);
        return;
      }
      // Fresh seat join — OR an existing spectator asking for a seat.
      // Spectating never checked the password (it gates seats, not
      // watching), so a spectator taking a seat goes through the FULL
      // gating below, exactly like a first-time joiner. (They used to
      // fall through it entirely: a "joined the room" line fired while
      // they stayed a spectator and never appeared in the player list.)
      let spectator = false;
      // The password check comes FIRST, in every phase: a wrong
      // password is rejected outright and never reaches the host.
      if (room.passwordHash) {
        const ok = password ? await bcrypt.compare(String(password), room.passwordHash) : false;
        if (!ok) return reply({ ok: false, error: "Incorrect room password." });
      }
      const blockedByHost = await db.collections.blocks.findOne({ userId: room.hostId, blockedId: user.id });
      const blockedHost = await db.collections.blocks.findOne({ userId: user.id, blockedId: room.hostId });
      if (blockedByHost || blockedHost) {
        return reply({ ok: false, error: "You cannot join this room." });
      }
      // The capacity check covers every non-playing state: a FINISHED
      // room used to skip it (the condition named only "lobby"), so a
      // new joiner could seat into a full room sitting on its summary
      // screen. The "playing" state has its own full handling below
      // (join request / spectator fallback), so it stays excluded.
      if (gameActiveCount(room) >= runtime.maxPlayersOf(room) && room.status !== "playing") {
        return reply({ ok: false, error: "Room is full." });
      }
      if (room.status === "playing") {
        // MID-GAME join by code/invite (user rule, 2026-12-06): nobody
        // walks straight into a running game. The join becomes a join
        // REQUEST to the host — the same machinery as the Watch
        // spectator flow (room:join-decision) — and only an accepted
        // requester is seated, in the WAITING state until the next
        // spin. The one exception is a FULL public game, which keeps
        // the old fallback: the joiner lands as a spectator instead.
        if (!room.joinRequests) room.joinRequests = new Map();
        if (room.joinRequests.has(user.id)) {
          return reply({ ok: true, code: room.code, pending: true });
        }
        if (gameActiveCount(room) >= runtime.maxPlayersOf(room)) {
          if (!room.isPublic) return reply({ ok: false, error: "Room is full." });
          spectator = true;
        } else {
          // One active room: a user already PLAYING somewhere else
          // must leave that room first (same rule as room:request-join).
          for (const other of runtime.allRooms()) {
            if (other.code === room.code || !runtime.isActiveRoom(other)) continue;
            const p = other.players.get(user.id);
            if (p && !p.spectator) {
              return reply({
                ok: false,
                errorCode: "playing-elsewhere",
                error: "You are playing in another room. Leave it before joining this one.",
              });
            }
          }
          // A spectator already in the room is decided through the
          // spectator-promotion branch of room:join-decision; a
          // brand-new code joiner through the seat-from-outside one.
          const source = existing ? "watch" : "code";
          room.joinRequests.set(user.id, {
            userId: user.id,
            username: user.username,
            displayName: user.displayName || "",
            avatarColor: user.avatarColor,
            avatarUrl: user.avatarUrl || "",
            requestedAt: Date.now(),
            source,
          });
          // Ping the host's sockets in this room so the prompt surfaces
          // immediately (the request list also rides along in room state).
          for (const sid of runtime.socketsOf(room.hostId)) {
            const hs = nsp.sockets.get(sid);
            if (hs && hs.data.roomCode === room.code) {
              hs.emit("room:join-request", { userId: user.id, username: user.username, source });
            }
          }
          game.emitRoom(io, room);
          return reply({ ok: true, code: room.code, pending: true });
        }
      }
      await detachSocketFromPreviousRoom(io, socket, user, room.code);
      await detachUserFromOtherRooms(io, user, room.code);
      if (existing && !spectator) {
        // A spectator taking a seat in the lobby: promote the existing
        // record — a genuine first seat-join, so the chat line below
        // is correct for it.
        existing.spectator = false;
        existing.waiting = false;
        existing.connected = true;
        cancelSeatRelease(room.code, user.id);
        cancelOfflineTransition(room.code, user.id);
      } else if (existing) {
        // An existing spectator landing as a spectator again (the
        // full-game fallback): presence refresh only — no second
        // "watching" line, no duplicate member record.
        existing.connected = true;
        cancelSeatRelease(room.code, user.id);
        cancelOfflineTransition(room.code, user.id);
        socket.join(room.code);
        bindRoomSocket(socket, room.code);
        socket.data.roomCode = room.code;
        reply({ ok: true, code: room.code, spectator: true });
        socket.emit("chat:history", await roomHistory(room.code));
        game.emitRoom(io, room);
        void persistRoomRecord(room);
        return;
      } else {
        addPlayer(room, user, { spectator });
      }
      socket.join(room.code);
      bindRoomSocket(socket, room.code);
      socket.data.roomCode = room.code;
      await db.collections.roomMembers.create({
        _id: newId(), roomCode: room.code, userId: user.id,
        role: spectator ? "spectator" : room.hostId === user.id ? "host" : "player", joinedAt: Date.now(), leftAt: 0,
      }).catch(() => {});
      reply({ ok: true, code: room.code, spectator });
      socket.emit("chat:history", await roomHistory(room.code));
      // The system line matches what actually happened: taking a seat
      // is "joined the room", landing as a spectator is "watching" —
      // the two used to be conflated, announcing a player join for
      // someone who only ever watched.
      const msg = await saveRoomMessage(room, null, spectator
        ? `${user.username} is watching the room.`
        : `${user.username} joined the room.`);
      io.to(room.code).emit("chat:message", msg);
      game.emitRoom(io, room);
      void persistRoomRecord(room);
    });

    socket.on("room:leave", async () => {
      const code = socket.data.roomCode;
      if (!code) return;
      const room = runtime.getRoom(code);
      socket.leave(code);
      socket.data.roomCode = null;
      unbindRoomSocket(socket, code);
      if (!room) return;
      // A player may have the same room open in multiple tabs/devices. Only
      // remove their shared room membership after their final room socket leaves.
      if (hasLiveRoomSocket(code, user.id)) return;
      await removePlayer(io, room, user.id, { explicit: true });
    });

    // ---------- host closes the whole room for everyone ----------
    socket.on("room:close", async (_payload, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const room = runtime.getRoom(socket.data.roomCode);
      if (!room) return reply({ ok: false, error: "Room not found." });
      if (room.hostId !== user.id) {
        return reply({ ok: false, error: "Only the host can close the room." });
      }
      await closeRoom(io, room, "host");
      reply({ ok: true });
    });

    // ---------- watch a room as a spectator (no player seat) ----------
    socket.on("room:watch", async ({ code, password } = {}, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      if (roomJoinRateLimited(user.id)) {
        return reply({ ok: false, error: "Too many room join attempts. Please wait a minute." });
      }
      if (password && Buffer.byteLength(String(password), "utf8") > 72) {
        return reply({ ok: false, error: "Room password must be 72 bytes or fewer." });
      }
      const room = runtime.getRoom(code);
      if (!room) return reply({ ok: false, error: "Room not found." });
      if (!room.isPublic) {
        // Spectating is a public-room feature only. Private rooms can
        // never be watched. A password on a PUBLIC room gates seats, not
        // spectating, so it plays no part here.
        return reply({ ok: false, error: "This room is private — spectators are not allowed." });
      }
      const existing = room.players.get(user.id);
      if (existing && !existing.spectator) {
        // Already a player in this room — just re-attach this socket
        // (a reconnect: cancel the grace release, restore presence).
        const wasOffline = !existing.connected;
        cancelSeatRelease(room.code, user.id);
        existing.connected = true;
        applyReconnectState(room, user.id, wasOffline);
        socket.join(room.code);
        bindRoomSocket(socket, room.code);
        socket.data.roomCode = room.code;
        game.emitRoom(io, room);
        return reply({ ok: true, code: room.code, spectator: false });
      }
      if (!existing) {
        const blockedByHost = await db.collections.blocks.findOne({ userId: room.hostId, blockedId: user.id });
        const blockedHost = await db.collections.blocks.findOne({ userId: user.id, blockedId: room.hostId });
        if (blockedByHost || blockedHost) {
          return reply({ ok: false, error: "You cannot watch this room." });
        }
        // A user who is actively playing in another room must leave it
        // first — one socket membership model, no split presence.
        for (const other of runtime.allRooms()) {
          if (other.code === room.code || !runtime.isActiveRoom(other)) continue;
          const p = other.players.get(user.id);
          if (p && !p.spectator) {
            return reply({
              ok: false,
              errorCode: "playing-elsewhere",
              error: "You are playing in another room. Leave it before watching this one.",
            });
          }
        }
      }
      // If this socket was attached to a different room, detach cleanly
      // (dropping a spectator seat there, if that is all it held).
      const prevCode = socket.data.roomCode;
      if (prevCode && prevCode !== room.code) {
        socket.leave(prevCode);
        socket.data.roomCode = null;
        unbindRoomSocket(socket, prevCode);
        const prev = runtime.getRoom(prevCode);
        if (prev) {
          const pp = prev.players.get(user.id);
          if (pp && pp.spectator) await removePlayer(io, prev, user.id, { explicit: true });
        }
      }
      // Only a GENUINELY NEW spectator gets the member record and the
      // "is watching" chat line — a re-watch / re-attach of an existing
      // spectator used to repeat both on every reconnect.
      const isNewSpectator = !existing;
      addPlayer(room, user, { spectator: true });
      socket.join(room.code);
      bindRoomSocket(socket, room.code);
      socket.data.roomCode = room.code;
      if (isNewSpectator) {
        await db.collections.roomMembers.create({
          _id: newId(), roomCode: room.code, userId: user.id,
          role: "spectator", joinedAt: Date.now(), leftAt: 0,
        }).catch(() => {});
      }
      reply({ ok: true, code: room.code, spectator: true });
      socket.emit("chat:history", await roomHistory(room.code));
      if (isNewSpectator) {
        const msg = await saveRoomMessage(room, null, `${user.username} is watching the room.`);
        io.to(room.code).emit("chat:message", msg);
      }
      game.emitRoom(io, room);
      void persistRoomRecord(room);
    });

    // ---------- spectator asks to join the game (host decides) ----------
    // Joining from Watch is a REQUEST flow, never a direct promotion: a
    // spectator in a PUBLIC room sends a join request, the host Accepts or
    // Declines it, and only an accepted requester becomes a player. An
    // accept during a running game seats them in the WAITING state: they
    // see everything a player sees but cannot act for the rest of the live
    // turn, and the engine activates them at the next spin (game.doSpin
    // clears the flag before picking its target, and every gameplay gate
    // rejects waiting players). An accept in the lobby makes them a
    // normal player immediately. A declined requester simply stays a
    // spectator. Private rooms have no spectators, so there is nothing to
    // request there. The host's approval is the gate — no password is
    // involved in this flow (a password still gates direct room:join
    // entries, as before).
    socket.on("room:request-join", async (_payload, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      if (roomJoinRateLimited(user.id)) {
        return reply({ ok: false, error: "Too many room join attempts. Please wait a minute." });
      }
      const room = runtime.getRoom(socket.data.roomCode);
      if (!room) return reply({ ok: false, error: "Room not found." });
      const me = room.players.get(user.id);
      if (!me) return reply({ ok: false, error: "You are not in this room." });
      if (!me.spectator) return reply({ ok: true, code: room.code, spectator: false });
      if (!room.isPublic) {
        return reply({ ok: false, error: "This room is private — join requests are not allowed." });
      }
      const blockedByHost = await db.collections.blocks.findOne({ userId: room.hostId, blockedId: user.id });
      const blockedHost = await db.collections.blocks.findOne({ userId: user.id, blockedId: room.hostId });
      if (blockedByHost || blockedHost) {
        return reply({ ok: false, error: "You cannot join this room." });
      }
      // One active room: a user already PLAYING somewhere else must leave
      // that room before asking for a seat here (same rule as room:watch).
      for (const other of runtime.allRooms()) {
        if (other.code === room.code || !runtime.isActiveRoom(other)) continue;
        const p = other.players.get(user.id);
        if (p && !p.spectator) {
          return reply({
            ok: false,
            errorCode: "playing-elsewhere",
            error: "You are playing in another room. Leave it before joining this one.",
          });
        }
      }
      if (!room.joinRequests) room.joinRequests = new Map();
      if (!room.joinRequests.has(user.id)) {
        room.joinRequests.set(user.id, {
          userId: user.id,
          username: user.username,
          displayName: user.displayName || "",
          avatarColor: user.avatarColor,
          avatarUrl: user.avatarUrl || "",
          requestedAt: Date.now(),
          source: "watch",
        });
        // Ping the host's sockets in this room so the prompt surfaces
        // immediately (the request list also rides along in room state).
        for (const sid of runtime.socketsOf(room.hostId)) {
          const hs = nsp.sockets.get(sid);
          if (hs && hs.data.roomCode === room.code) {
            hs.emit("room:join-request", { userId: user.id, username: user.username, source: "watch" });
          }
        }
      }
      reply({ ok: true, code: room.code, pending: true });
      game.emitRoom(io, room);
    });

    // ---------- host accepts / declines a spectator's join request ----------
    socket.on("room:join-decision", async ({ userId: targetId, accept } = {}, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const room = runtime.getRoom(socket.data.roomCode);
      if (!room) return reply({ ok: false, error: "Room not found." });
      if (room.hostId !== user.id) {
        return reply({ ok: false, error: "Only the host can decide on join requests." });
      }
      const reqId = String(targetId || "");
      if (!room.joinRequests || !room.joinRequests.has(reqId)) {
        return reply({ ok: false, error: "That join request is no longer pending." });
      }
      const request = room.joinRequests.get(reqId);
      // "watch" = a spectator already in the room asking for a seat;
      // "code" = a mid-game join by room code/invite who is NOT in the
      // room yet and must be seated from outside on accept.
      const source = request.source || "watch";
      const notifyRequester = (payload) => {
        for (const sid of runtime.socketsOf(reqId)) {
          const ts = nsp.sockets.get(sid);
          if (!ts) continue;
          // Skip sockets attached to a DIFFERENT room; the requester's
          // own room-page socket (watching here, or not yet attached for
          // a code request) always receives the decision.
          if (ts.data.roomCode && ts.data.roomCode !== room.code) continue;
          ts.emit("room:join-decision", payload);
        }
      };
      if (!accept) {
        room.joinRequests.delete(reqId);
        notifyRequester({ accepted: false, source, canWatch: room.isPublic });
        reply({ ok: true });
        game.emitRoom(io, room);
        return;
      }
      // Seat availability is judged at ACCEPT time: if the game filled up
      // while the request was pending, the accept fails with a clear
      // error and the request stays pending for a later retry.
      if (gameActiveCount(room) >= runtime.maxPlayersOf(room)) {
        return reply({ ok: false, errorCode: "room-full", error: "Room is full." });
      }
      // One active room still applies to the promoted player.
      for (const other of runtime.allRooms()) {
        if (other.code === room.code || !runtime.isActiveRoom(other)) continue;
        const p = other.players.get(reqId);
        if (p && !p.spectator) {
          return reply({
            ok: false,
            errorCode: "playing-elsewhere",
            error: `${request.username} is playing in another room.`,
          });
        }
      }
      if (source === "code") {
        // Mid-game code/invite requester: not a room member yet. Seat
        // them from the stored request snapshot and pull their sockets
        // into the room channel so the game state reaches them.
        const already = room.players.get(reqId);
        if (already && !already.spectator) {
          room.joinRequests.delete(reqId);
          notifyRequester({ accepted: true, source });
          return reply({ ok: true });
        }
        if (!runtime.isOnline(reqId)) {
          room.joinRequests.delete(reqId);
          return reply({ ok: false, error: "That player is no longer online." });
        }
        room.joinRequests.delete(reqId);
        const seated = addPlayer(room, {
          id: reqId,
          username: request.username,
          displayName: request.displayName || "",
          avatarColor: request.avatarColor,
          avatarUrl: request.avatarUrl || "",
        }, { spectator: false });
        // Accepted while a game is running: WAITING until the next spin.
        // Accepted in the lobby: a normal player right away.
        seated.waiting = room.status === "playing";
        if (room.status === "lobby") seated.ready = false;
        for (const sid of runtime.socketsOf(reqId)) {
          const ts = nsp.sockets.get(sid);
          if (ts && !ts.data.roomCode) {
            ts.join(room.code);
            bindRoomSocket(ts, room.code);
            ts.data.roomCode = room.code;
          }
        }
        await db.collections.roomMembers.create({
          _id: newId(), roomCode: room.code, userId: reqId,
          role: "player", joinedAt: Date.now(), leftAt: 0,
        }).catch(() => {});
        notifyRequester({ accepted: true, source });
        reply({ ok: true });
        const msg = await saveRoomMessage(room, null, `${seated.username} joined the game.`);
        io.to(room.code).emit("chat:message", msg);
        game.emitRoom(io, room);
        void persistRoomRecord(room);
        return;
      }
      const target = room.players.get(reqId);
      if (!target || !target.spectator) {
        room.joinRequests.delete(reqId);
        return reply({ ok: false, error: "That player is no longer watching this room." });
      }
      room.joinRequests.delete(reqId);
      target.spectator = false;
      target.connected = true;
      // Accepted while a game is running: WAITING for the rest of the live
      // turn (see the note above room:request-join). Accepted in the
      // lobby: no waiting — a normal player right away.
      target.waiting = room.status === "playing";
      if (room.status === "lobby") target.ready = false;
      try {
        const member = await db.collections.roomMembers.findOne({ roomCode: room.code, userId: reqId, leftAt: 0 });
        if (member) await db.collections.roomMembers.update(member.id, { role: "player" });
      } catch { /* best-effort */ }
      notifyRequester({ accepted: true, source });
      reply({ ok: true });
      const msg = await saveRoomMessage(room, null, `${target.username} joined the game.`);
      io.to(room.code).emit("chat:message", msg);
      game.emitRoom(io, room);
      void persistRoomRecord(room);
    });

    socket.on("room:ready", ({ ready } = {}) => {
      const room = runtime.getRoom(socket.data.roomCode);
      if (!room || room.status !== "lobby") return;
      const p = room.players.get(user.id);
      if (!p || p.spectator) return;
      p.ready = Boolean(ready);
      game.emitRoom(io, room);
    });

    socket.on("room:kick", async ({ userId } = {}) => {
      const room = runtime.getRoom(socket.data.roomCode);
      if (!room || room.hostId !== user.id || userId === user.id) return;
      const target = room.players.get(String(userId));
      if (!target) return;
      for (const sid of runtime.socketsOf(target.userId)) {
        const s = nsp.sockets.get(sid);
        if (s && s.data.roomCode === room.code) {
          s.emit("room:kicked", { code: room.code });
          s.leave(room.code);
          s.data.roomCode = null;
          unbindRoomSocket(s, room.code);
        }
      }
      await removePlayer(io, room, target.userId, { explicit: true });
    });

    socket.on("room:transfer-host", async ({ userId } = {}) => {
      const room = runtime.getRoom(socket.data.roomCode);
      if (!room || room.hostId !== user.id) return;
      const target = room.players.get(String(userId));
      if (!target || target.spectator) return;
      const old = room.players.get(room.hostId);
      if (old) old.isHost = false;
      room.hostId = target.userId;
      target.isHost = true;
      target.ready = true;
      game.emitRoom(io, room);
      void persistRoomRecord(room);
      // Room-visible notice (same style as the automatic host handover).
      const msg = await saveRoomMessage(room, null, `${target.username} is now the host.`);
      io.to(room.code).emit("chat:message", msg);
    });

    // ---------- host edits room settings from the LOBBY ----------
    // Same fields as the create form: name, max players, turn timer,
    // target points (winScore), skip limit, mode/language/difficulty/
    // categories, room type (Public/Private) and the room password.
    // Host only, lobby phase only — once the game has started the
    // settings are locked. Validations mirror creation: name unique
    // among active rooms, maxPlayers 2–12 and never below the current
    // player count, and a Private room must always carry a password.
    // Password semantics: field omitted = keep current; a non-empty
    // string = set a new one; "" = clear it (Public rooms only — the
    // private check below rejects a password-less private room).
    socket.on("room:update-settings", async (payload = {}, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const room = runtime.getRoom(socket.data.roomCode);
      if (!room) return reply({ ok: false, error: "Room not found." });
      if (room.hostId !== user.id) {
        return reply({ ok: false, error: "Only the host can edit room settings." });
      }
      if (room.status !== "lobby") {
        return reply({
          ok: false,
          errorCode: "game-started",
          error: "Room settings can only be changed in the lobby, before the game starts.",
        });
      }
      const { name, password, settings } = payload || {};
      let newName = room.name;
      if (typeof name === "string") {
        const requested = filterProfanity(name.trim()).slice(0, 60);
        if (requested) {
          const clash = runtime.activeRoomWithName(requested);
          if (clash && clash.code !== room.code) {
            return reply({
              ok: false,
              errorCode: "room-name-taken",
              roomName: requested,
              error: `The room name "${requested}" is already taken. Please choose another name.`,
            });
          }
          newName = requested;
        }
      }
      const merged = sanitizeSettings({ ...room.settings, ...(settings || {}) });
      const seatedCount = gameActiveCount(room);
      if (merged.maxPlayers < seatedCount) {
        return reply({
          ok: false,
          errorCode: "max-below-count",
          playerCount: seatedCount,
          error: `Max players cannot be lower than the ${seatedCount} players already in the room.`,
        });
      }
      let newHash = room.passwordHash;
      if (password !== undefined) {
        if (password === "" || password === null) {
          newHash = "";
        } else {
          if (Buffer.byteLength(String(password), "utf8") > 72) {
            return reply({ ok: false, error: "Room password must be 72 bytes or fewer." });
          }
          newHash = await bcrypt.hash(String(password), 10);
        }
      }
      if (!merged.isPublic && !newHash) {
        return reply({
          ok: false,
          errorCode: "password-required",
          error: "Private rooms require a password. Please set a room password.",
        });
      }
      room.name = newName;
      room.settings = merged;
      room.isPublic = merged.isPublic;
      room.passwordHash = newHash;
      reply({ ok: true });
      game.emitRoom(io, room);
      void persistRoomRecord(room);
    });

    // ---------- resync: full current room state for one socket ----------
    // The self-healing half of the auto-sync design: after a reconnect,
    // a tab returning to the foreground, or the client's periodic safety
    // poll, the client asks for the authoritative room state and applies
    // it immediately — a missed room:update during a network blip never
    // leaves a stale screen behind. Members get the full view (and are
    // re-attached to the room channel if a reconnect dropped them from
    // it); a user with a pending mid-game join request gets their
    // pending state back so their waiting UI survives a reload too.
    socket.on("room:sync", async ({ code } = {}, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const room = runtime.getRoom(code || socket.data.roomCode);
      if (!room) return reply({ ok: false, error: "Room not found." });
      const me = room.players.get(user.id);
      if (!me) {
        if (room.joinRequests && room.joinRequests.has(user.id)) {
          return reply({ ok: true, code: room.code, pending: true });
        }
        return reply({ ok: false, error: "You are not in this room." });
      }
      const wasInChannel = socket.rooms.has(room.code);
      const wasConnected = me.connected;
      socket.join(room.code);
      bindRoomSocket(socket, room.code);
      socket.data.roomCode = room.code;
      me.connected = true;
      // A resync is a reconnect: cancel any pending grace-period seat
      // release and apply the re-entry state rules (restore vs waiting).
      cancelSeatRelease(room.code, user.id);
      applyReconnectState(room, user.id, !wasConnected);
      if (!wasInChannel) {
        // Fresh attach (e.g. just accepted from a code join request, or
        // a reconnect that lost the channel): the chat history event
        // lets the freshly mounted chat panel fill in.
        socket.emit("chat:history", await roomHistory(room.code));
      }
      const view = runtime.roomView(room);
      socket.emit("room:update", view);
      reply({ ok: true, code: room.code, room: view });
      if (!wasConnected) game.emitRoom(io, room);
    });

    // ---------- game actions (server-validated in game.js) ----------
    const inRoom = () => runtime.getRoom(socket.data.roomCode);
    socket.on("game:start", () => { const r = inRoom(); if (r) guardGameCall(socket, game.startGame(io, r, user, socket)); });
    socket.on("game:spin", () => { const r = inRoom(); if (r) game.requestSpin(io, r, user, socket); });
    socket.on("game:choose-type", ({ type } = {}) => { const r = inRoom(); if (r) game.chooseType(io, r, user, socket, type); });
    socket.on("game:preview-random", () => { const r = inRoom(); if (r) guardGameCall(socket, game.previewRandom(io, r, user, socket)); });
    socket.on("game:send-card", ({ medium } = {}) => { const r = inRoom(); if (r) game.sendCard(io, r, user, socket, medium); });
    socket.on("game:deal-custom", ({ text, medium, proofType } = {}) => {
      const r = inRoom();
      // `medium` is the answer format chosen by the sender; `proofType` is
      // accepted as a legacy alias from older clients.
      if (r) game.dealCustom(io, r, user, socket, text, medium || proofType);
    });
    socket.on("game:answer", ({ text } = {}) => { const r = inRoom(); if (r) guardGameCall(socket, game.submitAnswer(io, r, user, socket, text)); });
    socket.on("game:proof", (payload = {}) => { const r = inRoom(); if (r) guardGameCall(socket, game.submitProof(io, r, user, socket, payload)); });
    socket.on("game:vote", ({ accept } = {}) => { const r = inRoom(); if (r) game.castVote(io, r, user, socket, Boolean(accept)); });
    socket.on("game:review", ({ accept } = {}) => { const r = inRoom(); if (r) guardGameCall(socket, game.reviewSubmission(io, r, user, socket, Boolean(accept))); });
    socket.on("game:skip", () => { const r = inRoom(); if (r) guardGameCall(socket, game.skipTurn(io, r, user, socket)); });
    socket.on("game:force-skip", () => {
      const r = inRoom();
      if (r && r.hostId === user.id) guardGameCall(socket, game.skipTurn(io, r, user, socket, { forced: true }));
    });
    socket.on("game:pause", () => { const r = inRoom(); if (r) game.setPaused(io, r, user, socket, true); });
    socket.on("game:resume", () => { const r = inRoom(); if (r) game.setPaused(io, r, user, socket, false); });
    socket.on("game:back-to-lobby", () => { const r = inRoom(); if (r) game.backToLobby(io, r, user, socket); });
    socket.on("game:end", () => { const r = inRoom(); if (r) guardGameCall(socket, game.endGameByHost(io, r, user, socket)); });
    socket.on("game:report-card", (payload = {}, ack) => {
      const r = inRoom();
      if (r) guardGameCall(socket, game.reportCard(io, r, user, socket, payload, typeof ack === "function" ? ack : null));
    });
    socket.on("game:report-player", (payload = {}, ack) => {
      const r = inRoom();
      if (r) guardGameCall(socket, game.reportPlayer(io, r, user, socket, payload, typeof ack === "function" ? ack : null));
    });

    const reactBuckets = new Map();
    socket.on("game:react", ({ emoji } = {}) => {
      const r = inRoom();
      if (!r) return;
      const me = r.players.get(user.id);
      if (!me || me.spectator) return;
      const now = Date.now();
      if (now - (reactBuckets.get(user.id) || 0) < 700) return;
      reactBuckets.set(user.id, now);
      io.to(r.code).emit("game:reaction", {
        userId: user.id, username: user.username, emoji: String(emoji || "❤️").slice(0, 4), at: now,
      });
    });

    // ---------- friend invite ----------
    // Acked: the failure paths used to return silently, so the client
    // could only toast "Invite sent!" unconditionally — including when
    // nothing was sent at all (inviter not in the room, or the pair are
    // not actually friends). The ack lets the client report honestly;
    // older clients that pass no ack are unaffected.
    socket.on("friend:invite", async ({ toUserId, roomCode: code } = {}, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const room = runtime.getRoom(code || socket.data.roomCode);
      if (!room || !room.players.has(user.id)) {
        return reply({ ok: false, error: "You are not in a room right now." });
      }
      const targetId = String(toUserId || "");
      const friendship = await db.collections.friendships.findOne({
        status: "accepted", requesterId: user.id, addresseeId: targetId,
      }) || await db.collections.friendships.findOne({
        status: "accepted", requesterId: targetId, addresseeId: user.id,
      });
      if (!friendship) {
        return reply({ ok: false, error: "You can only invite friends to a room." });
      }
      await notify(targetId, "room-invite", `${user.username} invited you to a room`,
        `Join room ${room.code} (${room.name})`, { roomCode: room.code });
      for (const sid of runtime.socketsOf(targetId)) {
        io.to(sid).emit("notification:new", {
          kind: "room-invite", title: `${user.username} invited you to a room`, roomCode: room.code,
        });
      }
      return reply({ ok: true });
    });

    registerChat(io, socket);

    // ---------- disconnect / reconnect grace ----------
    socket.on("disconnect", () => {
      runtime.untrackSocket(user.id, socket.id);
      const code = socket.data.roomCode;
      if (!code) return;
      // Presence is decided by the set of LIVE sockets this user has
      // bound to the room (bindRoomSocket): while any of them is still
      // live — another tab, or the replacement socket of a reconnect
      // that already re-attached — this disconnect changes nothing and
      // broadcasts nothing.
      unbindRoomSocket(socket, code);
      if (hasLiveRoomSocket(code, user.id)) return;
      const room = runtime.getRoom(code);
      if (!room) return;
      const p = room.players.get(user.id);
      if (!p || !p.connected) return;
      // Their LAST room socket is gone — but the offline transition is
      // debounced (scheduleOfflineTransition): a rebind inside the
      // window cancels it silently, so a brief blip never shows
      // "offline", never hands the dealer role over, and never closes
      // a ballot. A confirmed offline runs the full transition and
      // starts the 3-minute seat grace, exactly as before.
      scheduleOfflineTransition(io, room, user.id);
    });
  });

  // ---------- WebRTC signaling namespace (Phase 2: voice/video) ----------
  // Relay-only signaling. Media is peer-to-peer; TURN/STUN infra is provided
  // by deployment env. Clients must ask for mic/camera permission in the UI
  // before emitting rtc:join.
  const rtc = io.of("/rtc");
  rtc.use((socket, next) => {
    const { socketAuth } = require("../middleware/auth");
    socketAuth(socket, next);
  });
  rtc.on("connection", (socket) => {
    shieldSocketHandlers(socket, "rtc");
    socket.on("rtc:join", ({ roomCode } = {}, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const room = runtime.getRoom(roomCode);
      const member = room ? room.players.get(socket.user.id) : null;
      if (!room || !member || member.spectator) {
        reply({ ok: false, error: "You are not a player in this room." });
        return;
      }
      const previousCode = socket.data.roomCode;
      if (previousCode && previousCode !== room.code) socket.leave(previousCode);
      socket.join(room.code);
      socket.data.roomCode = room.code;
      reply({ ok: true, roomCode: room.code });
      socket.to(room.code).emit("rtc:peer-joined", { userId: socket.user.id });
    });

    socket.on("rtc:signal", async ({ toUserId, data } = {}, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const code = socket.data.roomCode;
      const room = code ? runtime.getRoom(code) : null;
      const recipientId = String(toUserId || "");
      if (!room || !room.players.has(socket.user.id) || !recipientId || recipientId === socket.user.id || !room.players.has(recipientId)) {
        reply({ ok: false, error: "Invalid signaling recipient." });
        return;
      }
      const isCandidate = data && typeof data === "object" && !Array.isArray(data) &&
        Object.keys(data).length === 1 && data.candidate && typeof data.candidate === "object";
      const isDescription = data && typeof data === "object" && !Array.isArray(data) &&
        Object.keys(data).length === 1 && data.sdp && typeof data.sdp === "object" &&
        ["offer", "answer", "pranswer", "rollback"].includes(data.sdp.type) && typeof data.sdp.sdp === "string";
      if ((!isCandidate && !isDescription) || Buffer.byteLength(JSON.stringify(data), "utf8") > 65536) {
        reply({ ok: false, error: "Invalid signaling payload." });
        return;
      }
      const peerSockets = await rtc.in(code).fetchSockets();
      const targets = peerSockets.filter((peer) => peer.user?.id === recipientId);
      if (!targets.length) {
        reply({ ok: false, error: "Recipient is not connected to voice chat in this room." });
        return;
      }
      for (const peer of targets) {
        rtc.to(peer.id).emit("rtc:signal", { fromUserId: socket.user.id, data });
      }
      reply({ ok: true });
    });

    socket.on("rtc:leave", () => {
      const code = socket.data.roomCode;
      if (code) {
        socket.leave(code);
        socket.to(code).emit("rtc:peer-left", { userId: socket.user.id });
      }
      socket.data.roomCode = null;
    });
    socket.on("disconnect", () => {
      const code = socket.data.roomCode;
      if (code) socket.to(code).emit("rtc:peer-left", { userId: socket.user.id });
    });
  });
}

module.exports = { registerSocketHandlers, sanitizeSettings, DEFAULT_SETTINGS, RECONNECT_GRACE_MS };
