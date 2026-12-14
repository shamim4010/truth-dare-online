/**
 * Socket.IO wiring (facade). The implementation lives in sibling
 * modules, split by responsibility (2026-12-08):
 *   presence.js      live-socket presence sets + debounce timers
 *   roomSettings.js  room settings defaults + sanitisation
 *   roomLifecycle.js reconnect grace, player/room add-remove-close
 *   shield.js        per-socket crash shield + game-call guard
 *   roomHandlers.js  room:* event handlers
 *   gameHandlers.js  game:* handlers, reactions, invites, disconnect
 * This file keeps the public entry points (registerSocketHandlers and
 * the settings exports other modules import) and the WebRTC
 * signaling namespace.
 */
const { db } = require("../data");
const { ackFn } = require("../utils");
const runtime = require("./runtime");
const { registerChat } = require("./chat");
const { shieldSocketHandlers } = require("./shield");
const { registerRoomHandlers } = require("./roomHandlers");
const { registerGameHandlers } = require("./gameHandlers");
const { socketMaintenanceGate } = require("../middleware/maintenance");
const { sanitizeSettings, DEFAULT_SETTINGS } = require("./roomSettings");
const { RECONNECT_GRACE_MS, startStaleRoomSweeper } = require("./roomLifecycle");

function registerSocketHandlers(io) {
  startStaleRoomSweeper(io);
  const nsp = io.of("/");
  nsp.on("connection", (socket) => {
    shieldSocketHandlers(socket, "main");
    socket.use(socketMaintenanceGate(socket));
    const user = socket.user;
    runtime.trackSocket(user.id, socket.id);
    db.updateAccount(user.id, { lastSeenAt: Date.now() }).catch(() => {});
    socket.emit("presence:online", { userIds: [...runtime.userSockets.keys()] });

    registerRoomHandlers(io, nsp, socket, user);
    registerGameHandlers(io, socket, user);
    registerChat(io, socket);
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
    socket.use(socketMaintenanceGate(socket));
    socket.on("rtc:join", ({ roomCode } = {}, ack) => {
      const reply = ackFn(ack);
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
      const reply = ackFn(ack);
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
