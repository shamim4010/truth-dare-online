const crypto = require("crypto");
const config = require("./config");

function newId() {
  return crypto.randomUUID();
}

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function roomCode() {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
  }
  return code;
}

const AVATAR_COLORS = [
  "#8B5CF6", "#06B6D4", "#EC4899", "#F59E0B", "#10B981",
  "#EF4444", "#3B82F6", "#F97316", "#14B8A6", "#A855F7",
];
function randomColor() {
  return AVATAR_COLORS[crypto.randomInt(0, AVATAR_COLORS.length)];
}

// Small built-in profanity list (EN + common romanized Bangla slang). Filtered
// words are masked, messages are never silently dropped.
const PROFANITY = [
  "fuck", "fucking", "fucker", "fucked", "shit", "shitty", "bitch", "bitches",
  "bastard", "bastards", "asshole", "assholes", "dick", "dicks", "pussy",
  "whore", "whores", "slut", "sluts", "nigger", "faggot", "khanki", "magi", "choda",
  "bokachoda", "harami", "kutta", "shuor",
];
const PROFANITY_RE = new RegExp(
  "\\b(" + PROFANITY.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\b",
  "gi"
);
// Admin advanced setting can switch masking off. Lazy require: the
// settings service depends on the data layer, which depends on this
// module — requiring it at load time would be a cycle.
function profanityFilterOn() {
  try {
    return require("./services/appSettings").getSettings().profanityFilterEnabled !== false;
  } catch {
    return true;
  }
}

function filterProfanity(text) {
  if (!profanityFilterOn()) return String(text);
  return String(text).replace(PROFANITY_RE, (m) => "*".repeat(Math.max(3, m.length)));
}

