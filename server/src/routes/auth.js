const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const { z } = require("zod");
const config = require("../config");
const { db } = require("../data");
const { newId, randomColor, privateUser, escapeRegex, wrapRouter, makeRateLimiter } = require("../utils");
const { signToken, requireAuth, userFromToken } = require("../middleware/auth");
const { requestPasswordReset, findValidResetToken, consumeResetTokens } = require("../services/passwordReset");
const appSettings = require("../services/appSettings");

const router = express.Router();
const C = () => db.collections;

const registerSchema = z.object({
  username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_.-]+$/, "Username may only contain letters, numbers, _ . -"),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(72).refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Password must be at most 72 bytes."),
});
// Login takes ONE identifier — the account's email OR its username — plus
// the password. (`email` is still accepted as the identifier for older
// clients that post that field name.)
const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(254).optional(),
  email: z.string().trim().min(1).max(254).optional(),
  password: z.string().min(1).max(72),
});

/** Usernames are unique across BOTH collections: a name held by a registered
 * user cannot be taken by a guest and vice versa. */
async function usernameTaken(username, exceptId = "") {
  const lower = username.toLowerCase();
  const inUsers = await C().users.findOne({ usernameLower: lower });
  if (inUsers && inUsers.id !== exceptId) return true;
  const inGuests = await C().guests.findOne({ usernameLower: lower });
  return Boolean(inGuests && inGuests.id !== exceptId);
}

function blankStats() {
  return {
    gamesPlayed: 0, gamesWon: 0, truthsAnswered: 0, daresCompleted: 0,
    skipsUsed: 0, totalScore: 0, xp: 0, level: 1, winStreak: 0,
    bestStreak: 0, coins: 0,
  };
}

/** privateUser + the profile's custom display name, for auth responses. */
async function userPayload(user) {
  const profile = await C().profiles.findOne({ userId: user.id });
  return { ...privateUser(user), displayName: profile?.displayName || user.username };
}

async function createProfile(userId, username) {
  await C().profiles.create({
    _id: newId(), userId, displayName: username, avatarUrl: "",
    bannerColor: "#151522", badges: [],
    settings: { notifications: true, sound: true, language: "en" },
  });
}

/** Registered accounts are written ONLY to the `users` collection. */
async function createRegisteredUser({ username, email = "", passwordHash = "", googleId = "" }) {
  const user = await C().users.create({
    _id: newId(),
    username,
    usernameLower: username.toLowerCase(),
    email: email.toLowerCase(),
    passwordHash,
    googleId,
    isGuest: false,
    avatarColor: randomColor(),
    avatarUrl: "",
    bio: "",
    isAdmin: config.adminEmails.includes(email.toLowerCase()) || config.ownerEmails.includes(email.toLowerCase()),
    banned: false,
    lastSeenAt: Date.now(),
    stats: blankStats(),
  });
  await createProfile(user.id, username);
  return user;
}

/** Guest accounts are written ONLY to the `guests` collection. */
async function createGuestUser({ username }) {
  const guest = await C().guests.create({
    _id: newId(),
    username,
    usernameLower: username.toLowerCase(),
    isGuest: true,
    avatarColor: randomColor(),
    avatarUrl: "",
    bio: "",
    banned: false,
    lastSeenAt: Date.now(),
    stats: blankStats(),
  });
  await createProfile(guest.id, username);
  return guest;
}

/** Maps a Mongo duplicate-key error (unique index race) to a 409 payload. */
function duplicateKeyResponse(err) {
  if (!err || err.code !== 11000) return null;
  const keys = Object.keys(err.keyPattern || {});
  if (keys.includes("email")) {
    return { error: "An account with this email already exists.", code: "EMAIL_TAKEN" };
  }
  if (keys.includes("usernameLower")) {
    return { error: "Username is already taken.", code: "USERNAME_TAKEN" };
  }
  return { error: "That account already exists.", code: "DUPLICATE" };
}

