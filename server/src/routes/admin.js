const express = require("express");
const { z } = require("zod");
const { db } = require("../data");
const config = require("../config");
const { newId, publicUser, wrapRouter } = require("../utils");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const runtime = require("../socket/runtime");

const router = express.Router();
const C = () => db.collections;

router.use(requireAuth, requireAdmin);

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
    // Community-fed random pool size (custom cards captured from public rooms).
    communityPool: { truths: communityTruths, dares: communityDares, total: communityTruths + communityDares },
    onlinePlayers: runtime.userSockets.size,
    activeRooms: rooms.length,
    gamesInProgress: rooms.filter((r) => r.status === "playing").length,
    liveRooms: rooms.map((r) => runtime.publicRoomView(r)),
  });
});

router.get("/users", async (req, res) => {
  // Registered accounts (`users`) and guest accounts (`guests`) in one list.
  const [registered, guests] = await Promise.all([
    C().users.find({}, { sort: { createdAt: -1 }, limit: 100 }),
    C().guests.find({}, { sort: { createdAt: -1 }, limit: 100 }),
  ]);
  const users = [...registered, ...guests]
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 100);
  res.json({ users: users.map((user) => ({
    ...publicUser(user),
    email: user.isGuest ? "" : user.email,
    isAdmin: Boolean(user.isAdmin),
    banned: Boolean(user.banned),
  })) });
});

router.post("/users/:id/ban", async (req, res) => {
  const user = await db.getAccount(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  // "Admin" means the same here as in requireAdmin: the isAdmin flag OR an
  // email on the ADMIN_EMAILS list. Previously only the flag was checked,
  // so an email-listed admin (flag unset) could be banned — and banned
  // accounts are rejected at token verification, locking that admin out.
  if (user.isAdmin || config.adminEmails.includes((user.email || "").toLowerCase())) {
    return res.status(400).json({ error: "Cannot ban an admin." });
  }
  await db.updateAccount(user.id, { banned: true });
  // Immediately revoke active realtime connections as well as blocking future
  // HTTP/Socket.IO authentication attempts.
  const io = req.app.get("io");
  if (io) {
    const [mainSockets, rtcSockets] = await Promise.all([
      io.fetchSockets(),
      io.of("/rtc").fetchSockets(),
    ]);
    for (const socket of [...mainSockets, ...rtcSockets]) {
      if (socket.data?.userId === user.id || socket.user?.id === user.id) socket.disconnect(true);
    }
  }
  res.json({ ok: true });
});

router.post("/users/:id/unban", async (req, res) => {
  const user = await db.getAccount(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  await db.updateAccount(user.id, { banned: false });
  res.json({ ok: true });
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
    res.json({ item: updated });
  });
  r.delete("/:id", async (req, res) => {
    await coll().remove(req.params.id);
    res.json({ ok: true });
  });
  return r;
}

router.use("/questions", cardRoutes("truth"));
router.use("/challenges", cardRoutes("dare"));

// ---- Reports ----
router.get("/reports", async (req, res) => {
  const filter = req.query.status ? { status: String(req.query.status) } : {};
  const reports = await C().reports.find(filter, { sort: { createdAt: -1 }, limit: 100 });
  const out = [];
  for (const r of reports) {
    const reporter = await db.getAccount(r.reporterId);
    const target = r.targetUserId ? await db.getAccount(r.targetUserId) : null;
    const dealer = r.dealerId ? await db.getAccount(r.dealerId) : null;
    out.push({
      ...r,
      // Stored names (captured at report time) win; account lookups are
      // the fallback for older records.
      reporterName: r.reporterName || (reporter ? reporter.username : ""),
      targetName: r.targetName || (target ? target.username : ""),
      dealerName: r.dealerName || (dealer ? dealer.username : ""),
    });
  }
  res.json({ reports: out });
});

router.post("/reports/:id/resolve", async (req, res) => {
  const report = await C().reports.get(req.params.id);
  if (!report) return res.status(404).json({ error: "Report not found." });
  const status = ["reviewed", "actioned", "dismissed"].includes(req.body?.status)
    ? req.body.status
    : "reviewed";
  await C().reports.update(report.id, { status });
  res.json({ ok: true });
});

// ---- Announcements (stored as notifications to all users is expensive;
// announcements are kept as a simple in-DB record list) ----
router.get("/announcements", async (req, res) => {
  const items = await C().notifications.find(
    { kind: "announcement" }, { sort: { createdAt: -1 }, limit: 20 }
  );
  res.json({ announcements: items });
});

// Express 4: forward async rejections to the error middleware instead of
// hanging the request (see wrapRouter in ../utils). Recursion in
// wrapRouter also covers the mounted /questions and /challenges
// sub-routers created by cardRoutes().
wrapRouter(router);

module.exports = router;
