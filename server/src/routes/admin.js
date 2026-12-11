const express = require("express");
const { z } = require("zod");
const { db } = require("../data");
const config = require("../config");
const { newId, publicUser, wrapRouter } = require("../utils");
const { requireAuth, requireAdmin, requireSuperAdmin, isSuperAdmin, isAdminUser } = require("../middleware/auth");
const runtime = require("../socket/runtime");
const appSettings = require("../services/appSettings");
const { logAdmin } = require("../services/audit");

const router = express.Router();
const C = () => db.collections;

/**
 * Permission matrix (user security order, 2026-12-11):
 *  SUPER ADMIN (only the two hard-coded owner emails): everything.
 *  ADMIN (granted isAdmin flag / ADMIN_EMAILS env): view stats, users
 *    (emails hidden), reports + resolve, ban/unban + force-logout
 *    NON-admin users, bulk ban/unban/force-logout, card CRUD, community
 *    pool moderation, live-room kick/close, view settings + system.
 *  Super-only: change settings, settings export/import, audit log,
 *    delete users (single + bulk, hard typed confirmation),
 *    grant/revoke admin, reset stats, broadcast.
 *  Nobody (not even super via panel) can ban/delete/demote/force-logout
 *    a super admin; regular admins also cannot touch other admins.
 *  No route returns password hashes, tokens, env or connection strings.
 */
router.use(requireAuth, requireAdmin);

const isOwner = (user) => isSuperAdmin(user);
const isAnyAdmin = (user) => isAdminUser(user);

async function disconnectUser(req, userId) {
  const io = req.app.get("io");
  if (!io) return;
  try {
    const [mainSockets, rtcSockets] = await Promise.all([
      io.fetchSockets(),
      io.of("/rtc").fetchSockets(),
    ]);
    for (const socket of [...mainSockets, ...rtcSockets]) {
      if (socket.data?.userId === userId || socket.user?.id === userId) socket.disconnect(true);
    }
  } catch { /* best-effort */ }
}

/** Admin-panel view of an account. Emails are super-admin-only data. */
function adminUserView(user, tier) {
  return {
    ...publicUser(user),
    email: tier === "super" && !user.isGuest ? (user.email || "") : "",
    isAdmin: isAnyAdmin(user),
    isSuperAdmin: isOwner(user),
    banned: Boolean(user.banned),
    flagged: Boolean(user.flagged),
    online: runtime.isOnline(user.id),
  };
}

/**
 * Guard for actions ON an account. Returns an error string or null.
 * Super admins are untouchable by anyone; other admins are untouchable
 * by regular admins; nobody acts on themselves through these routes.
 */
function targetGuard(req, user, { selfOk = false } = {}) {
  if (!user) return "User not found.";
  if (isOwner(user)) return "Super admin accounts are protected.";
  if (!selfOk && user.id === req.user.id) return "You cannot do this to your own account.";
  if (req.adminTier !== "super" && isAnyAdmin(user)) {
    return "Admins cannot moderate other admins.";
  }
  return null;
}

router.get("/stats", async (req, res) => {
  const [users, guests, sessions, reportsOpen, tournaments, communityTruths, communityDares] = await Promise.all([
    C().users.count({}),
    C().guests.count({}),
    C().sessions.count({}),
    C().reports.count({ status: "open" }),
    C().tournaments.count({}),
    C().communityCards.count({ kind: "truth" }),
    C().communityCards.count({ kind: "dare" }),
  ]);
  const rooms = runtime.allRooms();
  res.json({
    totalUsers: users,
    totalGuests: guests,
    totalGames: sessions,
    openReports: reportsOpen,
    totalTournaments: tournaments,
    communityPool: { truths: communityTruths, dares: communityDares, total: communityTruths + communityDares },
    onlinePlayers: runtime.userSockets.size,
    activeRooms: rooms.length,
    gamesInProgress: rooms.filter((r) => r.status === "playing").length,
    liveRooms: rooms.map((r) => runtime.publicRoomView(r)),
    adminTier: req.adminTier,
  });
});

