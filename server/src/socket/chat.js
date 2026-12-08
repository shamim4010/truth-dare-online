const { db } = require("../data");
const { newId, filterProfanity, makeRateLimiter } = require("../utils");
const runtime = require("./runtime");
const config = require("../config");

/**
 * Room chat + DMs over Socket.IO.
 * - rate limited (6 messages / 5s per user)
 * - basic profanity masking
 * - slash commands: /help /players /rules /score (answered privately)
 * - emoji reactions on messages, typing indicators, timestamps
 */

const typingStates = new Map(); // `${roomCode}:${userId}` -> boolean (last relayed typing state)

// Chat send limit: 6 messages per 5 s per user (shared limiter factory in
// utils.js — the room-join limiter in socket/index.js uses the same one).
const rateLimited = makeRateLimiter(6, 5000);
// DMs get their OWN bucket: a player chatting fast in a room must not have
// their private messages silently swallowed by the room-chat limit.
const dmRateLimited = makeRateLimiter(6, 5000);

function messageView(m) {
  return {
    id: m.id,
    roomCode: m.roomCode || "",
    conversationId: m.conversationId || "",
    senderId: m.senderId,
    senderName: m.senderName,
    text: m.text,
    kind: m.kind,
    reactions: m.reactions || {},
    replyToId: m.replyToId || "",
    createdAt: m.createdAt,
  };
}

async function saveRoomMessage(room, sender, text, kind = "chat", replyToId = "") {
  const msg = await db.collections.messages.create({
    _id: newId(),
    roomCode: room.code,
    conversationId: "",
    senderId: sender ? sender.id : "system",
    senderName: sender ? (sender.displayName || sender.username) : "System",
    text,
    kind,
    reactions: {},
    replyToId,
    deleted: false,
  });
  return messageView(msg);
}

async function roomHistory(code, limit = 50) {
  const msgs = await db.collections.messages.find(
    { roomCode: code },
    { sort: { createdAt: -1 }, limit }
  );
  return msgs.reverse().map(messageView);
}

function handleCommand(io, socket, room, text) {
  const cmd = text.split(/\s+/)[0].toLowerCase();
  const players = [...room.players.values()].filter((p) => !p.spectator);
  let reply = null;
  if (cmd === "/help") {
    reply = "Commands: /help — this help · /players — list players · /rules — game rules · /score — current scores";
  } else if (cmd === "/players") {
    reply = "Players: " + players.map((p) => `${p.username}${p.connected ? "" : " (offline)"}`).join(", ");
  } else if (cmd === "/rules") {
    // Copy follows the points master switch (config.pointsEnabled).
    reply = config.pointsEnabled
      ? `Rules: Spin picks a player. They choose Truth or Dare. Others deal a Random or Custom card. Truth = written answer (+5). Dare = photo proof (+5). Skip = -5 (limit ${room.settings.skipLimit}). First to ${room.settings.winScore} wins!`
      : `Rules: The host spins the bottle — its mouth picks who answers, its back picks who asks the question. The answerer chooses Truth or Dare, the questioner deals a Random or Custom card. Truth = written answer. Dare = photo, video or voice proof. The dealer accepts or rejects the answer. Skip limit ${room.settings.skipLimit}. No points — just play for fun!`;
  } else if (cmd === "/score") {
    reply = !config.pointsEnabled
      ? "Points are off in this game — it's just for fun. 🎉"
      : players.length
        ? "Scores: " + [...players].sort((a, b) => (b.score || 0) - (a.score || 0)).map((p) => `${p.username}: ${p.score || 0}`).join(" · ")
        : "No scores yet.";
  }
  if (reply) {
    socket.emit("chat:message", {
      id: newId(), roomCode: room.code, senderId: "system", senderName: "System",
      text: reply, kind: "command", reactions: {}, replyToId: "", createdAt: Date.now(),
    });
    return true;
  }
  return false;
}

