const crypto = require("crypto");
const config = require("../config");
const { db } = require("../data");
const { newId } = require("../utils");
const { sendPasswordResetEmail } = require("./mailer");

/**
 * Email password-reset flow (registered accounts only — guests have no
 * email and no password).
 *
 * Token discipline:
 *  - the raw token is 32 random bytes, hex-encoded, and exists ONLY in
 *    the emailed link; the database stores its SHA-256 hash;
 *  - a token lives for config.passwordResetTtlMs (30 minutes);
 *  - requesting a reset deletes every previous token of the user, so at
 *    most one live link exists at any time;
 *  - a successful reset deletes ALL of the user's tokens (single-use),
 *    and stamps user.passwordChangedAt — userFromToken rejects JWTs
 *    issued before that instant, so every existing session is signed
 *    out by a completed reset. (The in-settings change-password path
 *    deliberately does NOT stamp it: that user proved knowledge of the
 *    current password, and their sessions stay valid, as before.)
 */

function hashToken(raw) {
  return crypto.createHash("sha256").update(String(raw)).digest("hex");
}

async function deleteAllForUser(userId) {
  const rows = await db.collections.passwordResetTokens.find({ userId });
  for (const row of rows) {
    await db.collections.passwordResetTokens.remove(row.id);
  }
}

/**
 * Issue a fresh reset token for `user` and email the link. Any previous
 * tokens are invalidated first.
 *
 * Delivery is deliberately NOT awaited: the HTTP response must never
 * wait on an SMTP round-trip (a cold server plus a slow first Gmail
 * connection once held /forgot-password open for 90+ seconds, which
 * looked like a dead button on the client). The mailer never throws
 * and logs its own failures; the extra .catch is belt-and-braces so a
 * delivery problem can never surface as an unhandled rejection either.
 * Resolves as soon as the token is stored and the send is queued.
 */
async function requestPasswordReset(user) {
  await deleteAllForUser(user.id);
  const raw = crypto.randomBytes(32).toString("hex");
  await db.collections.passwordResetTokens.create({
    _id: newId(),
    userId: user.id,
    tokenHash: hashToken(raw),
    expiresAt: Date.now() + config.passwordResetTtlMs,
  });
  const base = config.clientUrls[0] || "http://localhost:3000";
  const resetUrl = `${base}/reset-password?token=${raw}`;
  void Promise.resolve(sendPasswordResetEmail(user, resetUrl)).catch((err) => {
    console.error(`[mailer] Unexpected reset-mail failure for ${user.email}:`, err && err.message);
  });
  return { queued: true };
}

/**
 * Validate a raw token from the reset link. Returns the token row when
 * it exists and has not expired; expired rows are deleted on sight.
 * Returns null for unknown / malformed / expired tokens alike — the
 * caller answers all of them with one generic "invalid or expired".
 */
async function findValidResetToken(raw) {
  if (!raw || typeof raw !== "string" || !/^[a-f0-9]{64}$/.test(raw)) return null;
  const row = await db.collections.passwordResetTokens.findOne({ tokenHash: hashToken(raw) });
  if (!row) return null;
  if (row.expiresAt <= Date.now()) {
    await db.collections.passwordResetTokens.remove(row.id);
    return null;
  }
  return row;
}

/** Consume every reset token of the user (after a successful reset). */
async function consumeResetTokens(userId) {
  await deleteAllForUser(userId);
}

module.exports = { requestPasswordReset, findValidResetToken, consumeResetTokens, hashToken };
