const express = require("express");
const { z } = require("zod");
const { db } = require("../data");
const { newId, publicUser, privateUser, wrapRouter } = require("../utils");
const { requireAuth } = require("../middleware/auth");
const runtime = require("../socket/runtime");
const { notify } = require("../services/progression");
const { maybeAutoFlag } = require("../services/moderation");

const router = express.Router();
const C = () => db.collections;

// ---------- profile ----------
router.get("/me/profile", requireAuth, async (req, res) => {
  const profile = await C().profiles.findOne({ userId: req.user.id });
  const achievements = await C().userAchievements.find({ userId: req.user.id }, { sort: { unlockedAt: -1 } });
  const defs = await C().achievementDefs.find({});
  const defMap = Object.fromEntries(defs.map((d) => [d.key, d]));
  res.json({
    user: privateUser(req.user),
    profile,
    achievements: achievements.map((a) => ({ ...a, def: defMap[a.achievementKey] || null })),
    online: runtime.isOnline(req.user.id),
  });
});

// Profile photos are stored the same way dare proofs already travel: a
// client-resized base64 data URL kept on the account. Accept either that
// (bounded, image types only) or a plain http(s) image URL up to 500 chars;
// "" clears the photo back to the initial avatar.
const avatarUrlSchema = z.string().max(700000).refine(
  (v) =>
    v === "" ||
    (/^https?:\/\/\S+$/i.test(v) && v.length <= 500) ||
    /^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(v),
  { message: "Profile photo must be an uploaded image (PNG, JPG or WebP) or an image URL." }
);

