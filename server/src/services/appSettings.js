/**
 * Admin-controlled runtime settings (user order, 2026-12-11:
 * "Admin panel a aro advance advance settings add koro").
 *
 * One document (_id "app-settings") in the appSettings collection holds
 * every value; DEFAULTS below reproduce the pre-settings behaviour
 * EXACTLY, so nothing changes for players until an admin flips
 * something in the admin panel. Reads are served from an in-process
 * cache (loaded at boot, refreshed on every admin update), so hot
 * paths (room create, card draw, chat masking) never hit the DB.
 * Single-process deployment (Render free) makes the cache authoritative;
 * the DB copy is what survives restarts.
 */

const { z } = require("zod");
const config = require("../config");
const { db } = require("../data");

// Canonical mode ids — keep in sync with src/lib/modes.js (client) and
// MODE_CATEGORIES in socket/gameCore.js. "custom" has no category
// profile of its own but is a selectable room mode.
const MODE_IDS = [
  "classic", "friends", "party", "funny", "couples",
  "challenge", "random", "custom", "solo", "adult",
];

const DEFAULTS = {
  // Full maintenance lock for non-admins: big home-page notice, only
  // login/logout allowed, no registration or any other action
  // (enforced in middleware/maintenance.js). Admins exempt.
  maintenanceMode: false,
  maintenanceMessage: "",
  // Account creation gates.
  registrationOpen: true,
  guestLoginOpen: true,
  // Modes an admin has switched off (room create/settings reject them).
  disabledModes: [],
  // Hard cap on room size (was a fixed 12).
  maxPlayersCap: 12,
  // How long a dropped player's seat is held (was env/config 3 min).
  reconnectGraceMinutes: Math.max(0, Math.round(config.reconnectGraceMs / 60000)),
  // Community-fed random pool: capture + draw master switch and the
  // share of random draws served from it (was a fixed 35%).
  communityPoolEnabled: true,
  communityPoolSharePct: 35,
  // Announcement banner shown at the top of the app.
  announcementEnabled: false,
  announcementText: "",
  // Profanity masking (chat, room names, custom cards) + the
  // community-pool slur blocklist.
  profanityFilterEnabled: true,
  // Room names unique among active rooms.
  roomNameUnique: true,
  // Spectating public rooms.
  spectatorEnabled: true,
  // Default skip limit for newly created rooms (host can still change
  // it per room; was env/config DEFAULT_SKIP_LIMIT).
  defaultSkipLimit: config.defaultSkipLimit,
  // Announcement auto-expiry (epoch ms; 0 = never expires).
  announcementExpiresAt: 0,
  // Open reports against one user that auto-flag the account for
  // admin review (0 = off; flagging never bans by itself).
  autoFlagReportThreshold: 0,
  // Default turn timer for newly created rooms, seconds (0 = off;
  // host can still change it per room).
  defaultTurnTimerSec: 0,
  // Auth rate limits per 15 minutes per IP (were fixed constants).
  authRateLimitPer15Min: 30,
  loginRateLimitPer15Min: 10,
};

const settingsSchema = z.object({
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().max(200),
  registrationOpen: z.boolean(),
  guestLoginOpen: z.boolean(),
  disabledModes: z.array(z.enum(MODE_IDS)).max(MODE_IDS.length),
  maxPlayersCap: z.number().int().min(2).max(12),
  reconnectGraceMinutes: z.number().int().min(0).max(30),
  communityPoolEnabled: z.boolean(),
  communityPoolSharePct: z.number().int().min(0).max(100),
  announcementEnabled: z.boolean(),
  announcementText: z.string().max(200),
  profanityFilterEnabled: z.boolean(),
  roomNameUnique: z.boolean(),
  spectatorEnabled: z.boolean(),
  defaultSkipLimit: z.number().int().min(0).max(10),
  announcementExpiresAt: z.number().int().min(0),
  autoFlagReportThreshold: z.number().int().min(0).max(100),
  defaultTurnTimerSec: z.number().int().min(0).max(300),
  authRateLimitPer15Min: z.number().int().min(5).max(1000),
  loginRateLimitPer15Min: z.number().int().min(3).max(1000),
}).partial().strict();

const DOC_ID = "app-settings";
let cache = { ...DEFAULTS };
let loaded = false;

/** Merge stored values over defaults, dropping anything invalid. */
function sanitise(stored) {
  const merged = { ...DEFAULTS };
  if (stored && typeof stored === "object") {
    for (const key of Object.keys(DEFAULTS)) {
      if (stored[key] === undefined) continue;
      const check = settingsSchema.shape[key].safeParse(stored[key]);
      if (check.success) merged[key] = check.data;
    }
  }
  // Never let every mode be disabled — classic stays available so the
  // game can always be played.
  if (merged.disabledModes.length >= MODE_IDS.length) {
    merged.disabledModes = merged.disabledModes.filter((m) => m !== "classic");
  }
  return merged;
}

async function loadSettings() {
  try {
    const doc = await db.collections.appSettings.get(DOC_ID);
    cache = sanitise(doc && doc.values);
  } catch (err) {
    console.error("[settings] load failed, using defaults:", err.message);
    cache = { ...DEFAULTS };
  }
  loaded = true;
  return cache;
}

/** Synchronous cached read for hot paths. Defaults until boot load. */
function getSettings() {
  return cache;
}

function isModeDisabled(mode) {
  return cache.disabledModes.includes(mode);
}

/**
 * Validate + persist an admin patch, then refresh the cache.
 * Returns { ok, settings } or { ok:false, error }.
 */
async function updateSettings(patch) {
  const parsed = settingsSchema.safeParse(patch || {});
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message };
  }
  if (!loaded) await loadSettings();
  const next = sanitise({ ...cache, ...parsed.data });
  const existing = await db.collections.appSettings.get(DOC_ID);
  if (existing) {
    await db.collections.appSettings.update(DOC_ID, { values: next });
  } else {
    await db.collections.appSettings.create({ _id: DOC_ID, values: next });
  }
  cache = next;
  return { ok: true, settings: { ...cache } };
}

/** Subset safe to expose to every client (banner + create-room UI). */
function publicSettings() {
  return {
    maintenanceMode: cache.maintenanceMode,
    maintenanceMessage: cache.maintenanceMessage,
    registrationOpen: cache.registrationOpen,
    guestLoginOpen: cache.guestLoginOpen,
    disabledModes: [...cache.disabledModes],
    maxPlayersCap: cache.maxPlayersCap,
    spectatorEnabled: cache.spectatorEnabled,
    announcementEnabled: cache.announcementEnabled
      && !(cache.announcementExpiresAt && cache.announcementExpiresAt < Date.now()),
    announcementText: cache.announcementText,
  };
}

module.exports = {
  MODE_IDS, DEFAULTS, loadSettings, getSettings, updateSettings,
  publicSettings, isModeDisabled,
};
