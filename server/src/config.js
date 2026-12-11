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
  // SUPER ADMIN tier (user security order, 2026-12-11): only these two
  // owner accounts. Hard-coded on purpose — no env var, panel action or
  // granted admin can add/remove a super admin, demote/ban/delete/
  // force-logout one, or reach super-only routes (settings changes,
  // export, audit log, user deletion, admin grant/revoke).
  ownerEmails: ["shamimislam401017@gmail.com", "shamim.bd.pc@gmail.com"],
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
  // Outgoing mail (password-reset emails). All real transports speak
  // HTTPS because Render (and many PaaS hosts) BLOCK outbound SMTP
  // ports (25/465/587), where the plain SMTP path can never connect.
  // Priority: (1) the Gmail API — the owner's chosen production path,
  // used when GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and
  // GMAIL_REFRESH_TOKEN are all set; (2) the Brevo HTTPS API
  // (BREVO_API_KEY); (3) provider-agnostic SMTP via nodemailer (fine on
  // hosts that allow outbound SMTP). When none is configured, no real
  // mail can be sent: in development the mailer logs the message
  // (including the reset link) to the server console instead; in
  // production the forgot-password endpoint fails soft (logs + the
  // usual generic response, no crash).
  gmail: {
    clientId: process.env.GMAIL_CLIENT_ID || "",
    clientSecret: process.env.GMAIL_CLIENT_SECRET || "",
    refreshToken: process.env.GMAIL_REFRESH_TOKEN || "",
    // The authorised Gmail account mail is sent from. Defaults to
    // MAIL_FROM || SMTP_USER in the mailer when unset.
    sender: process.env.GMAIL_SENDER || "",
    // Overridable mainly so tests can point at local stub servers.
    tokenUrl: process.env.GMAIL_TOKEN_URL || "https://oauth2.googleapis.com/token",
    apiUrl: process.env.GMAIL_API_URL || "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
  },
  brevo: {
    apiKey: process.env.BREVO_API_KEY || "",
    // Overridable mainly so tests can point at a local stub server.
    apiUrl: process.env.BREVO_API_URL || "https://api.brevo.com/v3/smtp/email",
  },
  smtp: {
    host: process.env.SMTP_HOST || "",
    port: parseInt(process.env.SMTP_PORT || "587", 10),
    // Implicit TLS (port 465 style). STARTTLS on 587 stays secure=false.
    secure: String(process.env.SMTP_SECURE || "").toLowerCase() === "true",
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    from: process.env.MAIL_FROM || "",
  },
  // Password-reset token lifetime (single-use, hashed at rest — see
  // services/passwordReset.js).
  passwordResetTtlMs: 30 * 60 * 1000,
};

config.mailEnabled = Boolean(config.smtp.host);
config.gmailEnabled = Boolean(
  config.gmail.clientId && config.gmail.clientSecret && config.gmail.refreshToken
);

config.googleEnabled = Boolean(config.google.clientId && config.google.clientSecret);
module.exports = config;