// Non-global twin of PROFANITY_RE for boolean checks (a /g regex is
// stateful under .test). Used where a text must be REJECTED outright
// rather than masked — e.g. the community random pool keeps slurs out
// entirely instead of storing asterisked versions of them.
const PROFANITY_TEST_RE = new RegExp(PROFANITY_RE.source, "i");
function containsProfanity(text) {
  if (!profanityFilterOn()) return false;
  return PROFANITY_TEST_RE.test(String(text || ""));
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Normalise a Socket.IO acknowledgement callback: handlers can always call
 * the result, whether or not the client actually passed an ack. (Socket
 * handlers used to inline `typeof ack === "function" ? ack : () => {}`
 * at every call site.)
 */
function ackFn(ack) {
  return typeof ack === "function" ? ack : () => {};
}

/**
 * Fixed-window rate limiter factory. Each limiter instance keeps its own
 * per-user timestamp buckets (the chat limiter and the room-join limiter
 * used to be two hand-copied implementations of this same algorithm).
 * The returned function records the hit and reports whether the user is
 * now OVER the limit.
 */
function makeRateLimiter(limit, windowMs) {
  const buckets = new Map(); // userId -> number[] timestamps
  return function rateLimited(userId) {
    const now = Date.now();
    const arr = (buckets.get(userId) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    buckets.set(userId, arr);
    return arr.length > limit;
  };
}

function getField(doc, key) {
  if (!key.includes(".")) return doc[key];
  return key.split(".").reduce((acc, part) => (acc == null ? acc : acc[part]), doc);
}

/** Simple equality/operator matcher used by the in-memory data layer.
 * Supports: equality, $in, $ne, $gte, $lte, $gt, $lt, $nin, dot paths,
 * and array-valued fields for $in/$nin. */
function matches(doc, filter) {
  for (const [key, cond] of Object.entries(filter || {})) {
    const val = getField(doc, key);
    if (cond && typeof cond === "object" && !Array.isArray(cond) && !(cond instanceof Date)) {
      for (const [op, operand] of Object.entries(cond)) {
        if (op === "$in") {
          if (Array.isArray(val)) { if (!operand.some((o) => val.includes(o))) return false; }
          else if (!operand.includes(val)) return false;
        }
        else if (op === "$nin") {
          if (Array.isArray(val)) { if (operand.some((o) => val.includes(o))) return false; }
          else if (operand.includes(val)) return false;
        }
        else if (op === "$ne") { if (val === operand) return false; }
        else if (op === "$gte") { if (!(val >= operand)) return false; }
        else if (op === "$lte") { if (!(val <= operand)) return false; }
        else if (op === "$gt") { if (!(val > operand)) return false; }
        else if (op === "$lt") { if (!(val < operand)) return false; }
        else if (op === "$exists") { if ((val !== undefined) !== operand) return false; }
        else return false;
      }
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function sortDocs(docs, sort) {
  if (!sort) return docs;
  const entries = Object.entries(sort);
  return [...docs].sort((a, b) => {
    for (const [field, dir] of entries) {
      const av = getField(a, field); const bv = getField(b, field);
      if (av === bv) continue;
      const cmp = av > bv ? 1 : -1;
      return dir < 0 ? -cmp : cmp;
    }
    return 0;
  });
}

function publicUser(user) {
  if (!user) return null;
  // Public profiles and social/game payloads must never expose account email
  // or internal moderation/privilege flags.
  return {
    id: user.id,
    username: user.username,
    // Custom display name (stored on the Profile doc and merged onto the
    // account object by callers that load it); falls back to the username.
    displayName: (user.displayName || "").trim() || user.username,
    isGuest: Boolean(user.isGuest),
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl || "",
    bio: user.bio || "",
    stats: user.stats || {},
    createdAt: user.createdAt,
    lastSeenAt: user.lastSeenAt,
  };
}

function privateUser(user) {
  if (!user) return null;
  return {
    ...publicUser(user),
    email: user.isGuest ? undefined : user.email,
    // Reflect every admin source (granted flag, ADMIN_EMAILS env,
    // hard-coded owners) so the client can show the admin UI and
    // maintenance exemption correctly. Own-account payload only.
    isAdmin: Boolean(user.isAdmin)
      || config.adminEmails.includes((user.email || "").toLowerCase())
      || config.ownerEmails.includes((user.email || "").toLowerCase()),
    isSuperAdmin: config.ownerEmails.includes((user.email || "").toLowerCase()),
    banned: Boolean(user.banned),
    hasPassword: Boolean(user.passwordHash),
  };
}

/**
 * Express 4 does NOT forward rejections from async handlers to the error
 * middleware — a rejected handler hangs the HTTP request forever (the
 * process-level unhandledRejection net keeps the server alive, but the
 * client never gets a response). asyncHandler bridges that gap: any
 * rejection is passed to next(), reaching the error middleware in
 * index.js, which answers 500 JSON. Happy-path and handled-error
 * behaviour (status codes, bodies, messages) are unchanged.
 */
function asyncHandler(fn) {
  return function asyncHandlerWrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Applies asyncHandler to every async handler/middleware already
 * registered on a router (including mounted sub-routers, e.g. the admin
 * card routers), so protection is uniform and no handler can be missed
 * by a forgotten manual wrap. Sync handlers are left untouched, as are
 * 4-arity error handlers. Call once per route file, after all routes are
 * defined and before exporting the router.
 */
function wrapRouter(router) {
  if (!router || !Array.isArray(router.stack)) return router;
  const wrapLayer = (layer) => {
    const handle = layer.handle;
    if (
      handle &&
      handle.length < 4 &&
      handle.constructor &&
      handle.constructor.name === "AsyncFunction"
    ) {
      layer.handle = asyncHandler(handle);
    }
  };
  for (const layer of router.stack) {
    if (layer.route) {
      for (const routeLayer of layer.route.stack) wrapLayer(routeLayer);
    } else if (layer.name === "router" && layer.handle) {
      wrapRouter(layer.handle);
    } else {
      wrapLayer(layer);
    }
  }
  return router;
}

module.exports = {
  newId, roomCode, randomColor, filterProfanity, containsProfanity, escapeRegex,
  matches, sortDocs, publicUser, privateUser, getField, asyncHandler, wrapRouter,
  ackFn, makeRateLimiter,
};
