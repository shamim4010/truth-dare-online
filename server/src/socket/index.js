const bcrypt = require("bcryptjs");
const config = require("../config");
const { db } = require("../data");
const { newId, roomCode, filterProfanity } = require("../utils");
const runtime = require("./runtime");
const game = require("./game");
const { registerChat, roomHistory, saveRoomMessage } = require("./chat");
const { notify } = require("../services/progression");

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
  s.maxPlayers = Math.min(20, Math.max(2, parseInt(s.maxPlayers, 10) || 8));
  s.minPlayers = Math.min(s.maxPlayers, Math.max(2, parseInt(s.minPlayers, 10) || 2));
  if (!game.MODE_CATEGORIES[s.mode] && s.mode !== "custom") s.mode = "classic";
  if (!["en", "bn", "mixed"].includes(s.language)) s.language = "mixed";
  if (!["easy", "medium", "hard", "mixed"].includes(s.difficulty)) s.difficulty = "mixed";
  s.categories = Array.isArray(s.categories)
    ? s.categories.filter((c) => game.ALL_CATEGORIES.includes(c))
    : [];
  s.turnTimerSec = Math.min(300, Math.max(0, parseInt(s.turnTimerSec, 10) || 0));
  s.skipLimit = Math.min(10, Math.max(0, parseInt(s.skipLimit, 10) || config.defaultSkipLimit));
  s.winScore = [25, 50, 75, 100].includes(parseInt(s.winScore, 10)) ? parseInt(s.winScore, 10) : 50;
  s.isPublic = s.isPublic !== false;
  return s;
}

