const jwt = require("jsonwebtoken");
const config = require("../config");
const { db } = require("../data");

function signToken(user) {
  return jwt.sign(
    { sub: user.id, username: user.username, isGuest: Boolean(user.isGuest) },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

async function userFromToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = await db.collections.users.get(payload.sub);
    if (!user || user.banned) return null;
    return user;
  } catch {
    return null;
  }
}

/** Express middleware: requires a valid Bearer token. Attaches req.user. */
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const user = await userFromToken(token);
  if (!user) return res.status(401).json({ error: "Unauthorized. Please log in." });
  req.user = user;
  req.token = token;
  next();
}

/** Express middleware: attaches req.user if a valid token is present. */
async function optionalAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  req.user = token ? await userFromToken(token) : null;
  next();
}

/** Express middleware: admin only (email in ADMIN_EMAILS or isAdmin flag). */
async function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Unauthorized." });
  const email = (req.user.email || "").toLowerCase();
  if (!req.user.isAdmin && !config.adminEmails.includes(email)) {
    return res.status(403).json({ error: "Admin access required." });
  }
  next();
}

/** Socket.IO middleware factory: authenticates handshake, attaches socket.user. */
function socketAuth(socket, next) {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  userFromToken(token)
    .then((user) => {
      if (!user) return next(new Error("Unauthorized"));
      socket.user = user;
      next();
    })
    .catch(() => next(new Error("Unauthorized")));
}

module.exports = { signToken, userFromToken, requireAuth, optionalAuth, requireAdmin, socketAuth };
