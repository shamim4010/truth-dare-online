const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const config = require("../config");
const { db } = require("../data");
const { newId, randomColor, privateUser, escapeRegex } = require("../utils");
const { signToken, requireAuth } = require("../middleware/auth");

const router = express.Router();
const C = () => db.collections;

const registerSchema = z.object({
  username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_.-]+$/, "Username may only contain letters, numbers, _ . -"),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(72).refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Password must be at most 72 bytes."),
});
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(72),
});

async function usernameTaken(username, exceptId = "") {
  const found = await C().users.findOne({ usernameLower: username.toLowerCase() });
  return Boolean(found && found.id !== exceptId);
}

async function createUser({ username, email = "", passwordHash = "", isGuest = false, googleId = "" }) {
  const user = await C().users.create({
    _id: newId(),
    username,
    usernameLower: username.toLowerCase(),
    email: email.toLowerCase(),
    passwordHash,
    googleId,
    isGuest,
    avatarColor: randomColor(),
    avatarUrl: "",
    bio: "",
    isAdmin: config.adminEmails.includes(email.toLowerCase()),
    banned: false,
    lastSeenAt: Date.now(),
    stats: {
      gamesPlayed: 0, gamesWon: 0, truthsAnswered: 0, daresCompleted: 0,
      skipsUsed: 0, totalScore: 0, xp: 0, level: 1, winStreak: 0,
      bestStreak: 0, coins: 0,
    },
  });
  await C().profiles.create({
    _id: newId(), userId: user.id, displayName: username, avatarUrl: "",
    bannerColor: "#151522", badges: [],
    settings: { notifications: true, sound: true, language: "en" },
  });
  return user;
}

router.post("/register", async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { username, email, password } = parsed.data;
  if (await usernameTaken(username)) {
    return res.status(409).json({ error: "Username is already taken." });
  }
  const existingEmail = await C().users.findOne({ email: email.toLowerCase(), isGuest: false });
  if (existingEmail) {
    return res.status(409).json({ error: "An account with this email already exists." });
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await createUser({ username, email, passwordHash });
  return res.status(201).json({ token: signToken(user), user: privateUser(user) });
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid email or password." });
  const { email, password } = parsed.data;
  const user = await C().users.findOne({ email: email.toLowerCase(), isGuest: false });
  if (!user || !user.passwordHash) {
    return res.status(401).json({ error: "Invalid email or password." });
  }
  if (user.banned) return res.status(403).json({ error: "This account has been suspended." });
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: "Invalid email or password." });
  await C().users.update(user.id, { lastSeenAt: Date.now() });
  return res.json({ token: signToken(user), user: privateUser(user) });
});

router.post("/guest", async (req, res) => {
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
  const user = await createUser({ username: candidate, isGuest: true });
  return res.status(201).json({ token: signToken(user), user: privateUser(user) });
});

router.get("/me", requireAuth, async (req, res) => {
  await C().users.update(req.user.id, { lastSeenAt: Date.now() });
  const achievements = await C().userAchievements.find(
    { userId: req.user.id }, { sort: { unlockedAt: -1 } }
  );
  return res.json({ user: privateUser(req.user), achievements });
});

/** Password reset — request. In production this emails a signed link; the
 * token is returned in the response only in development for local testing. */
router.post("/forgot-password", async (req, res) => {
  // Do not pretend that a reset email was sent: no email delivery provider is
  // configured in this project yet. Keep the development-only helper intact.
  if (config.nodeEnv === "production") {
    return res.status(503).json({ error: "Password reset email delivery is not configured yet. Please contact support." });
  }
  const email = String(req.body?.email || "").trim().toLowerCase();
  const user = email ? await C().users.findOne({ email, isGuest: false }) : null;
  if (user) {
    const token = signToken(user);
    return res.json({ message: "Password reset token generated (dev mode).", resetToken: token });
  }
  return res.json({ message: "If an account exists for that email, a reset link has been sent." });
});

router.post("/reset-password", requireAuth, async (req, res) => {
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
  await C().users.update(req.user.id, { passwordHash });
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
    if (!user) {
      let base = (profile.name || profile.email.split("@")[0]).replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 20) || "Player";
      if (base.length < 3) base = base + "123";
      let candidate = base;
      let n = 1;
      while (await usernameTaken(candidate)) candidate = `${base}${n++}`;
      user = await createUser({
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

module.exports = router;
