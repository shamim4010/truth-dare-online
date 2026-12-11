/**
 * Maintenance-mode gate (user order, 2026-12-11 21:59: "Maintenance
 * mode on thakle home page a Boro notice banner ashbe and kono kicu
 * korte parbe na only login logout korte parbe register korte parbe
 * na" — big home-page notice; users can do nothing, only login/logout;
 * no registration).
 *
 * When the admin flips maintenanceMode on, for everyone EXCEPT admins
 * (either tier, so the owner can work and test):
 *   HTTP  — every mutating request is refused with 503 MAINTENANCE,
 *           except POST /api/auth/login. Read-only GETs stay open so
 *           the home page, public settings, profile view and the
 *           login/logout flow keep working. /api/admin/* is passed
 *           through untouched (those routes enforce admin auth
 *           themselves, so a non-admin still gets their 403).
 *           Registration, guest creation, password forgot/reset,
 *           profile edits, friends, reports, blocks, tournaments —
 *           all mutating, all blocked here in one place.
 *           The one GET that creates an account (Google OAuth
 *           callback for a brand-new user) is gated in routes/auth.js;
 *           an existing Google account can still log in.
 *   Socket — every event is dropped with a maintenance ack/toast
 *           except room:leave, room:sync (read-only state re-attach)
 *           and rtc:leave, so nobody is trapped in a room and a
 *           reconnecting client can still see where it stands.
 *           Room create/join/watch, all game actions, chat, DMs,
 *           invites and voice signaling are frozen. Running rooms are
 *           NOT torn down — state stays intact and play simply cannot
 *           advance until maintenance is switched off, at which point
 *           everything resumes immediately (settings cache refresh).
 * Logout is client-side (token drop), so it always works.
 */
const appSettings = require("../services/appSettings");
const { userFromToken, isAdminUser } = require("./auth");

const FALLBACK_MESSAGE = "The game is under maintenance. Please try again later.";

function maintenanceState() {
  const s = appSettings.getSettings();
  return { on: Boolean(s.maintenanceMode), message: s.maintenanceMessage || FALLBACK_MESSAGE };
}

function maintenancePayload(message) {
  return {
    ok: false,
    error: message,
    code: "MAINTENANCE",
    errorCode: "maintenance",
    maintenance: true,
  };
}

/** Express gate, mounted on /api before the routers. */
async function httpMaintenanceGate(req, res, next) {
  try {
    const { on, message } = maintenanceState();
    if (!on) return next();
    const path = req.path || "";
    // Admin panel traffic: admin routes enforce their own auth tiers.
    if (path === "/admin" || path.startsWith("/admin/")) return next();
    // Login is the one allowed mutation. (Logout is client-side.)
    if (req.method === "POST" && path === "/auth/login") return next();
    // Read-only browsing stays open (home, settings, profile view,
    // public rooms list, health, /auth/me session check, Google
    // login start/callback for existing accounts). The register
    // form's username-availability probe is registration, so it is
    // blocked with the rest of sign-up.
    if (["GET", "HEAD", "OPTIONS"].includes(req.method) && path !== "/auth/check-username") {
      return next();
    }
    // Admins (either tier) are exempt so the owner can work/test.
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (token) {
      const user = await userFromToken(token);
      if (isAdminUser(user)) return next();
    }
    return res.status(503).json(maintenancePayload(message));
  } catch (err) {
    return next(err);
  }
}

const SOCKET_ALLOWED = new Set(["room:leave", "room:sync", "rtc:leave"]);

/** Socket.IO packet middleware factory: socket.use(socketMaintenanceGate(socket)). */
function socketMaintenanceGate(socket) {
  return (packet, next) => {
    const { on, message } = maintenanceState();
    if (!on || isAdminUser(socket.user)) return next();
    const event = packet && packet[0];
    if (SOCKET_ALLOWED.has(event)) return next();
    const ack = packet && packet[packet.length - 1];
    if (typeof ack === "function") {
      try { ack(maintenancePayload(message)); } catch { /* ack already used */ }
    }
    try { socket.emit("error:toast", { message }); } catch { /* socket gone */ }
    // Packet dropped: the handler never runs, room state untouched.
    return undefined;
  };
}

module.exports = { httpMaintenanceGate, socketMaintenanceGate, maintenanceState, maintenancePayload };
