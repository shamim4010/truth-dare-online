/**
 * Admin audit log: every admin mutation records who did what to whom.
 * Best-effort — a logging failure must never fail the action itself.
 */
const { db } = require("../data");
const { newId } = require("../utils");

async function logAdmin(req, action, target = {}, details = {}) {
  try {
    await db.collections.adminAuditLogs.create({
      _id: newId(),
      adminId: req.user ? req.user.id : "",
      adminName: req.user ? (req.user.displayName || req.user.username || "") : "",
      action,
      targetId: target.id || "",
      targetName: target.username || target.name || "",
      details,
    });
  } catch (err) {
    console.error("[audit] log failed:", err.message);
  }
}

module.exports = { logAdmin };
