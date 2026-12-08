/**
 * Room settings: defaults + sanitisation for room create/update.
 * Split out of the original socket/index.js monolith (2026-12-08);
 * index.js remains the facade with the same exports. Behaviour is
 * identical — this file only groups the code.
 */

const config = require("../config");
const runtime = require("./runtime");
const game = require("./game");

const DEFAULT_SETTINGS = {
  maxPlayers: 8,
  minPlayers: 2,
  mode: "classic",
  language: "mixed",
  difficulty: "mixed",
  categories: [],
  turnTimerSec: 0,
  skipLimit: config.defaultSkipLimit,
  winScore: config.winScore,
  isPublic: true,
};

function sanitizeSettings(input = {}) {
  const s = { ...DEFAULT_SETTINGS, ...input };
  // Room size limits (user rule, 2026-12-07): minimum 2, maximum 12
  // players. Out-of-range values are clamped, matching the existing
  // sanitize-everything style of this function.
  s.maxPlayers = Math.min(runtime.HARD_MAX_PLAYERS, Math.max(runtime.MIN_PLAYERS_LIMIT, parseInt(s.maxPlayers, 10) || 8));
  s.minPlayers = Math.min(s.maxPlayers, Math.max(2, parseInt(s.minPlayers, 10) || 2));
  if (!game.MODE_CATEGORIES[s.mode] && s.mode !== "custom") s.mode = "classic";
  if (!["en", "bn", "mixed"].includes(s.language)) s.language = "mixed";
  if (!["easy", "medium", "hard", "mixed"].includes(s.difficulty)) s.difficulty = "mixed";
  s.categories = Array.isArray(s.categories)
    ? s.categories.filter((c) => game.ALL_CATEGORIES.includes(c))
    : [];
  s.turnTimerSec = Math.min(300, Math.max(0, parseInt(s.turnTimerSec, 10) || 0));
  // 0 is a legitimate skip limit ("no skips allowed") — it must not
  // fall through `|| default` just because 0 is falsy. Only a missing /
  // unparseable value gets the configured default.
  const skipLimitRaw = parseInt(s.skipLimit, 10);
  s.skipLimit = Math.min(10, Math.max(0, Number.isNaN(skipLimitRaw) ? config.defaultSkipLimit : skipLimitRaw));
  s.winScore = [25, 50, 75, 100].includes(parseInt(s.winScore, 10)) ? parseInt(s.winScore, 10) : config.winScore;
  s.isPublic = s.isPublic !== false;
  return s;
}

module.exports = { DEFAULT_SETTINGS, sanitizeSettings };