function registerChat(io, socket) {
  const user = socket.user;

  // Spectators may read the room chat but never write to it.
  const isSpectator = (room) => {
    const p = room && room.players.get(user.id);
    return Boolean(p && p.spectator);
  };

  socket.on("chat:message", async ({ roomCode, text, replyToId } = {}) => {
    const room = runtime.getRoom(roomCode);
    if (!room || !room.players.has(user.id)) return;
    if (isSpectator(room)) {
      socket.emit("error:toast", { message: "Spectators can read the chat but cannot send messages." });
      return;
    }
    const raw = String(text || "").trim();
    if (!raw || raw.length > 500) return;
    if (rateLimited(user.id)) {
      socket.emit("error:toast", { message: "You are sending messages too fast." });
      return;
    }
    if (raw.startsWith("/") && handleCommand(io, socket, room, raw)) return;
    const msg = await saveRoomMessage(room, user, filterProfanity(raw), "chat", String(replyToId || ""));
    io.to(room.code).emit("chat:message", msg);
  });

  // A disconnect mid-typing would otherwise leave a stuck "typing"
  // state behind: the relayed-on flag is remembered per (room, user),
  // so the user's NEXT typing-on in that room would be swallowed as a
  // duplicate. Clear their entries and relay typing-off for any room
  // they were marked typing in.
  socket.on("disconnect", () => {
    for (const key of [...typingStates.keys()]) {
      if (!key.endsWith(`:${user.id}`)) continue;
      typingStates.delete(key);
      const roomCodeOfKey = key.slice(0, key.length - user.id.length - 1);
      io.to(roomCodeOfKey).emit("chat:typing", {
        userId: user.id, username: user.username, displayName: user.displayName || "", isTyping: false,
      });
    }
  });

  socket.on("chat:typing", ({ roomCode, isTyping } = {}) => {
    const room = runtime.getRoom(roomCode);
    if (!room || !room.players.has(user.id)) return;
    if (isSpectator(room)) return;
    // Typing state is a toggle, not a stream: clients may emit on every
    // keystroke, but the room only needs the transitions. Relay changes only.
    const key = `${room.code}:${user.id}`;
    const next = Boolean(isTyping);
    if (typingStates.get(key) === next) return;
    if (next) typingStates.set(key, true);
    else typingStates.delete(key);
    socket.to(room.code).emit("chat:typing", {
      userId: user.id, username: user.username, displayName: user.displayName || "", isTyping: next,
    });
  });

  socket.on("chat:react", async ({ roomCode, messageId, emoji } = {}) => {
    const room = runtime.getRoom(roomCode);
    if (!room || !room.players.has(user.id)) return;
    if (isSpectator(room)) return;
    const e = String(emoji || "").slice(0, 4);
    if (!e) return;
    const msg = await db.collections.messages.get(String(messageId || ""));
    if (!msg || msg.roomCode !== room.code) return;
    const reactions = { ...(msg.reactions || {}) };
    const list = new Set(reactions[e] || []);
    if (list.has(user.id)) list.delete(user.id); else list.add(user.id);
    if (list.size) reactions[e] = [...list]; else delete reactions[e];
    await db.collections.messages.update(msg.id, { reactions });
    io.to(room.code).emit("chat:reaction-update", { messageId: msg.id, reactions });
  });

  socket.on("chat:delete", async ({ roomCode, messageId } = {}) => {
    const room = runtime.getRoom(roomCode);
    if (!room || !room.players.has(user.id)) return;
    if (isSpectator(room)) return;
    const msg = await db.collections.messages.get(String(messageId || ""));
    if (!msg || msg.roomCode !== room.code) return;
    if (msg.senderId !== user.id && room.hostId !== user.id) return;
    await db.collections.messages.update(msg.id, { deleted: true, text: "" });
    io.to(room.code).emit("chat:message-deleted", { messageId: msg.id });
  });

  // ---- Direct messages ----
  socket.on("chat:dm", async ({ toUserId, text } = {}) => {
    const raw = String(text || "").trim();
    if (!raw || raw.length > 500 || !toUserId || toUserId === user.id) return;
    if (dmRateLimited(user.id)) {
      socket.emit("error:toast", { message: "You are sending messages too fast." });
      return;
    }
    const target = await db.getAccount(String(toUserId));
    if (!target) return;
    const blocked = await db.collections.blocks.findOne({ userId: target.id, blockedId: user.id });
    if (blocked) {
      socket.emit("error:toast", { message: "This user has blocked you." });
      return;
    }
    const conversationId = [user.id, target.id].sort().join(":");
    const msg = await db.collections.messages.create({
      _id: newId(),
      roomCode: "",
      conversationId,
      senderId: user.id,
      senderName: user.displayName || user.username,
      text: filterProfanity(raw),
      kind: "chat",
      reactions: {},
      replyToId: "",
      deleted: false,
    });
    const view = messageView(msg);
    socket.emit("chat:dm", view);
    for (const sid of runtime.socketsOf(target.id)) {
      io.to(sid).emit("chat:dm", view);
    }
  });
}

module.exports = { registerChat, roomHistory, saveRoomMessage, messageView };
