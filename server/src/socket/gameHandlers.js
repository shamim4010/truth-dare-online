/**
 * Game socket handlers: server-validated game actions, reactions,
 * friend invites, and the disconnect / reconnect-grace hook.
 * Split out of the original socket/index.js monolith (2026-12-08);
 * index.js remains the facade with the same exports. Behaviour is
 * identical — this file only groups the code.
 */

const { db } = require("../data");
const { ackFn } = require("../utils");
const runtime = require("./runtime");
const game = require("./game");
const { notify } = require("../services/progression");
const { guardGameCall } = require("./shield");
const { unbindRoomSocket, hasLiveRoomSocket } = require("./presence");
const { scheduleOfflineTransition } = require("./roomLifecycle");

function registerGameHandlers(io, socket, user) {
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
      const reply = ackFn(ack);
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
}

module.exports = { registerGameHandlers };