// Bios are plain text: strip markup and control characters, collapse
// whitespace runs, and cap at 160 characters (the Profile model limit).
const bioSchema = z.string().max(160).transform((v) =>
  v.replace(/<[^>]*>/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()
);

router.patch("/me/profile", requireAuth, async (req, res) => {
  const schema = z.object({
    bio: bioSchema.optional(),
    avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    avatarUrl: avatarUrlSchema.optional(),
    displayName: z.string().trim().min(1).max(40).optional(),
    settings: z.object({
      notifications: z.boolean().optional(),
      sound: z.boolean().optional(),
      language: z.enum(["en", "bn", "mixed"]).optional(),
    }).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const { displayName, settings, bio, ...userPatch } = parsed.data;
  // The bio lives on the account (public profiles read it from there) and is
  // mirrored onto the Profile doc, which owns the profile-page fields.
  if (bio !== undefined) userPatch.bio = bio;
  if (Object.keys(userPatch).length) {
    await db.updateAccount(req.user.id, userPatch);
  }
  let profile = await C().profiles.findOne({ userId: req.user.id });
  if (!profile && (displayName !== undefined || settings !== undefined || bio !== undefined)) {
    // Legacy accounts predate the Profile doc — create it on first edit.
    profile = await C().profiles.create({
      _id: newId(), userId: req.user.id, displayName: req.user.username, avatarUrl: "",
      bio: "", bannerColor: "#151522", badges: [],
      settings: { notifications: true, sound: true, language: "en" },
    });
  }
  if (profile) {
    const patch = {};
    if (displayName !== undefined) patch.displayName = displayName;
    if (bio !== undefined) patch.bio = bio;
    if (settings) patch.settings = { ...(profile.settings || {}), ...settings };
    if (Object.keys(patch).length) {
      await C().profiles.update(profile.id, patch);
      profile = { ...profile, ...patch };
    }
  }
  const user = await db.getAccount(req.user.id);
  res.json({
    user: { ...privateUser(user), displayName: profile?.displayName || user.username },
    profile,
  });
});

router.get("/profile/:username", async (req, res) => {
  const user = await db.findAccountByUsernameLower(String(req.params.username).toLowerCase());
  if (!user) return res.status(404).json({ error: "User not found." });
  const achievements = await C().userAchievements.find({ userId: user.id }, { sort: { unlockedAt: -1 } });
  const profile = await C().profiles.findOne({ userId: user.id });
  res.json({
    user: publicUser({ ...user, displayName: profile?.displayName || user.displayName }),
    achievements,
    online: runtime.isOnline(user.id),
  });
});

// ---------- game history ----------
router.get("/me/history", requireAuth, async (req, res) => {
  const sessions = await C().sessions.find(
    { playerIds: { $in: [req.user.id] } },
    { sort: { startedAt: -1 }, limit: 30 }
  );
  const out = [];
  for (const s of sessions) {
    const myScore = await C().scores.findOne({ sessionId: s.id, userId: req.user.id });
    const winner = s.winnerId ? await db.getAccount(s.winnerId) : null;
    out.push({
      sessionId: s.id, roomCode: s.roomCode, mode: s.mode, status: s.status,
      startedAt: s.startedAt, endedAt: s.endedAt, playerCount: (s.playerIds || []).length,
      myScore: myScore ? myScore.score : 0, won: myScore ? myScore.won : false,
      winnerName: winner ? winner.username : "",
    });
  }
  res.json({ history: out });
});

router.get("/me/notifications", requireAuth, async (req, res) => {
  const items = await C().notifications.find(
    { userId: req.user.id }, { sort: { createdAt: -1 }, limit: 30 }
  );
  res.json({ notifications: items });
});

router.post("/me/notifications/read", requireAuth, async (req, res) => {
  const items = await C().notifications.find({ userId: req.user.id, read: false });
  for (const n of items) await C().notifications.update(n.id, { read: true });
  res.json({ ok: true, marked: items.length });
});

// ---------- friends ----------
router.get("/friends", requireAuth, async (req, res) => {
  const rels = await C().friendships.find({
    status: "accepted", requesterId: req.user.id,
  });
  const rels2 = await C().friendships.find({
    status: "accepted", addresseeId: req.user.id,
  });
  const ids = new Set();
  for (const r of [...rels, ...rels2]) {
    ids.add(r.requesterId === req.user.id ? r.addresseeId : r.requesterId);
  }
  const friends = [];
  for (const id of ids) {
    const u = await db.getAccount(id);
    if (u) friends.push({ ...publicUser(u), online: runtime.isOnline(u.id) });
  }
  const incoming = await C().friendships.find({ status: "pending", addresseeId: req.user.id });
  const incomingDetailed = [];
  for (const r of incoming) {
    const u = await db.getAccount(r.requesterId);
    if (u) incomingDetailed.push({ requestId: r.id, user: publicUser(u), createdAt: r.createdAt });
  }
  const outgoing = await C().friendships.find({ status: "pending", requesterId: req.user.id });
  res.json({ friends, incoming: incomingDetailed, outgoing });
});

router.post("/friends/request", requireAuth, async (req, res) => {
  const username = String(req.body?.username || "").trim();
  if (!username) return res.status(400).json({ error: "Username is required." });
  const target = await db.findAccountByUsernameLower(username.toLowerCase());
  if (!target) return res.status(404).json({ error: "User not found." });
  if (target.id === req.user.id) return res.status(400).json({ error: "You cannot add yourself." });
  const blocked = await C().blocks.findOne({ userId: target.id, blockedId: req.user.id });
  if (blocked) return res.status(403).json({ error: "This user has blocked you." });
  const existing =
    (await C().friendships.findOne({ requesterId: req.user.id, addresseeId: target.id })) ||
    (await C().friendships.findOne({ requesterId: target.id, addresseeId: req.user.id }));
  if (existing) {
    if (existing.status === "accepted") return res.status(409).json({ error: "Already friends." });
    if (existing.status === "pending") return res.status(409).json({ error: "Friend request already pending." });
    await C().friendships.update(existing.id, { status: "pending", requesterId: req.user.id, addresseeId: target.id });
    return res.json({ ok: true });
  }
  await C().friendships.create({
    _id: newId(), requesterId: req.user.id, addresseeId: target.id, status: "pending",
  });
  await notify(target.id, "friend-request", `${req.user.username} sent you a friend request`, "", { fromUserId: req.user.id });
  res.status(201).json({ ok: true });
});

router.post("/friends/respond", requireAuth, async (req, res) => {
  const { requestId, accept } = req.body || {};
  const rel = await C().friendships.get(String(requestId || ""));
  if (!rel || rel.addresseeId !== req.user.id || rel.status !== "pending") {
    return res.status(404).json({ error: "Request not found." });
  }
  await C().friendships.update(rel.id, { status: accept ? "accepted" : "rejected" });
  if (accept) {
    await notify(rel.requesterId, "friend-accepted", `${req.user.username} accepted your friend request`, "", {});
  }
  res.json({ ok: true });
});

router.post("/friends/remove", requireAuth, async (req, res) => {
  const userId = String(req.body?.userId || "");
  const rel =
    (await C().friendships.findOne({ requesterId: req.user.id, addresseeId: userId, status: "accepted" })) ||
    (await C().friendships.findOne({ requesterId: userId, addresseeId: req.user.id, status: "accepted" }));
  if (rel) await C().friendships.remove(rel.id);
  res.json({ ok: true });
});

// ---------- recent players ----------
router.get("/me/recent-players", requireAuth, async (req, res) => {
  const sessions = await C().sessions.find(
    { playerIds: { $in: [req.user.id] } }, { sort: { startedAt: -1 }, limit: 10 }
  );
  const ids = new Set();
  for (const s of sessions) for (const id of s.playerIds || []) if (id !== req.user.id) ids.add(id);
  const players = [];
  for (const id of [...ids].slice(0, 20)) {
    const u = await db.getAccount(id);
    if (u) players.push({ ...publicUser(u), online: runtime.isOnline(u.id) });
  }
  res.json({ players });
});

// ---------- report & block ----------
router.post("/report", requireAuth, async (req, res) => {
  const targetUserId = String(req.body?.targetUserId || "");
  const reason = String(req.body?.reason || "").trim().slice(0, 500);
  const roomCode = String(req.body?.roomCode || "").slice(0, 10);
  if (!reason) return res.status(400).json({ error: "Please describe the issue." });
  if (targetUserId && targetUserId === req.user.id) {
    return res.status(400).json({ error: "You cannot report yourself." });
  }
  const report = await C().reports.create({
    _id: newId(), reporterId: req.user.id, targetUserId, roomCode, reason, status: "open",
  });
  if (targetUserId) void maybeAutoFlag(targetUserId);
  res.status(201).json({ ok: true, reportId: report.id });
});

router.post("/block", requireAuth, async (req, res) => {
  const userId = String(req.body?.userId || "");
  if (!userId || userId === req.user.id) return res.status(400).json({ error: "Invalid user." });
  const target = await db.getAccount(userId);
  if (!target) return res.status(404).json({ error: "User not found." });
  const existing = await C().blocks.findOne({ userId: req.user.id, blockedId: userId });
  if (!existing) await C().blocks.create({ _id: newId(), userId: req.user.id, blockedId: userId });
  res.json({ ok: true });
});

router.post("/unblock", requireAuth, async (req, res) => {
  const userId = String(req.body?.userId || "");
  const existing = await C().blocks.findOne({ userId: req.user.id, blockedId: userId });
  if (existing) await C().blocks.remove(existing.id);
  res.json({ ok: true });
});

router.get("/me/blocks", requireAuth, async (req, res) => {
  const blocks = await C().blocks.find({ userId: req.user.id });
  const out = [];
  for (const b of blocks) {
    const u = await db.getAccount(b.blockedId);
    if (u) out.push(publicUser(u));
  }
  res.json({ blocked: out });
});

// ---------- DM history ----------
router.get("/me/conversations", requireAuth, async (req, res) => {
  const msgs = await C().messages.find(
    { conversationId: { $exists: true } },
    { sort: { createdAt: -1 }, limit: 500 }
  );
  const mine = msgs.filter((m) => m.conversationId && m.conversationId.split(":").includes(req.user.id));
  const seen = new Map();
  for (const m of mine) {
    if (!seen.has(m.conversationId)) seen.set(m.conversationId, m);
  }
  const out = [];
  for (const [conversationId, last] of seen.entries()) {
    const otherId = conversationId.split(":").find((x) => x !== req.user.id);
    const other = otherId ? await db.getAccount(otherId) : null;
    if (other) out.push({ conversationId, user: publicUser(other), lastMessage: last });
  }
  res.json({ conversations: out });
});

router.get("/me/conversations/:userId/messages", requireAuth, async (req, res) => {
  const otherId = String(req.params.userId);
  const conversationId = [req.user.id, otherId].sort().join(":");
  const msgs = await C().messages.find({ conversationId }, { sort: { createdAt: 1 }, limit: 100 });
  res.json({ messages: msgs });
});

// ---------- leaderboard ----------
// Registered users and guests both earn scores, so the board merges the top
// of the `users` and `guests` collections.
router.get("/leaderboard", async (req, res) => {
  const [registered, guests] = await Promise.all([
    C().users.find({ banned: false }, { sort: { "stats.totalScore": -1 }, limit: 50 }),
    C().guests.find({ banned: false }, { sort: { "stats.totalScore": -1 }, limit: 50 }),
  ]);
  const merged = [...registered, ...guests]
    .sort((a, b) => (b.stats?.totalScore || 0) - (a.stats?.totalScore || 0))
    .slice(0, 50);
  // Attach custom display names (stored on Profile docs) in one batch read.
  const profiles = merged.length
    ? await C().profiles.find({ userId: { $in: merged.map((u) => u.id) } })
    : [];
  const nameById = Object.fromEntries(profiles.map((p) => [p.userId, p.displayName]));
  res.json({
    leaderboard: merged
      .filter((u) => (u.stats?.totalScore || 0) > 0 || (u.stats?.gamesPlayed || 0) > 0)
      .map((u, i) => ({
        rank: i + 1,
        user: publicUser({ ...u, displayName: nameById[u.id] || u.displayName }),
        online: runtime.isOnline(u.id),
      })),
  });
});

// Express 4: forward async rejections to the error middleware instead of
// hanging the request (see wrapRouter in ../utils).
wrapRouter(router);

module.exports = router;
