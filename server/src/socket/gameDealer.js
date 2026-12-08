/**
 * Game engine — bottle geometry and dealer selection: who answers
 * (the bottle's mouth) and who deals (its back), plus dealer handover.
 * Split out of the original game.js monolith (2026-12-08) — the
 * game.js facade re-exports the full public API, so no consumer
 * changed. Behaviour is identical; this file only groups the code.
 */

const { rotationPlayers, feed, emitRoom } = require("./gameCore");

// ---------------- bottle geometry: who answers, who asks ----------------

/**
 * Seats sit evenly around the bottle in room order (the exact order the
 * clients render them): seat i faces direction i * (360 / n) degrees,
 * measured clockwise from the top. The bottle's MOUTH lands on the
 * answerer; its BACK (the mouth direction + 180°) selects the DEALER —
 * the one player who may deal this turn's card (user rule, 2026-12-07),
 * replacing the old "any other player may deal" behaviour.
 */
function seatAngleDeg(index, count) {
  return (index * 360) / count;
}

function angularDistanceDeg(a, b) {
  const d = Math.abs(((a - b) % 360 + 360) % 360);
  return Math.min(d, 360 - d);
}

/** Clockwise offset of angle `a` measured from angle `from` (0..360). */
function clockwiseOffsetDeg(from, a) {
  return (((a - from) % 360) + 360) % 360;
}

/**
 * The seat the bottle's BACK points at: the seat nearest the direction
 * opposite the answerer's seat. Exact ties happen for every odd seat
 * count (the back direction falls exactly halfway between two seats);
 * the tie breaks toward the direction of spin travel — seats are laid
 * out clockwise and the bottle spins clockwise, so the tied seat at the
 * larger angle (the next seat clockwise from the back direction) wins.
 * Equivalent closed form: (answererIdx + floor((n + 1) / 2)) % n.
 */
function dealerSeatIndex(seatCount, answererIdx) {
  if (seatCount < 2 || answererIdx < 0 || answererIdx >= seatCount) return -1;
  const back = (seatAngleDeg(answererIdx, seatCount) + 180) % 360;
  let best = -1;
  let bestDist = Infinity;
  let bestOffset = Infinity;
  for (let i = 0; i < seatCount; i++) {
    if (i === answererIdx) continue;
    const ang = seatAngleDeg(i, seatCount);
    const dist = angularDistanceDeg(ang, back);
    const off = clockwiseOffsetDeg(back, ang);
    if (dist < bestDist - 1e-9 || (Math.abs(dist - bestDist) <= 1e-9 && off < bestOffset)) {
      best = i;
      bestDist = dist;
      bestOffset = off;
    }
  }
  return best;
}

/**
 * The non-answerer seats ordered by how well they match the bottle's
 * back direction (nearest first, ties toward spin travel). The dealer
 * is the first CONNECTED player in this order; if nobody else is
 * connected, the geometric pick deals anyway (their reconnect restores
 * the turn, and the host force-skip remains the escape hatch — the same
 * situation as before this rule, when every other player was offline).
 */
function dealerCandidates(seats, answererId) {
  const answererIdx = seats.findIndex((p) => p.userId === answererId);
  if (answererIdx < 0 || seats.length < 2) return [];
  const n = seats.length;
  const back = (seatAngleDeg(answererIdx, n) + 180) % 360;
  return seats
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.userId !== answererId)
    .sort((a, b) => {
      const da = angularDistanceDeg(seatAngleDeg(a.i, n), back);
      const db = angularDistanceDeg(seatAngleDeg(b.i, n), back);
      if (Math.abs(da - db) > 1e-9) return da - db;
      return clockwiseOffsetDeg(back, seatAngleDeg(a.i, n)) -
        clockwiseOffsetDeg(back, seatAngleDeg(b.i, n));
    })
    .map(({ p }) => p);
}

function selectDealerId(room, seats, answererId) {
  const ordered = dealerCandidates(seats, answererId);
  const connected = ordered.find((p) => p.connected);
  if (connected) return connected.userId;
  if (ordered.length) return ordered[0].userId;
  // Degenerate: the answerer is the only seated player. The host deals
  // if they are someone else; otherwise there is no dealer this turn
  // (dealerId stays null and nobody can deal — the answerer's own skip
  // or the host force-skip still resolves the turn).
  if (room.hostId && room.hostId !== answererId && room.players.has(room.hostId)) {
    return room.hostId;
  }
  return null;
}

/** True while `userId` can still deal this turn (seated, active, online). */
function dealerStillEligible(room, userId) {
  if (!userId) return false;
  const p = room.players.get(userId);
  return Boolean(p) && !p.spectator && !p.waiting && p.connected;
}

/**
 * Re-pick the dealer when the selected one can no longer deal (left the
 * room, disconnected into the reconnect grace, or was seated out)
 * BEFORE the card is dealt. Runs only in the spinning / chooseType /
 * dealing window: once a card exists, the dealer is recorded on it and
 * the review fallback (dealer, else host) already covers their absence.
 * Never deadlocks — the replacement comes from the same bottle-back
 * ordering used at spin time, applied to the current seat layout.
 */
async function onDealerGone(io, room) {
  const g = room.game;
  if (!g || room.status !== "playing") return;
  if (!["spinning", "chooseType", "dealing"].includes(g.phase)) return;
  if (dealerStillEligible(room, g.dealerId)) return;
  const answererId = g.currentPlayerId || g.spinTargetId;
  const answerer = answererId ? room.players.get(answererId) : null;
  if (!answerer || answerer.spectator) return; // answerer gone: that path resolves the turn
  const next = selectDealerId(room, rotationPlayers(room), answererId);
  if (next === g.dealerId) return;
  g.dealerId = next;
  // A stale private preview held by the old dealer is meaningless now.
  if (g.phase === "dealing" && g.previews) g.previews.clear();
  const dealer = next ? room.players.get(next) : null;
  if (dealer && g.phase !== "spinning") {
    void feed(io, room, `❓ ${dealer.username} will deal this turn's card.`);
  }
  emitRoom(io, room);
}

module.exports = {
  seatAngleDeg, angularDistanceDeg, clockwiseOffsetDeg, dealerSeatIndex,
  dealerCandidates, selectDealerId, dealerStillEligible, onDealerGone,
};