router.post("/register", async (req, res) => {
  // Admin setting: registration can be closed from the admin panel.
  if (!appSettings.getSettings().registrationOpen) {
    return res.status(403).json({ error: "Registration is currently closed.", code: "REGISTRATION_CLOSED" });
  }
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { username, email, password } = parsed.data;
  if (await usernameTaken(username)) {
    return res.status(409).json({ error: "Username is already taken.", code: "USERNAME_TAKEN" });
  }
  const existingEmail = await C().users.findOne({ email: email.toLowerCase() });
  if (existingEmail) {
    return res.status(409).json({ error: "An account with this email already exists.", code: "EMAIL_TAKEN" });
  }
  const passwordHash = await bcrypt.hash(password, 10);
  try {
    const user = await createRegisteredUser({ username, email, passwordHash });
    return res.status(201).json({ token: signToken(user), user: await userPayload(user) });
  } catch (err) {
    const dup = duplicateKeyResponse(err);
    if (dup) return res.status(409).json(dup);
    throw err;
  }
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid email, username or password.", code: "INVALID_CREDENTIALS" });
  }
  const identifier = (parsed.data.identifier || parsed.data.email || "").trim();
  const { password } = parsed.data;
  // Usernames can never contain "@", so the identifier kind is unambiguous.
  // Only registered accounts (the `users` collection) can log in — guests
  // have no password.
  const user = identifier.includes("@")
    ? await C().users.findOne({ email: identifier.toLowerCase() })
    : await C().users.findOne({ usernameLower: identifier.toLowerCase() });
  if (!user || !user.passwordHash) {
    return res.status(401).json({ error: "Invalid email, username or password.", code: "INVALID_CREDENTIALS" });
  }
  if (user.banned) {
    return res.status(403).json({ error: "This account has been suspended.", code: "ACCOUNT_SUSPENDED" });
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    return res.status(401).json({ error: "Invalid email, username or password.", code: "INVALID_CREDENTIALS" });
  }
  await C().users.update(user.id, { lastSeenAt: Date.now() });
  return res.json({ token: signToken(user), user: await userPayload(user) });
});

router.post("/guest", async (req, res) => {
  // Admin setting: guest play can be switched off from the admin panel.
  if (!appSettings.getSettings().guestLoginOpen) {
    return res.status(403).json({ error: "Guest play is currently disabled. Please register or log in.", code: "GUEST_DISABLED" });
  }
  let username = String(req.body?.username || "").trim();
  if (username && (username.length < 3 || username.length > 24)) {
    return res.status(400).json({ error: "Username must be 3–24 characters." });
  }
  if (username && !/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) {
    return res.status(400).json({ error: "Username may only contain letters, numbers, _ . - (3–24 characters)." });
  }
  if (!username) username = "Guest" + crypto.randomInt(1000, 10000);
  let candidate = username;
  let n = 1;
  while (await usernameTaken(candidate)) {
    candidate = `${username}${n++}`;
    if (n > 50) return res.status(500).json({ error: "Could not allocate a guest name." });
  }
  const user = await createGuestUser({ username: candidate });
  return res.status(201).json({ token: signToken(user), user: await userPayload(user) });
});

router.get("/me", requireAuth, async (req, res) => {
  await db.updateAccount(req.user.id, { lastSeenAt: Date.now() });
  const achievements = await C().userAchievements.find(
    { userId: req.user.id }, { sort: { unlockedAt: -1 } }
  );
  // req.user already carries the merged display name (see userFromToken).
  return res.json({ user: privateUser(req.user), achievements });
});

/** ------------------------------------------------------------------ */
/** Password reset — email flow (registered accounts only).            */
/**                                                                    */
/** POST /forgot-password answers honestly (product-owner decision,   */
/** 2026-12-08): a well-formed email with NO registered account gets  */
/** 404 EMAIL_NOT_REGISTERED so the form can flag the typo'd address  */
/** inline; a registered email gets the generic 200 below and a real  */
/** reset mail. Malformed input is a plain 400 validation error.      */
/** Per-email rate-limited requests stay silent (generic 200, no      */
/** mail) so the limiter itself leaks nothing. Both endpoints are     */
/** rate-limited per IP; the request endpoint is additionally         */
/** limited per email. The old development helper that returned a     */
/** full login token in the response is gone — in development the     */
/** mailer logs the reset link to the server console instead (see     */
/** services/mailer.js).                                              */
/** ------------------------------------------------------------------ */

