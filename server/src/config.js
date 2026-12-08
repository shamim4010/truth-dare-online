require("dotenv").config();

const nodeEnv = process.env.NODE_ENV || "development";
const clientUrls = (process.env.CLIENT_URL || (nodeEnv === "production" ? "" : "http://localhost:3000"))
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const jwtSecret = process.env.JWT_SECRET || (nodeEnv === "production" ? "" : "dev-secret-change-me");
const mongoUri = process.env.MONGODB_URI || "";

// Fail fast instead of silently starting an insecure or ephemeral production server.
if (nodeEnv === "production") {
  const problems = [];
  if (!mongoUri) problems.push("MONGODB_URI is required in production.");
  if (jwtSecret.length < 32) problems.push("JWT_SECRET must contain at least 32 characters in production.");
  if (!clientUrls.length) problems.push("CLIENT_URL must contain at least one trusted frontend origin in production.");
  if (problems.length) {
    throw new Error(`[config] Invalid production configuration: ${problems.join(" ")}`);
  }
}

const config = {
  port: parseInt(process.env.PORT || "4000", 10),
  nodeEnv,
  mongoUri,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  adminEmails: (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  clientUrls,
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    callbackUrl: process.env.GOOGLE_CALLBACK_URL || "http://localhost:4000/api/auth/google/callback",
  },
  redisUrl: process.env.REDIS_URL || "",
  useRedisAdapter: process.env.USE_REDIS_ADAPTER === "true",
  winScore: parseInt(process.env.WIN_SCORE || "50", 10),
  // Points / leaderboard system master switch. OFF by default (user's
  // order 2026-12-07 — temporary): no points are awarded or deducted, no
  // game ends by reaching winScore, no winner is declared, and no XP /
  // coins / win stats accrue. All stored data and fields stay in place,
  // so setting POINTS_ENABLED=true in the environment (plus flipping
  // POINTS_ENABLED in src/lib/features.js on the client) restores the
  // full V3 scoring system with no migration.
  pointsEnabled: String(process.env.POINTS_ENABLED || "").toLowerCase() === "true",
  defaultSkipLimit: parseInt(process.env.DEFAULT_SKIP_LIMIT || "3", 10),
  // Socket presence tuning (socket/index.js): how long a dropped player's
  // seat is held for a reconnect, and how long the last-socket-gone signal
  // is debounced before the player is treated as offline.
  reconnectGraceMs: parseInt(process.env.RECONNECT_GRACE_MS || "", 10) || 3 * 60 * 1000,
  presenceOfflineDebounceMs: parseInt(process.env.PRESENCE_OFFLINE_DEBOUNCE_MS || "", 10) || 3000,
};

config.googleEnabled = Boolean(config.google.clientId && config.google.clientSecret);
module.exports = config;