function addPlayer(room, user, { spectator = false } = {}) {
  const existing = room.players.get(user.id);
  if (existing) {
    existing.connected = true;
    existing.username = user.username;
    return existing;
  }
  const p = {
    userId: user.id,
    username: user.username,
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
  await persistRoomRecord({ ...room, status: "closed", players: new Map() }).catch(() => {});
}



async function removePlayer(io, room, userId, { explicit = false } = {}) {
  const player = room.players.get(userId);
  if (!player) return;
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
  if (room.status === "playing" && gameActiveCount(room) < 2) {
    const top = [...room.players.values()].sort((a, b) => (b.score || 0) - (a.score || 0))[0];
    await game.endGame(io, room, top ? top.userId : null, "finished");
  }
  game.emitRoom(io, room);
  void persistRoomRecord(room);
  void explicit;
}

function gameActiveCount(room) {
  return [...room.players.values()].filter((p) => !p.spectator).length;
}

function registerSocketHandlers(io) {
  const nsp = io.of("/");
  nsp.on("connection", (socket) => {
    const user = socket.user;
    runtime.trackSocket(user.id, socket.id);
    db.collections.users.update(user.id, { lastSeenAt: Date.now() }).catch(() => {});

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
      const passwordHash = password ? await bcrypt.hash(String(password), 10) : "";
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
      addPlayer(room, user);
      socket.join(code);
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
      if (!existing) {
        if (room.passwordHash) {
          const ok = password ? await bcrypt.compare(String(password), room.passwordHash) : false;
          if (!ok) return reply({ ok: false, error: "Incorrect room password." });
        }
        const blockedByHost = await db.collections.blocks.findOne({ userId: room.hostId, blockedId: user.id });
        const blockedHost = await db.collections.blocks.findOne({ userId: user.id, blockedId: room.hostId });
        if (blockedByHost || blockedHost) {
          return reply({ ok: false, error: "You cannot join this room." });
        }
        if (gameActiveCount(room) >= room.settings.maxPlayers && room.status === "lobby") {
          return reply({ ok: false, error: "Room is full." });
        }
      }
      // Mid-game joins take a real seat directly when one is free (any
      // room whose password, if one is set, was verified above) — but the
      // new player WAITS out the live turn (watch-only; the engine's
      // waiting flag enforces it) and enters the spin rotation from the
      // next spin. Only a FULL public game falls back to spectating; a
      // full private room simply refuses (no spectators exist in private
      // mode).
      let spectator = false;
      if (!existing && room.status === "playing") {
        if (gameActiveCount(room) >= room.settings.maxPlayers) {
          if (!room.isPublic) return reply({ ok: false, error: "Room is full." });
          spectator = true;
        }
      }
      addPlayer(room, user, { spectator });
      if (!existing && !spectator && room.status === "playing") {
        const seated = room.players.get(user.id);
        if (seated) seated.waiting = true;
      }
      socket.join(room.code);
      socket.data.roomCode = room.code;
      await db.collections.roomMembers.create({
        _id: newId(), roomCode: room.code, userId: user.id,
        role: room.hostId === user.id ? "host" : "player", joinedAt: Date.now(), leftAt: 0,
      }).catch(() => {});
      reply({ ok: true, code: room.code, spectator });
      socket.emit("chat:history", await roomHistory(room.code));
      const msg = await saveRoomMessage(room, null, `${user.username} joined the room.`);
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
      if (!room) return;
      // A player may have the same room open in multiple tabs/devices. Only
      // remove their shared room membership after their final room socket leaves.
      const remainingRoomSockets = await io.in(code).fetchSockets();
      if (remainingRoomSockets.some((peer) => peer.user?.id === user.id)) return;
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
        // Already a player in this room — just re-attach this socket.
        socket.join(room.code);
        socket.data.roomCode = room.code;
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
        const prev = runtime.getRoom(prevCode);
        if (prev) {
          const pp = prev.players.get(user.id);
          if (pp && pp.spectator) await removePlayer(io, prev, user.id, { explicit: true });
        }
      }
      addPlayer(room, user, { spectator: true });
      socket.join(room.code);
      socket.data.roomCode = room.code;
      await db.collections.roomMembers.create({
        _id: newId(), roomCode: room.code, userId: user.id,
        role: "spectator", joinedAt: Date.now(), leftAt: 0,
      }).catch(() => {});
      reply({ ok: true, code: room.code, spectator: true });
      socket.emit("chat:history", await roomHistory(room.code));
      const msg = await saveRoomMessage(room, null, `${user.username} is watching the room.`);
      io.to(room.code).emit("chat:message", msg);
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
          avatarColor: user.avatarColor,
          avatarUrl: user.avatarUrl || "",
          requestedAt: Date.now(),
        });
        // Ping the host's sockets in this room so the prompt surfaces
        // immediately (the request list also rides along in room state).
        for (const sid of runtime.socketsOf(room.hostId)) {
          const hs = nsp.sockets.get(sid);
          if (hs && hs.data.roomCode === room.code) {
            hs.emit("room:join-request", { userId: user.id, username: user.username });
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
      const notifyRequester = (payload) => {
        for (const sid of runtime.socketsOf(reqId)) {
          const ts = nsp.sockets.get(sid);
          if (ts && ts.data.roomCode === room.code) ts.emit("room:join-decision", payload);
        }
      };
      if (!accept) {
        room.joinRequests.delete(reqId);
        notifyRequester({ accepted: false });
        reply({ ok: true });
        game.emitRoom(io, room);
        return;
      }
      const target = room.players.get(reqId);
      if (!target || !target.spectator) {
        room.joinRequests.delete(reqId);
        return reply({ ok: false, error: "That player is no longer watching this room." });
      }
      // Seat availability is judged at ACCEPT time: if the game filled up
      // while the request was pending, the accept fails with a clear
      // error and the request stays pending for a later retry.
      if (gameActiveCount(room) >= room.settings.maxPlayers) {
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
            error: `${target.username} is playing in another room.`,
          });
        }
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
      notifyRequester({ accepted: true });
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

    socket.on("room:update-settings", ({ settings } = {}) => {
      const room = runtime.getRoom(socket.data.roomCode);
      if (!room || room.hostId !== user.id || room.status !== "lobby") return;
      room.settings = sanitizeSettings({ ...room.settings, ...settings });
      room.isPublic = room.settings.isPublic;
      game.emitRoom(io, room);
      void persistRoomRecord(room);
    });

    // ---------- game actions (server-validated in game.js) ----------
    const inRoom = () => runtime.getRoom(socket.data.roomCode);
    socket.on("game:start", () => { const r = inRoom(); if (r) void game.startGame(io, r, user, socket); });
    socket.on("game:spin", () => { const r = inRoom(); if (r) game.requestSpin(io, r, user, socket); });
    socket.on("game:choose-type", ({ type } = {}) => { const r = inRoom(); if (r) game.chooseType(io, r, user, socket, type); });
    socket.on("game:preview-random", () => { const r = inRoom(); if (r) void game.previewRandom(io, r, user, socket); });
    socket.on("game:send-card", ({ medium } = {}) => { const r = inRoom(); if (r) game.sendCard(io, r, user, socket, medium); });
    socket.on("game:deal-custom", ({ text, medium, proofType } = {}) => {
      const r = inRoom();
      // `medium` is the answer format chosen by the sender; `proofType` is
      // accepted as a legacy alias from older clients.
      if (r) game.dealCustom(io, r, user, socket, text, medium || proofType);
    });
    socket.on("game:answer", ({ text } = {}) => { const r = inRoom(); if (r) void game.submitAnswer(io, r, user, socket, text); });
    socket.on("game:proof", (payload = {}) => { const r = inRoom(); if (r) void game.submitProof(io, r, user, socket, payload); });
    socket.on("game:review", ({ accept } = {}) => { const r = inRoom(); if (r) void game.reviewSubmission(io, r, user, socket, Boolean(accept)); });
    socket.on("game:skip", () => { const r = inRoom(); if (r) void game.skipTurn(io, r, user, socket); });
    socket.on("game:force-skip", () => {
      const r = inRoom();
      if (r && r.hostId === user.id) void game.skipTurn(io, r, user, socket, { forced: true });
    });
    socket.on("game:pause", () => { const r = inRoom(); if (r) game.setPaused(io, r, user, socket, true); });
    socket.on("game:resume", () => { const r = inRoom(); if (r) game.setPaused(io, r, user, socket, false); });
    socket.on("game:back-to-lobby", () => { const r = inRoom(); if (r) game.backToLobby(io, r, user, socket); });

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
    socket.on("friend:invite", async ({ toUserId, roomCode: code } = {}) => {
      const room = runtime.getRoom(code || socket.data.roomCode);
      if (!room || !room.players.has(user.id)) return;
      const targetId = String(toUserId || "");
      const friendship = await db.collections.friendships.findOne({
        status: "accepted", requesterId: user.id, addresseeId: targetId,
      }) || await db.collections.friendships.findOne({
        status: "accepted", requesterId: targetId, addresseeId: user.id,
      });
      if (!friendship) return;
      await notify(targetId, "room-invite", `${user.username} invited you to a room`,
        `Join room ${room.code} (${room.name})`, { roomCode: room.code });
      for (const sid of runtime.socketsOf(targetId)) {
        io.to(sid).emit("notification:new", {
          kind: "room-invite", title: `${user.username} invited you to a room`, roomCode: room.code,
        });
      }
    });

    registerChat(io, socket);

    // ---------- disconnect / reconnect grace ----------
    socket.on("disconnect", async () => {
      runtime.untrackSocket(user.id, socket.id);
      const code = socket.data.roomCode;
      if (!code) return;
      const room = runtime.getRoom(code);
      if (!room) return;
      // Presence is room-scoped: a socket in another room must not keep this
      // room's player marked connected, while another tab in this room should.
      const remainingRoomSockets = await io.in(code).fetchSockets();
      if (remainingRoomSockets.some((peer) => peer.user?.id === user.id)) return;
      const p = room.players.get(user.id);
      if (p) p.connected = false;
      game.emitRoom(io, room);
      // Lobby players who stay disconnected for 2 minutes are removed.
      setTimeout(async () => {
        const r2 = runtime.getRoom(code);
        if (!r2) return;
        const p2 = r2.players.get(user.id);
        if (!p2 || p2.connected || r2.status !== "lobby") return;
        const activeRoomSockets = await io.in(code).fetchSockets();
        if (!activeRoomSockets.some((peer) => peer.user?.id === user.id)) {
          await removePlayer(io, r2, user.id);
        }
      }, 120000);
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

module.exports = { registerSocketHandlers, sanitizeSettings, DEFAULT_SETTINGS };
