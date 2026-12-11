/**
 * Game engine — safety reports: reportable-card registry plus the
 * card and player report handlers.
 * Split out of the original game.js monolith (2026-12-08) — the
 * game.js facade re-exports the full public API, so no consumer
 * changed. Behaviour is identical; this file only groups the code.
 */

const { db } = require("../data");
const { newId, ackFn } = require("../utils");
const { fail } = require("./gameCore");
const { maybeAutoFlag } = require("../services/moderation");

// ---------------- reports (safety): cards & players ----------------

/**
 * Preset report reasons (client sends one of these keys; no free text).
 * Behaviour-focused since reports became REPORT PLAYER (2026-12-08): the
 * in-card report and the direct player report share this one list. Older
 * records carry the retired keys ("abusive", "minor-safety", "spam") —
 * the admin panel keeps labels for those so history still renders.
 */
const REPORT_REASONS = ["bad-behaviour", "abusive-language", "chat-abuse", "cheating", "other"];

/**
 * Register the just-dealt card as reportable: a snapshot (text, type,
 * source, difficulty, twist, dealer, target — names included, so the
 * admin record stays complete even if someone leaves) under a fresh
 * reportKey that travels to clients in the room view. Only the last few
 * cards stay reportable ("current/recent card"), and each keeps its own
 * reporter set so the one-report-per-user-per-card rule survives turns.
 */
function registerReportable(room) {
  const g = room.game;
  if (!g || !g.card) return;
  if (!g.cardReports) g.cardReports = new Map();
  const key = newId();
  g.card.reportKey = key;
  const dealer = room.players.get(g.card.dealtById);
  const target = room.players.get(g.currentPlayerId);
  g.cardReports.set(key, {
    reporters: new Set(),
    snapshot: {
      text: g.card.text,
      type: g.card.type,
      source: g.card.source,
      difficulty: g.card.difficulty || "",
      category: g.card.category || "",
      twist: Boolean(g.card.twist),
      dealerId: g.card.dealtById,
      dealerName: dealer ? dealer.username : "",
      targetId: g.currentPlayerId,
      targetName: target ? target.username : "",
    },
  });
  while (g.cardReports.size > 5) {
    g.cardReports.delete(g.cardReports.keys().next().value);
  }
}

/**
 * Report the dealt card (answer stage / review board). Any room member
 * except the dealer may report; one report per user per card, enforced
 * here. The Report record carries the full context the admin panel
 * shows: the card itself, who dealt it, who had to answer it, who
 * reported it, and a snapshot of the room's configuration.
 */
async function reportCard(io, room, user, socket, payload = {}, ack) {
  const reply = ackFn(ack);
  const g = room.game;
  if (!g || !g.cardReports) {
    fail(socket, "There is no card to report.");
    return reply({ ok: false, error: "no-card" });
  }
  const entry = g.cardReports.get(String(payload.reportKey || ""));
  if (!entry) {
    fail(socket, "That card can no longer be reported.");
    return reply({ ok: false, error: "stale-card" });
  }
  const me = room.players.get(user.id);
  if (!me) {
    fail(socket, "You are not in this room.");
    return reply({ ok: false, error: "not-in-room" });
  }
  if (me.spectator) {
    fail(socket, "Spectators cannot report.");
    return reply({ ok: false, error: "spectator" });
  }
  const snap = entry.snapshot;
  if (snap.dealerId === user.id) {
    fail(socket, "You cannot report your own card.");
    return reply({ ok: false, error: "own-card" });
  }
  if (entry.reporters.has(user.id)) {
    fail(socket, "You already reported this card.");
    return reply({ ok: false, error: "duplicate" });
  }
  const reason = REPORT_REASONS.includes(payload.reason) ? payload.reason : "other";
  entry.reporters.add(user.id);
  try {
    await db.collections.reports.create({
      _id: newId(),
      kind: "card",
      reporterId: user.id,
      reporterName: me.username,
      targetUserId: snap.targetId,
      targetName: snap.targetName,
      dealerId: snap.dealerId,
      dealerName: snap.dealerName,
      roomCode: room.code,
      reason,
      status: "open",
      cardText: snap.text,
      cardType: snap.type,
      cardSource: snap.source,
      cardDifficulty: snap.difficulty,
      cardCategory: snap.category,
      cardTwist: snap.twist,
      roomMode: room.settings.mode,
      roomLanguage: room.settings.language,
      roomType: room.isPublic ? "public" : "private",
      roomWinScore: room.settings.winScore,
      roomMaxPlayers: room.settings.maxPlayers,
    });
  } catch {
    entry.reporters.delete(user.id);
    fail(socket, "Could not save the report. Please try again.");
    return reply({ ok: false, error: "save-failed" });
  }
  void maybeAutoFlag(snap.targetId);
  socket.emit("game:report-done", { reportKey: String(payload.reportKey || "") });
  return reply({ ok: true });
}

/**
 * Report a PLAYER directly (players panel, any time — not tied to a
 * card). Any SEATED player may report any other seated player in the
 * room; spectators cannot report and cannot be reported, self-reports
 * are rejected, and each reporter→target pair is limited to one report
 * per game (the pair set lives on the room and startGame clears it).
 * The Report record (kind "user") carries the reported player, the
 * reporter, the preset reason and a snapshot of the room's
 * configuration — the same fields the admin panel shows for card
 * reports, minus the card context.
 */
async function reportPlayer(io, room, user, socket, payload = {}, ack) {
  const reply = ackFn(ack);
  const me = room.players.get(user.id);
  if (!me || me.spectator) {
    fail(socket, "Only players in the room can report.");
    return reply({ ok: false, error: "not-a-player" });
  }
  const targetId = String(payload.targetId || "");
  if (targetId === user.id) {
    fail(socket, "You cannot report yourself.");
    return reply({ ok: false, error: "self-report" });
  }
  const target = room.players.get(targetId);
  if (!target || target.spectator) {
    fail(socket, "That player is not in this room.");
    return reply({ ok: false, error: "no-target" });
  }
  if (!room.playerReportPairs) room.playerReportPairs = new Set();
  const pair = `${user.id}->${targetId}`;
  if (room.playerReportPairs.has(pair)) {
    fail(socket, "You already reported this player.");
    return reply({ ok: false, error: "duplicate" });
  }
  const reason = REPORT_REASONS.includes(payload.reason) ? payload.reason : "other";
  room.playerReportPairs.add(pair);
  try {
    await db.collections.reports.create({
      _id: newId(),
      kind: "user",
      reporterId: user.id,
      reporterName: me.username,
      targetUserId: targetId,
      targetName: target.username,
      roomCode: room.code,
      reason,
      status: "open",
      roomMode: room.settings.mode,
      roomLanguage: room.settings.language,
      roomType: room.isPublic ? "public" : "private",
      roomMaxPlayers: room.settings.maxPlayers,
    });
  } catch {
    room.playerReportPairs.delete(pair);
    fail(socket, "Could not save the report. Please try again.");
    return reply({ ok: false, error: "save-failed" });
  }
  void maybeAutoFlag(targetId);
  socket.emit("game:report-done", { targetId });
  return reply({ ok: true });
}

module.exports = { REPORT_REASONS, registerReportable, reportCard, reportPlayer };