// ---------- User Maintenance ----------
router.get("/users", async (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const filter = String(req.query.filter || "all");
  const sort = String(req.query.sort || "newest");
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const [registered, guests] = await Promise.all([
    C().users.find({}, { sort: { createdAt: -1 }, limit: 2000 }),
    C().guests.find({}, { sort: { createdAt: -1 }, limit: 2000 }),
  ]);
  let users = [...registered, ...guests];
  if (q) {
    users = users.filter((u) =>
      (u.username || "").toLowerCase().includes(q)
      || (req.adminTier === "super" && (u.email || "").toLowerCase().includes(q))
      || u.id === q);
  }
  if (filter === "registered") users = users.filter((u) => !u.isGuest);
  else if (filter === "guests") users = users.filter((u) => u.isGuest);
  else if (filter === "admins") users = users.filter((u) => isAnyAdmin(u));
  else if (filter === "banned") users = users.filter((u) => u.banned);
  else if (filter === "flagged") users = users.filter((u) => u.flagged);
  else if (filter === "online") users = users.filter((u) => runtime.isOnline(u.id));
  const by = {
    newest: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
    oldest: (a, b) => (a.createdAt || 0) - (b.createdAt || 0),
    games: (a, b) => (b.stats?.gamesPlayed || 0) - (a.stats?.gamesPlayed || 0),
    score: (a, b) => (b.stats?.totalScore || 0) - (a.stats?.totalScore || 0),
    name: (a, b) => (a.username || "").localeCompare(b.username || ""),
  };
  users.sort(by[sort] || by.newest);
  const total = users.length;
  // "Select all" support: every id matching the current search/filter
  // (across pagination) plus a summary for the bulk-action confirm.
  if (req.query.idsOnly === "1") {
    return res.json({
      ids: users.map((u) => u.id),
      guestIds: users.filter((u) => u.isGuest).map((u) => u.id),
      protectedIds: users.filter((u) => isOwner(u) || isAnyAdmin(u)).map((u) => u.id),
      total,
      summary: {
        guests: users.filter((u) => u.isGuest).length,
        registered: users.filter((u) => !u.isGuest).length,
        protected: users.filter((u) => isOwner(u) || isAnyAdmin(u)).length,
      },
    });
  }
  res.json({
    users: users.slice(offset, offset + limit).map((u) => adminUserView(u, req.adminTier)),
    total, limit, offset,
  });
});

