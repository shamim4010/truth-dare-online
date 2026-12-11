/**
 * Report-threshold auto-flag (admin setting autoFlagReportThreshold,
 * 0 = off, the default). When a new open report pushes a user's open
 * report count to the threshold, the account is flagged so it stands
 * out in User Maintenance. Flagging never bans anyone by itself; an
 * admin reviews and clears it.
 */
const { db } = require("../data");
const appSettings = require("./appSettings");

async function maybeAutoFlag(targetUserId) {
  try {
    const threshold = appSettings.getSettings().autoFlagReportThreshold;
    if (!threshold || !targetUserId) return false;
    const open = await db.collections.reports.count({ targetUserId, status: "open" });
    if (open < threshold) return false;
    const user = await db.getAccount(targetUserId);
    if (!user || user.flagged) return false;
    await db.updateAccount(targetUserId, { flagged: true });
    return true;
  } catch (err) {
    console.error("[moderation] auto-flag failed:", err.message);
    return false;
  }
}

module.exports = { maybeAutoFlag };
