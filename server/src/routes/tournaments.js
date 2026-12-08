const express = require("express");
const { z } = require("zod");
const { db } = require("../data");
const { newId, publicUser, wrapRouter } = require("../utils");
const { requireAuth } = require("../middleware/auth");
const { notify } = require("../services/progression");

/**
 * Tournaments — Phase 2 module (basics implemented):
 * create, list, join/leave, lobby view with participants and a simple
 * seeded bracket preview. Running tournament matches reuses regular rooms;
 * automated bracket progression is scheduled for a later phase.
 */
const router = express.Router();
const C = () => db.collections;

const createSchema = z.object({
  name: z.string().min(3).max(80),
  mode: z.string().max(20).optional().default("classic"),
  maxPlayers: z.number().int().min(4).max(64).optional().default(8),
  startsAt: z.number().optional().default(0),
});

async function tournamentView(t) {
  const parts = await C().participants.find({ tournamentId: t.id }, { sort: { seed: 1 } });
  const players = [];
  for (const p of parts) {
    const u = await db.getAccount(p.userId);
    if (u) players.push({ participant: p, user: publicUser(u) });
  }
  const host = await db.getAccount(t.hostId);
  return { ...t, players, hostName: host ? host.username : "" };
}

router.get("/", async (req, res) => {
  const items = await C().tournaments.find({}, { sort: { createdAt: -1 }, limit: 50 });
  const out = [];
  for (const t of items) out.push(await tournamentView(t));
  res.json({ tournaments: out });
});

router.get("/:id", async (req, res) => {
  const t = await C().tournaments.get(req.params.id);
  if (!t) return res.status(404).json({ error: "Tournament not found." });
  res.json({ tournament: await tournamentView(t) });
});

router.post("/", requireAuth, async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const t = await C().tournaments.create({
    _id: newId(), hostId: req.user.id, status: "registration", winnerId: "", ...parsed.data,
  });
  await C().participants.create({
    _id: newId(), tournamentId: t.id, userId: req.user.id, seed: 1, wins: 0, eliminated: false,
  });
  res.status(201).json({ tournament: await tournamentView(t) });
});

router.post("/:id/join", requireAuth, async (req, res) => {
  const t = await C().tournaments.get(req.params.id);
  if (!t) return res.status(404).json({ error: "Tournament not found." });
  if (t.status !== "registration") return res.status(400).json({ error: "Registration is closed." });
  const existing = await C().participants.findOne({ tournamentId: t.id, userId: req.user.id });
  if (existing) return res.status(409).json({ error: "Already registered." });
  const count = await C().participants.count({ tournamentId: t.id });
  if (count >= t.maxPlayers) return res.status(400).json({ error: "Tournament is full." });
  await C().participants.create({
    _id: newId(), tournamentId: t.id, userId: req.user.id, seed: count + 1, wins: 0, eliminated: false,
  });
  await notify(t.hostId, "tournament", `${req.user.username} joined your tournament`, t.name, { tournamentId: t.id });
  res.json({ tournament: await tournamentView(t) });
});

router.post("/:id/leave", requireAuth, async (req, res) => {
  const t = await C().tournaments.get(req.params.id);
  if (!t) return res.status(404).json({ error: "Tournament not found." });
  const existing = await C().participants.findOne({ tournamentId: t.id, userId: req.user.id });
  if (existing) await C().participants.remove(existing.id);
  res.json({ ok: true });
});

router.post("/:id/start", requireAuth, async (req, res) => {
  const t = await C().tournaments.get(req.params.id);
  if (!t) return res.status(404).json({ error: "Tournament not found." });
  if (t.hostId !== req.user.id) return res.status(403).json({ error: "Only the host can start." });
  const count = await C().participants.count({ tournamentId: t.id });
  if (count < 4) return res.status(400).json({ error: "Need at least 4 participants." });
  await C().tournaments.update(t.id, { status: "running" });
  res.json({ tournament: await tournamentView(await C().tournaments.get(t.id)) });
});

// Express 4: forward async rejections to the error middleware instead of
// hanging the request (see wrapRouter in ../utils).
wrapRouter(router);

module.exports = router;