router.get("/users/:id", async (req, res) => {
  const user = await db.getAccount(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  const [profile, reportsAgainst, reportsFiled, turns, scores, friends, blocks] = await Promise.all([
    C().profiles.findOne({ userId: user.id }),
    C().reports.count({ targetUserId: user.id }),
    C().reports.count({ reporterId: user.id }),
    C().turns.count({ playerId: user.id }),
    C().scores.count({ userId: user.id }),
    C().friendships.count({ status: "accepted" }).then(async () => {
      const [a, b] = await Promise.all([
        C().friendships.count({ requesterId: user.id, status: "accepted" }),
        C().friendships.count({ addresseeId: user.id, status: "accepted" }),
      ]);
      return a + b;
    }),
    C().blocks.count({ userId: user.id }),
  ]);
  const liveRoom = runtime.allRooms().find((r) => r.players.has(user.id));
  res.json({
    user: {
      ...adminUserView(user, req.adminTier),
      bio: user.bio || "",
      hasPassword: Boolean(user.passwordHash),
      hasGoogle: Boolean(user.googleId),
      profile: profile
        ? { displayName: profile.displayName || "", bio: profile.bio || "", badges: profile.badges || [] }
        : null,
      counts: { reportsAgainst, reportsFiled, turns, scores, friends, blocks },
      liveRoomCode: liveRoom ? liveRoom.code : null,
    },
  });
});

async function banUser(req, user) {
  await db.updateAccount(user.id, { banned: true });
  await disconnectUser(req, user.id);
}

router.post("/users/:id/ban", async (req, res) => {
  const user = await db.getAccount(req.params.id);
  const guard = targetGuard(req, user);
  if (guard) return res.status(user ? 400 : 404).json({ error: guard });
  await banUser(req, user);
  await logAdmin(req, "user.ban", user);
  res.json({ ok: true });
});

router.post("/users/:id/unban", async (req, res) => {
  const user = await db.getAccount(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  if (req.adminTier !== "super" && isAnyAdmin(user)) {
    return res.status(403).json({ error: "Admins cannot moderate other admins." });
  }
  await db.updateAccount(user.id, { banned: false });
  await logAdmin(req, "user.unban", user);
  res.json({ ok: true });
});

router.post("/users/:id/force-logout", async (req, res) => {
  const user = await db.getAccount(req.params.id);
  const guard = targetGuard(req, user);
  if (guard) return res.status(user ? 400 : 404).json({ error: guard });
  await db.updateAccount(user.id, { sessionsRevokedAt: Date.now() });
  await disconnectUser(req, user.id);
  await logAdmin(req, "user.force-logout", user);
  res.json({ ok: true });
});

router.post("/users/:id/clear-flag", async (req, res) => {
  const user = await db.getAccount(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  await db.updateAccount(user.id, { flagged: false });
  await logAdmin(req, "user.clear-flag", user);
  res.json({ ok: true });
});

// Grant / revoke admin — SUPER only. Revoking also kills sessions so
// the demoted account loses panel access immediately, everywhere.
router.post("/users/:id/admin", requireSuperAdmin, async (req, res) => {
  const grant = req.body?.isAdmin === true;
  const user = await db.getAccount(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  if (isOwner(user)) return res.status(400).json({ error: "Super admin accounts are protected." });
  if (user.isGuest) return res.status(400).json({ error: "Guests cannot be admins." });
  if (user.id === req.user.id) return res.status(400).json({ error: "You cannot change your own admin role." });
  if (!grant && config.adminEmails.includes((user.email || "").toLowerCase())) {
    return res.status(400).json({ error: "This admin comes from the server ADMIN_EMAILS list; remove the email there to revoke." });
  }
  const patch = { isAdmin: grant };
  if (!grant) patch.sessionsRevokedAt = Date.now();
  await db.updateAccount(user.id, patch);
  if (!grant) await disconnectUser(req, user.id);
  await logAdmin(req, grant ? "user.grant-admin" : "user.revoke-admin", user);
  res.json({ ok: true, isAdmin: grant });
});

/**
 * Full account cleanup shared by single + bulk delete. Reports keep
 * their stored names (history); everything else tied to the account
 * goes. Returns per-collection removed counts.
 */
async function deleteAccountData(req, user) {
  await disconnectUser(req, user.id);
  const removed = {};
  const wipe = async (name, filter) => {
    const rows = await C()[name].find(filter);
    for (const row of rows) await C()[name].remove(row.id);
    removed[name] = (removed[name] || 0) + rows.length;
  };
  await wipe("profiles", { userId: user.id });
  await wipe("friendships", { requesterId: user.id });
  await wipe("friendships", { addresseeId: user.id });
  await wipe("blocks", { userId: user.id });
  await wipe("blocks", { blockedId: user.id });
  await wipe("notifications", { userId: user.id });
  await wipe("passwordResetTokens", { userId: user.id });
  await wipe("userAchievements", { userId: user.id });
  await wipe("scores", { userId: user.id });
  await wipe("participants", { userId: user.id });
  if (user.isGuest) await C().guests.remove(user.id);
  else await C().users.remove(user.id);
  return removed;
}

// Delete user — SUPER only, typed username confirmation, admins and
// super admins protected. Reports keep their stored names (history).
router.delete("/users/:id", requireSuperAdmin, async (req, res) => {
  const user = await db.getAccount(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  if (isOwner(user)) return res.status(400).json({ error: "Super admin accounts are protected." });
  if (isAnyAdmin(user)) return res.status(400).json({ error: "Revoke admin first, then delete." });
  if (user.id === req.user.id) return res.status(400).json({ error: "You cannot delete your own account." });
  if (String(req.body?.confirmUsername || "") !== user.username) {
    return res.status(400).json({ error: "Type the exact username to confirm deletion." });
  }
  const removed = await deleteAccountData(req, user);
  await logAdmin(req, "user.delete", user, { removed });
  res.json({ ok: true, removed });
});

// Bulk delete users — SUPER only, hard confirmation: the client must
// send confirmPhrase exactly "DELETE <count>" for the deduped id list
// (the UI modal makes the owner type it). Super admins, admins and
// the caller are ALWAYS skipped server-side and reported back.
const BULK_DELETE_MAX = 1000;
router.post("/users/bulk-delete", requireSuperAdmin, async (req, res) => {
  const ids = [...new Set(
    (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter(Boolean)
  )];
  if (!ids.length) return res.status(400).json({ error: "Select at least one user." });
  if (ids.length > BULK_DELETE_MAX) {
    return res.status(400).json({
      error: `Too many users at once (max ${BULK_DELETE_MAX}). Narrow the filter and delete in batches.`,
    });
  }
  if (String(req.body?.confirmPhrase || "") !== `DELETE ${ids.length}`) {
    return res.status(400).json({
      error: `Confirmation mismatch. Type DELETE ${ids.length} to confirm.`,
    });
  }
  const results = [];
  let guests = 0;
  let registered = 0;
  for (const id of ids) {
    const user = await db.getAccount(id);
    if (!user) { results.push({ id, ok: false, error: "not found" }); continue; }
    if (isOwner(user)) { results.push({ id, ok: false, error: "super admin protected" }); continue; }
    if (isAnyAdmin(user)) { results.push({ id, ok: false, error: "admin protected" }); continue; }
    if (user.id === req.user.id) { results.push({ id, ok: false, error: "own account" }); continue; }
    await deleteAccountData(req, user);
    if (user.isGuest) guests += 1; else registered += 1;
    results.push({ id, ok: true, username: user.username, isGuest: Boolean(user.isGuest) });
  }
  const deleted = results.filter((r) => r.ok);
  await logAdmin(req, "user.bulk-delete", {}, {
    requested: ids.length,
    deleted: deleted.length,
    skipped: ids.length - deleted.length,
    guests, registered,
    ids: deleted.map((r) => r.id),
  });
  res.json({
    ok: true,
    requested: ids.length,
    deleted: deleted.length,
    skipped: ids.length - deleted.length,
    guests, registered,
    results,
  });
});

// Reset stats — SUPER only (destructive to stored progress).
router.post("/users/:id/reset-stats", requireSuperAdmin, async (req, res) => {
  const user = await db.getAccount(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  if (isOwner(user)) return res.status(400).json({ error: "Super admin accounts are protected." });
  const stats = {
    gamesPlayed: 0, gamesWon: 0, truthsAnswered: 0, daresCompleted: 0,
    skipsUsed: 0, totalScore: 0, xp: 0, level: 1, winStreak: 0,
    bestStreak: 0, coins: 0,
  };
  await db.updateAccount(user.id, { stats });
  await logAdmin(req, "user.reset-stats", user);
  res.json({ ok: true });
});

// Bulk ban / unban / force-logout with per-id guard results.
router.post("/users/bulk", async (req, res) => {
  const action = String(req.body?.action || "");
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 100).map(String) : [];
  if (!["ban", "unban", "force-logout"].includes(action) || !ids.length) {
    return res.status(400).json({ error: "Pick an action and at least one user." });
  }
  const results = [];
  for (const id of ids) {
    const user = await db.getAccount(id);
    if (!user) { results.push({ id, ok: false, error: "not found" }); continue; }
    if (action === "unban") {
      if (req.adminTier !== "super" && isAnyAdmin(user)) {
        results.push({ id, ok: false, error: "admin protected" }); continue;
      }
      await db.updateAccount(id, { banned: false });
      results.push({ id, ok: true });
      continue;
    }
    const guard = targetGuard(req, user);
    if (guard) { results.push({ id, ok: false, error: guard }); continue; }
    if (action === "ban") await banUser(req, user);
    else {
      await db.updateAccount(id, { sessionsRevokedAt: Date.now() });
      await disconnectUser(req, id);
    }
    results.push({ id, ok: true });
  }
  await logAdmin(req, `user.bulk-${action}`, {}, {
    count: ids.length, done: results.filter((r) => r.ok).length,
  });
  res.json({ ok: true, results });
});

// ---------- Live room control ----------
router.post("/rooms/:code/close", async (req, res) => {
  const room = runtime.getRoom(req.params.code);
  if (!room) return res.status(404).json({ error: "Room not found." });
  const { closeRoom } = require("../socket/roomLifecycle");
  await closeRoom(req.app.get("io"), room, "admin");
  await logAdmin(req, "room.close", { id: room.code, name: room.name });
  res.json({ ok: true });
});

router.post("/rooms/:code/kick", async (req, res) => {
  const room = runtime.getRoom(req.params.code);
  if (!room) return res.status(404).json({ error: "Room not found." });
  const targetId = String(req.body?.userId || "");
  const target = room.players.get(targetId);
  if (!target) return res.status(404).json({ error: "Player not in this room." });
  const targetAccount = await db.getAccount(targetId);
  if (targetAccount && isOwner(targetAccount)) {
    return res.status(400).json({ error: "Super admin accounts are protected." });
  }
  if (req.adminTier !== "super" && targetAccount && isAnyAdmin(targetAccount)) {
    return res.status(403).json({ error: "Admins cannot moderate other admins." });
  }
  const io = req.app.get("io");
  for (const sid of runtime.socketsOf(targetId)) {
    const s = io.sockets.sockets.get(sid);
    if (s && s.data.roomCode === room.code) {
      s.emit("room:kicked", { code: room.code });
      s.leave(room.code);
      s.data.roomCode = null;
    }
  }
  const { removePlayer } = require("../socket/roomLifecycle");
  await removePlayer(io, room, targetId, { explicit: true });
  await logAdmin(req, "room.kick", { id: targetId, name: target.username }, { roomCode: room.code });
  res.json({ ok: true });
});

// Broadcast to every connected player — SUPER only.
router.post("/broadcast", requireSuperAdmin, async (req, res) => {
  const message = String(req.body?.message || "").trim().slice(0, 300);
  if (!message) return res.status(400).json({ error: "Write a message first." });
  const io = req.app.get("io");
  if (io) io.emit("admin:broadcast", { message, at: Date.now() });
  await logAdmin(req, "broadcast", {}, { message });
  res.json({ ok: true, online: runtime.userSockets.size });
});

// ---------- Community pool moderation ----------
router.get("/community-cards", async (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const filter = {};
  if (["truth", "dare"].includes(req.query.kind)) filter.kind = req.query.kind;
  if (req.query.active === "true") filter.active = true;
  if (req.query.active === "false") filter.active = false;
  let items = await C().communityCards.find(filter, { sort: { createdAt: -1 }, limit: 500 });
  if (q) {
    items = items.filter((c) =>
      (c.textEn || "").toLowerCase().includes(q) || (c.textBn || "").toLowerCase().includes(q));
  }
  res.json({ items: items.slice(0, 200), total: items.length });
});

router.patch("/community-cards/:id", async (req, res) => {
  const item = await C().communityCards.get(req.params.id);
  if (!item) return res.status(404).json({ error: "Not found." });
  if (typeof req.body?.active !== "boolean") return res.status(400).json({ error: "active must be true or false." });
  const updated = await C().communityCards.update(item.id, { active: req.body.active });
  await logAdmin(req, req.body.active ? "community.enable" : "community.disable",
    { id: item.id, name: (item.textEn || "").slice(0, 60) });
  res.json({ item: updated });
});

router.delete("/community-cards/:id", async (req, res) => {
  const item = await C().communityCards.get(req.params.id);
  if (!item) return res.status(404).json({ error: "Not found." });
  await C().communityCards.remove(item.id);
  await logAdmin(req, "community.delete", { id: item.id, name: (item.textEn || "").slice(0, 60) });
  res.json({ ok: true });
});

// Bulk enable/disable curated cards by category.
router.post("/cards/bulk", async (req, res) => {
  const kind = req.body?.kind === "dare" ? "dareChallenges" : "truthQuestions";
  const category = String(req.body?.category || "");
  const active = req.body?.active === true;
  if (!category) return res.status(400).json({ error: "Pick a category." });
  const items = await C()[kind].find({ category });
  for (const item of items) {
    if (item.active !== active) await C()[kind].update(item.id, { active });
  }
  await logAdmin(req, active ? "cards.bulk-enable" : "cards.bulk-disable", {},
    { kind, category, count: items.length });
  res.json({ ok: true, count: items.length });
});

// ---- Question / challenge management ----
const cardSchema = z.object({
  textEn: z.string().min(3).max(300),
  textBn: z.string().max(300).optional().default(""),
  category: z.string().min(2).max(30),
  difficulty: z.enum(["easy", "medium", "hard"]).default("easy"),
  proofType: z.enum(["photo", "video", "voice"]).optional().default("photo"),
});

function cardRoutes(kind) {
  const coll = () => (kind === "truth" ? C().truthQuestions : C().dareChallenges);
  const r = express.Router();
  r.get("/", async (req, res) => {
    const filter = {};
    if (req.query.category) filter.category = String(req.query.category);
    const items = await coll().find(filter, { sort: { createdAt: -1 }, limit: 200 });
    res.json({ items });
  });
  r.post("/", async (req, res) => {
    const parsed = cardSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const item = await coll().create({ _id: newId(), ...parsed.data, adult: false, active: true });
    await logAdmin(req, `card.${kind}.create`, { id: item.id, name: parsed.data.textEn.slice(0, 60) });
    res.status(201).json({ item });
  });
  r.patch("/:id", async (req, res) => {
    const item = await coll().get(req.params.id);
    if (!item) return res.status(404).json({ error: "Not found." });
    const patch = {};
    if (typeof req.body.active === "boolean") patch.active = req.body.active;
    if (typeof req.body.textEn === "string") patch.textEn = req.body.textEn.slice(0, 300);
    if (typeof req.body.textBn === "string") patch.textBn = req.body.textBn.slice(0, 300);
    if (["photo", "video", "voice"].includes(req.body.proofType)) patch.proofType = req.body.proofType;
    const updated = await coll().update(item.id, patch);
    await logAdmin(req, `card.${kind}.update`, { id: item.id, name: (item.textEn || "").slice(0, 60) }, patch);
    res.json({ item: updated });
  });
  r.delete("/:id", async (req, res) => {
    const item = await coll().get(req.params.id);
    await coll().remove(req.params.id);
    await logAdmin(req, `card.${kind}.delete`,
      { id: req.params.id, name: item ? (item.textEn || "").slice(0, 60) : "" });
    res.json({ ok: true });
  });
  return r;
}

router.use("/questions", cardRoutes("truth"));
router.use("/challenges", cardRoutes("dare"));

// ---- Reports ----
// Filters: status, reason, q (reporter/reported username), sort
// newest|oldest, limit/offset. Response carries a stats header
// (open count, filed today, top reasons, per-status counts) computed
// over the whole collection, plus total for pagination.
router.get("/reports", async (req, res) => {
  const status = ["open", "reviewed", "actioned", "dismissed"].includes(req.query.status)
    ? String(req.query.status) : "";
  const reason = String(req.query.reason || "").trim();
  const q = String(req.query.q || "").trim().toLowerCase();
  const oldest = req.query.sort === "oldest";
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);

  const all = await C().reports.find({}, { sort: { createdAt: -1 }, limit: 5000 });
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const byStatus = { open: 0, reviewed: 0, actioned: 0, dismissed: 0 };
  const reasonCounts = {};
  let today = 0;
  for (const r of all) {
    if (byStatus[r.status] !== undefined) byStatus[r.status] += 1;
    if (r.reason) reasonCounts[r.reason] = (reasonCounts[r.reason] || 0) + 1;
    if ((r.createdAt || 0) >= dayStart.getTime()) today += 1;
  }
  const stats = {
    open: byStatus.open,
    today,
    total: all.length,
    byStatus,
    topReasons: Object.entries(reasonCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([r, count]) => ({ reason: r, count })),
  };

  let filtered = all;
  if (status) filtered = filtered.filter((r) => r.status === status);
  if (reason) filtered = filtered.filter((r) => r.reason === reason);
  if (q) {
    filtered = filtered.filter((r) =>
      (r.reporterName || "").toLowerCase().includes(q)
      || (r.targetName || "").toLowerCase().includes(q));
  }
  if (oldest) filtered = [...filtered].reverse();
  const total = filtered.length;
  const pageRows = filtered.slice(offset, offset + limit);
  const out = [];
  for (const r of pageRows) {
    const reporter = r.reporterName ? null : await db.getAccount(r.reporterId);
    const target = !r.targetName && r.targetUserId ? await db.getAccount(r.targetUserId) : null;
    const dealer = !r.dealerName && r.dealerId ? await db.getAccount(r.dealerId) : null;
    out.push({
      ...r,
      reporterName: r.reporterName || (reporter ? reporter.username : ""),
      targetName: r.targetName || (target ? target.username : ""),
      dealerName: r.dealerName || (dealer ? dealer.username : ""),
    });
  }
  res.json({ reports: out, total, limit, offset, stats });
});

router.post("/reports/:id/resolve", async (req, res) => {
  const report = await C().reports.get(req.params.id);
  if (!report) return res.status(404).json({ error: "Report not found." });
  const status = ["reviewed", "actioned", "dismissed"].includes(req.body?.status)
    ? req.body.status
    : "reviewed";
  await C().reports.update(report.id, { status });
  await logAdmin(req, "report.resolve", { id: report.id, name: report.targetName || "" }, { status });
  res.json({ ok: true });
});

// Bulk resolve selected reports (admin tier, same as single resolve).
router.post("/reports/bulk-resolve", async (req, res) => {
  const status = ["reviewed", "actioned", "dismissed"].includes(req.body?.status)
    ? req.body.status : "";
  const ids = [...new Set(
    (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter(Boolean)
  )];
  if (!status || !ids.length) {
    return res.status(400).json({ error: "Pick a status and at least one report." });
  }
  if (ids.length > 500) {
    return res.status(400).json({ error: "Too many reports at once (max 500)." });
  }
  const results = [];
  for (const id of ids) {
    const report = await C().reports.get(id);
    if (!report) { results.push({ id, ok: false, error: "not found" }); continue; }
    await C().reports.update(report.id, { status });
    results.push({ id, ok: true });
  }
  const done = results.filter((r) => r.ok).length;
  await logAdmin(req, "report.bulk-resolve", {}, { status, requested: ids.length, done });
  res.json({ ok: true, status, requested: ids.length, done, results });
});

router.get("/announcements", async (req, res) => {
  const items = await C().notifications.find(
    { kind: "announcement" }, { sort: { createdAt: -1 }, limit: 20 }
  );
  res.json({ announcements: items });
});

// ---- Advanced settings ----
// Viewing is admin-tier; CHANGING is super-only (maintenance,
// registration and security knobs live here).
router.get("/settings", async (req, res) => {
  await appSettings.loadSettings();
  res.json({
    settings: { ...appSettings.getSettings() },
    defaults: appSettings.DEFAULTS,
    adminTier: req.adminTier,
  });
});

router.put("/settings", requireSuperAdmin, async (req, res) => {
  const before = { ...appSettings.getSettings() };
  const result = await appSettings.updateSettings(req.body?.settings ?? req.body);
  if (!result.ok) return res.status(400).json({ error: result.error });
  const changed = Object.keys(result.settings)
    .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(result.settings[k]));
  await logAdmin(req, "settings.update", {}, { changed });
  res.json({ ok: true, settings: result.settings });
});

// Settings export/import — SUPER only (bulk config data).
router.get("/settings/export", requireSuperAdmin, async (req, res) => {
  await appSettings.loadSettings();
  await logAdmin(req, "settings.export", {});
  res.json({
    exportedAt: new Date().toISOString(),
    settings: { ...appSettings.getSettings() },
  });
});

router.post("/settings/import", requireSuperAdmin, async (req, res) => {
  const result = await appSettings.updateSettings(req.body?.settings ?? req.body);
  if (!result.ok) return res.status(400).json({ error: result.error });
  await logAdmin(req, "settings.import", {});
  res.json({ ok: true, settings: result.settings });
});

// ---- System + audit log ----
router.get("/system", async (req, res) => {
  const names = Object.keys(db.collections);
  const counts = {};
  await Promise.all(names.map(async (name) => {
    counts[name] = await db.collections[name].count({});
  }));
  const mem = process.memoryUsage();
  res.json({
    uptimeSec: Math.floor(process.uptime()),
    nodeVersion: process.version,
    dataLayer: db.mode,
    memoryMb: {
      rss: Math.round(mem.rss / 1048576),
      heapUsed: Math.round(mem.heapUsed / 1048576),
    },
    onlinePlayers: runtime.userSockets.size,
    activeRooms: runtime.allRooms().length,
    jwtExpiresIn: config.jwtExpiresIn,
    pointsEnabled: config.pointsEnabled,
    counts,
    adminTier: req.adminTier,
  });
});

// Audit log — SUPER only.
router.get("/audit-log", requireSuperAdmin, async (req, res) => {
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const items = await C().adminAuditLogs.find({}, { sort: { createdAt: -1 }, limit });
  res.json({ items });
});

wrapRouter(router);

module.exports = router;
