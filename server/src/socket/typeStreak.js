/**
 * Consecutive Truth/Dare streak limits (host room setting).
 * Limit 0 (or missing/invalid) = unlimited, preserving old behaviour.
 * A choice counts once, when the answerer picks the type: redo/vote-fail
 * keeps the same card type without a new choice, so it never double
 * counts; skip/timeout after choosing still counts as having taken it.
 */
function limitFor(settings, type) {
  const raw = type === "truth" ? settings?.maxConsecutiveTruth : settings?.maxConsecutiveDare;
  const n = parseInt(raw, 10);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 0;
}

function isBlocked(player, settings, type) {
  const limit = limitFor(settings, type);
  return limit > 0 && player?.typeStreakType === type && (player.typeStreakCount || 0) >= limit;
}

function recordChoice(player, type) {
  if (player.typeStreakType === type) player.typeStreakCount = (player.typeStreakCount || 0) + 1;
  else { player.typeStreakType = type; player.typeStreakCount = 1; }
}

function resetStreak(player) {
  player.typeStreakType = null;
  player.typeStreakCount = 0;
}

module.exports = { limitFor, isBlocked, recordChoice, resetStreak };
