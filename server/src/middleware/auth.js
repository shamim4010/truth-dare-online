const jwt = require("jsonwebtoken");
const config = require("../config");
const { db } = require("../data");

function signToken(user) {
  return jwt.sign(
    { sub: user.id, username: user.username, isGuest: Boolean(user.isGuest) },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn, algorithm: "HS256" }
  );
}

async function userFromToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
    // jsonwebtoken only validates exp when present. Every token this
    // server issues carries one (signToken sets expiresIn), so reject a
    // token without exp rather than honour a never-expiring one.
    if (typeof payload.exp !== "number") return null;
    // Accounts live in `users` (registered) or `guests` (guests).
    const user = await db.getAccount(payload.sub);
    if (!user || user.banned) return null;
    // A completed email password reset stamps passwordChangedAt; every
    // session token issued before it is dead (second granularity —
    // JWT iat is in seconds — so a token minted in the very same second
    // as the reset, e.g. the immediate re-login, is not a false kill).
    if (user.passwordChangedAt && payload.iat < Math.floor(user.passwordChangedAt / 1000)) {
      return null;
    }
    // Admin force-logout (User Maintenance) stamps sessionsRevokedAt;
    // same second-granularity rule as the password-reset stamp above.
    if (user.sessionsRevokedAt && payload.iat < Math.floor(user.sessionsRevokedAt / 1000)) {
      return null;
    }
    // Attach the profile's custom display name so every REST and socket
    // consumer renders it without a second lookup. Returns a copy — the
    // stored account document is never mutated.
    try {
      const profile = await db.collections.profiles.findOne({ userId: user.id });
      return { ...user, displayName: profile?.displayName || user.username };
    } catch {
      return user;
    }
  } catch {
    return null;
  }
}

/** Express middleware: requires a valid Bearer token. Attaches req.user. */
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const user = await userFromToken(token);
    if (!user) return res.status(401).json({ error: "Unauthorized. Please log in." });
    req.user = user;
    req.token = token;
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Express middleware: attaches req.user if a valid token is present. */
async function optionalAuth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    req.user = token ? await userFromToken(token) : null;
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Role tiers (user security order, 2026-12-11).
 * SUPER ADMIN: only the two hard-coded owner emails (config.ownerEmails).
 * ADMIN: isAdmin flag (granted by a super admin) or ADMIN_EMAILS env list.
 * A granted admin can moderate but can never grant/revoke admin, touch a
 * super admin or another admin, change settings, export data, view the
 * audit log, or delete users — those routes sit behind requireSuperAdmin.
 */
function isSuperAdmin(user) {
  return Boolean(user) && config.ownerEmails.includes((user.email || "").toLowerCase());
}
function isAdminUser(user) {
  if (!user) return false;
  const email = (user.email || "").toLowerCase();
  return Boolean(user.isAdmin) || config.adminEmails.includes(email) || isSuperAdmin(user);
}
function adminTier(user) {
  if (isSuperAdmin(user)) return "super";
  if (isAdminUser(user)) return "admin";
  return null;
}

/** Express middleware: admin only (either tier). Sets req.adminTier. */
async function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Unauthorized." });
  req.adminTier = adminTier(req.user);
  if (!req.adminTier) {
    return res.status(403).json({ error: "Admin access required." });
  }
  next();
}

/** Express middleware: SUPER admin (owner) only. */
async function requireSuperAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Unauthorized." });
  if (!isSuperAdmin(req.user)) {
    return res.status(403).json({ error: "Super admin access required." });
  }
  req.adminTier = "super";
  next();
}

/** Socket.IO middleware factory: authenticates handshake, attaches socket.user. */
function socketAuth(socket, next) {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  userFromToken(token)
    .then((user) => {
      if (!user) return next(new Error("Unauthorized"));
      socket.user = user;
      socket.data.userId = user.id;
      next();
    })
    .catch(() => next(new Error("Unauthorized")));
}

module.exports = { signToken, userFromToken, requireAuth, optionalAuth, requireAdmin, requireSuperAdmin, isSuperAdmin, isAdminUser, adminTier, socketAuth };