const GENERIC_RESET_MESSAGE = "If an account exists for that email, a reset link has been sent.";

const forgotIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});
const resetIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});
// Per-email: at most 3 reset emails per address per hour (silent — the
// response stays the generic success either way).
const forgotEmailLimited = makeRateLimiter(3, 60 * 60 * 1000);

const forgotSchema = z.object({ email: z.string().trim().email().max(254) });
// The new password obeys exactly the registration rules.
const resetTokenSchema = z.object({ password: registerSchema.shape.password });

router.post("/forgot-password", forgotIpLimiter, async (req, res) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      error: "Please enter a valid email address.",
      code: "INVALID_EMAIL",
      errorCode: "INVALID_EMAIL",
    });
  }
  const email = parsed.data.email.toLowerCase();
  if (forgotEmailLimited(email)) return res.json({ message: GENERIC_RESET_MESSAGE });
  // Registered accounts live ONLY in `users` (guests are in `guests`
  // and have no email), so a miss here means "not registered".
  const user = await C().users.findOne({ email, isGuest: false });
  if (!user || !user.email) {
    return res.status(404).json({
      ok: false,
      error: "This email is not registered.",
      code: "EMAIL_NOT_REGISTERED",
      errorCode: "EMAIL_NOT_REGISTERED",
    });
  }
  await requestPasswordReset(user);
  return res.json({ message: GENERIC_RESET_MESSAGE });
});

router.post("/reset-password", resetIpLimiter, async (req, res) => {
  const rawToken = typeof (req.body && req.body.token) === "string" ? req.body.token : "";
  if (rawToken) {
    // ---- email-link flow: unauthenticated, single-use token ----
    const parsed = resetTokenSchema.safeParse({ password: req.body && req.body.password });
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }
    const invalid = {
      error: "This reset link is invalid or has expired. Please request a new one.",
      code: "RESET_TOKEN_INVALID",
    };
    const row = await findValidResetToken(rawToken);
    if (!row) return res.status(400).json(invalid);
    const user = await C().users.get(row.userId);
    if (!user || user.isGuest) {
      await consumeResetTokens(row.userId);
      return res.status(400).json(invalid);
    }
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    // passwordChangedAt signs out every existing session (see
    // middleware/auth.js); consuming the tokens makes the link
    // single-use and kills any other outstanding link.
    await C().users.update(user.id, { passwordHash, passwordChangedAt: Date.now() });
    await consumeResetTokens(user.id);
    return res.json({ message: "Password updated. You can now log in with your new password." });
  }

  // ---- in-settings change password (authenticated) ----
  // Unchanged behaviour: the caller must be logged in and, when the
  // account already has a password, prove the current one. Sessions
  // stay valid on this path (no passwordChangedAt stamp).
  const header = req.headers.authorization || "";
  const authToken = header.startsWith("Bearer ") ? header.slice(7) : "";
  req.user = await userFromToken(authToken);
  if (!req.user) return res.status(401).json({ error: "Unauthorized. Please log in." });
  const password = String(req.body?.password || "");
  if (password.length < 8 || password.length > 72 || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ error: "Password must be at least 8 characters and no more than 72 bytes." });
  }
  if (req.user.isGuest) return res.status(400).json({ error: "Guest accounts have no password." });
  if (req.user.passwordHash) {
    const currentPassword = String(req.body?.currentPassword || "");
    const currentPasswordOk = currentPassword && await bcrypt.compare(currentPassword, req.user.passwordHash);
    if (!currentPasswordOk) return res.status(401).json({ error: "Current password is incorrect." });
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await db.updateAccount(req.user.id, { passwordHash });
  return res.json({ message: "Password updated." });
});

// ---------------- Google OAuth (scaffold) ----------------
// Requires GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET. Without them the routes
// respond gracefully so the UI can hide/disable the Google button.
router.get("/google/status", (req, res) => {
  res.json({ enabled: config.googleEnabled });
});

