/**
 * Room socket handlers: create / join / leave / close / watch /
 * join-requests / ready / kick / host transfer / settings / sync.
 * Split out of the original socket/index.js monolith (2026-12-08);
 * index.js remains the facade with the same exports. Behaviour is
 * identical — this file only groups the code.
 */

const bcrypt = require("bcryptjs");
const { db } = require("../data");
const { newId, roomCode, filterProfanity, ackFn } = require("../utils");
const runtime = require("./runtime");
const game = require("./game");
const { roomHistory, saveRoomMessage } = require("./chat");
const {
  bindRoomSocket, unbindRoomSocket, hasLiveRoomSocket, cancelSeatRelease,
  cancelOfflineTransition,
} = require("./presence");
const { sanitizeSettings } = require("./roomSettings");
const appSettings = require("../services/appSettings");
const config = require("../config");

// Includes the hard-coded super-admin owner emails (middleware/auth).
const { isAdminUser } = require("../middleware/auth");
const {
  addPlayer, persistRoomRecord, closeRoom, removePlayer, gameActiveCount,
  detachSocketFromPreviousRoom, detachUserFromOtherRooms,
  applyReconnectState, roomJoinRateLimited,
} = require("./roomLifecycle");

const roomCreatesInFlight = new Set(); // userIds with a room:create between its guard check and the record write

function registerRoomHandlers(io, nsp, socket, user) {
    // ---------- rooms ----------
    socket.on("room:create", async ({ name, password, settings } = {}, ack) => {
      const reply = ackFn(ack);
      // Same per-user limiter as room:join / room:watch: without it a
      // create -> close -> create loop could spam room records and burn
      // bcrypt CPU on password hashes, unbounded.
      if (roomJoinRateLimited(user.id)) {
        return reply({ ok: false, error: "Too many room create attempts. Please wait a minute." });
      }
      // Admin advanced settings: maintenance mode blocks new rooms
      // (admins exempt so they can test), disabled modes are rejected
      // with a clear error instead of silently becoming classic.
      const adv = appSettings.getSettings();
      if (adv.maintenanceMode && !isAdminUser(user)) {
        return reply({
          ok: false,
          errorCode: "maintenance",
          error: adv.maintenanceMessage || "The game is under maintenance. Please try again later.",
        });
      }
      if (settings && appSettings.isModeDisabled(settings.mode)) {
        return reply({
          ok: false,
          errorCode: "mode-disabled",
          error: "This game mode is currently disabled by the admin.",
        });
      }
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
      if (appSettings.getSettings().roomNameUnique && runtime.activeRoomWithName(roomName)) {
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
      if (appSettings.getSettings().roomNameUnique && runtime.activeRoomWithName(roomName)) {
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
      const reply = ackFn(ack);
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
      // A FINISHED room is closed to new seats: the game is over and
      // the record only lingers so the players inside can read the
      // summary (seated players re-attach above; members resync via
      // room:sync). Nobody new seats into it — not even a spectator
      // already inside asking for a seat. (Finished rooms used to fall
      // through this whole flow and seat joiners onto the summary.)
      if (room.status === "finished") {
        return reply({ ok: false, errorCode: "game-ended", error: "This game has ended." });
      }
      // The capacity check covers the lobby state (finished rooms are
      // rejected above, and the "playing" state has its own full
      // handling below — join request / spectator fallback — so it
      // stays excluded here).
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
      const reply = ackFn(ack);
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
      const reply = ackFn(ack);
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
      // Admin setting: spectating can be switched off entirely
      // (existing spectators/players re-attaching are unaffected).
      if (!appSettings.getSettings().spectatorEnabled && !room.players.get(user.id)) {
        return reply({ ok: false, errorCode: "spectator-disabled", error: "Spectating is currently disabled by the admin." });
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
      if (!existing && room.status === "finished") {
        // The game is over: the room only lingers for the summary of
        // the people already inside (existing members re-attach above
        // and via room:sync). No NEW spectators on a finished game.
        return reply({ ok: false, errorCode: "game-ended", error: "This game has ended." });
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
      const reply = ackFn(ack);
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
      if (room.status === "finished") {
        return reply({ ok: false, errorCode: "game-ended", error: "This game has ended." });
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
      const reply = ackFn(ack);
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
      // The game may have ENDED while the request sat pending: a
      // finished room takes no new seats, whichever way the seat was
      // requested.
      if (room.status === "finished") {
        return reply({ ok: false, errorCode: "game-ended", error: "This game has ended." });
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
      const reply = ackFn(ack);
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
      if (settings && settings.mode && settings.mode !== room.settings.mode
        && appSettings.isModeDisabled(settings.mode)) {
        return reply({
          ok: false,
          errorCode: "mode-disabled",
          error: "This game mode is currently disabled by the admin.",
        });
      }
      let newName = room.name;
      if (typeof name === "string") {
        const requested = filterProfanity(name.trim()).slice(0, 60);
        if (requested) {
          const clash = appSettings.getSettings().roomNameUnique ? runtime.activeRoomWithName(requested) : null;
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
      const reply = ackFn(ack);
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
}

module.exports = { registerRoomHandlers };