router.get("/google", (req, res) => {
  if (!config.googleEnabled) {
    return res.status(501).json({
      error: "Google login is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.",
    });
  }
  const state = crypto.randomBytes(32).toString("hex");
  const cookieParts = [
    `td_oauth_state=${state}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/api/auth/google/callback",
    "Max-Age=600",
  ];
  if (config.nodeEnv === "production") cookieParts.push("Secure");
  res.setHeader("Set-Cookie", cookieParts.join("; "));
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: config.google.callbackUrl,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "select_account",
  });
  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

router.get("/google/callback", async (req, res) => {
  if (!config.googleEnabled) return res.status(501).json({ error: "Google login is not configured." });
  try {
    const code = String(req.query.code || "");
    const state = String(req.query.state || "");
    const cookieHeader = String(req.headers.cookie || "");
    const stateCookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith("td_oauth_state="));
    const expectedState = stateCookie ? stateCookie.slice("td_oauth_state=".length) : "";
    res.setHeader("Set-Cookie", `td_oauth_state=; HttpOnly; SameSite=Lax; Path=/api/auth/google/callback; Max-Age=0${config.nodeEnv === "production" ? "; Secure" : ""}`);
    if (!code || !/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(expectedState) ||
        !crypto.timingSafeEqual(Buffer.from(state, "hex"), Buffer.from(expectedState, "hex"))) {
      return res.status(400).json({ error: "Invalid or expired Google OAuth state. Please try again." });
    }
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        code,
        client_id: config.google.clientId,
        client_secret: config.google.clientSecret,
        redirect_uri: config.google.callbackUrl,
        grant_type: "authorization_code",
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) return res.status(401).json({ error: "Google authorization failed." });
    const profileRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10000),
    });
    const profile = await profileRes.json();
    if (!profileRes.ok || !profile.id || !profile.email || profile.verified_email !== true) {
      return res.status(401).json({ error: "Could not verify the Google account email." });
    }

    let user = await C().users.findOne({ googleId: profile.id });
    if (!user) user = await C().users.findOne({ email: profile.email.trim().toLowerCase(), isGuest: false });
    if (!user && appSettings.getSettings().maintenanceMode) {
      // Maintenance: existing Google accounts may log in, but no new
      // account may be created (registration is closed). Bounce back
      // to the login page with a flag it turns into a notice.
      const client = config.clientUrls[0] || "http://localhost:3000";
      return res.redirect(`${client}/login?maintenance=1`);
    }
    if (!user) {
      let base = (profile.name || profile.email.split("@")[0]).replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 20) || "Player";
      if (base.length < 3) base = base + "123";
      let candidate = base;
      let n = 1;
      while (await usernameTaken(candidate)) candidate = `${base}${n++}`;
      user = await createRegisteredUser({
        username: candidate, email: profile.email, googleId: profile.id,
      });
      user = await C().users.update(user.id, { avatarUrl: profile.picture || "" }) || user;
    } else if (!user.googleId) {
      user = await C().users.update(user.id, { googleId: profile.id }) || user;
    }
    if (user.banned) return res.status(403).json({ error: "This account has been suspended." });
    const token = signToken(user);
    const client = config.clientUrls[0] || "http://localhost:3000";
    // OAuth access token in a URL query leaks into history and referrer data.
    // A URL fragment is not sent to the server in HTTP requests.
    return res.redirect(`${client}/login#token=${encodeURIComponent(token)}`);
  } catch (err) {
    return res.status(500).json({ error: "Google login failed." });
  }
});

// Username availability helper used by the register form.
router.get("/check-username", async (req, res) => {
  const username = String(req.query.username || "");
  if (!username || !new RegExp(`^[a-zA-Z0-9_.\\-]{3,24}$`).test(username)) {
    return res.json({ available: false });
  }
  void escapeRegex;
  return res.json({ available: !(await usernameTaken(username)) });
});

// Express 4: forward async rejections to the error middleware instead of
// hanging the request (see wrapRouter in ../utils).
wrapRouter(router);

module.exports = router;
