const mongoose = require("mongoose");

/**
 * All MongoDB models for TRUTH & DARE.
 * `_id` is a string UUID so the in-memory dev data layer and Mongo layer
 * expose identical document shapes.
 */

const base = {
  _id: { type: String, required: true },
  createdAt: { type: Number, default: () => Date.now() },
  updatedAt: { type: Number, default: () => Date.now() },
};

function define(name, fields, indexes = []) {
  if (mongoose.models[name]) return mongoose.models[name];
  const schema = new mongoose.Schema({ ...base, ...fields }, { versionKey: false });
  for (const idx of indexes) {
    // Index entries are either a plain key spec ({ field: 1 }) or
    // { key: {...}, options: {...} } when options (unique, partial) are needed.
    if (idx && idx.key) schema.index(idx.key, idx.options || {});
    else schema.index(idx);
  }
  return mongoose.model(name, schema);
}

const statsShape = {
  gamesPlayed: { type: Number, default: 0 },
  gamesWon: { type: Number, default: 0 },
  truthsAnswered: { type: Number, default: 0 },
  daresCompleted: { type: Number, default: 0 },
  skipsUsed: { type: Number, default: 0 },
  totalScore: { type: Number, default: 0 },
  xp: { type: Number, default: 0 },
  level: { type: Number, default: 1 },
  winStreak: { type: Number, default: 0 },
  bestStreak: { type: Number, default: 0 },
  coins: { type: Number, default: 0 },
};

// Registered accounts ONLY (collection: `users`). Guests live in their own
// `guests` collection (see the Guest model below) — the two never mix.
// Registration requires BOTH a unique username and a unique email; login
// accepts either one. Uniqueness is enforced in the database via the unique
// indexes below (email's is partial so legacy docs without an email string
// can never collide).
const User = define("User", {
  username: { type: String, required: true, trim: true, minlength: 3, maxlength: 24 },
  usernameLower: { type: String, required: true },
  email: { type: String, trim: true, lowercase: true, default: "" },
  passwordHash: { type: String, default: "" },
  googleId: { type: String, default: "" },
  isGuest: { type: Boolean, default: false },
  avatarColor: { type: String, default: "#8B5CF6" },
  avatarUrl: { type: String, default: "" },
  bio: { type: String, default: "", maxlength: 160 },
  isAdmin: { type: Boolean, default: false },
  banned: { type: Boolean, default: false },
  lastSeenAt: { type: Number, default: () => Date.now() },
  // Set when the password is changed through the email reset flow.
  // userFromToken rejects any JWT issued (second granularity) before
  // this instant, so a completed reset signs out every existing session.
  passwordChangedAt: { type: Number, default: 0 },
  // Admin force-logout stamp: userFromToken rejects JWTs issued before
  // this instant (same mechanism as passwordChangedAt).
  sessionsRevokedAt: { type: Number, default: 0 },
  // Auto-flagged by the report-threshold setting / cleared by an admin.
  flagged: { type: Boolean, default: false },
  stats: { type: Object, default: () => ({ ...Object.fromEntries(Object.entries(statsShape).map(([k, v]) => [k, v.default])) }) },
}, [
  { key: { usernameLower: 1 }, options: { unique: true } },
  { key: { email: 1 }, options: { unique: true, partialFilterExpression: { email: { $type: "string", $gt: "" } } } },
  { googleId: 1 },
  { "stats.totalScore": -1 },
]);

// Guest accounts ONLY (collection: `guests`). Guests have no email, password
// or Google id — just a display name and game stats. Guest play never writes
// into the `users` collection.
const Guest = define("Guest", {
  username: { type: String, required: true, trim: true, minlength: 3, maxlength: 24 },
  usernameLower: { type: String, required: true },
  isGuest: { type: Boolean, default: true },
  avatarColor: { type: String, default: "#8B5CF6" },
  avatarUrl: { type: String, default: "" },
  bio: { type: String, default: "", maxlength: 160 },
  banned: { type: Boolean, default: false },
  sessionsRevokedAt: { type: Number, default: 0 },
  flagged: { type: Boolean, default: false },
  lastSeenAt: { type: Number, default: () => Date.now() },
  stats: { type: Object, default: () => ({ ...Object.fromEntries(Object.entries(statsShape).map(([k, v]) => [k, v.default])) }) },
}, [
  { key: { usernameLower: 1 }, options: { unique: true } },
  { "stats.totalScore": -1 },
]);

const Profile = define("Profile", {
  userId: { type: String, required: true },
  displayName: { type: String, default: "" },
  bio: { type: String, default: "", maxlength: 160 },
  avatarUrl: { type: String, default: "" },
  bannerColor: { type: String, default: "#151522" },
  badges: { type: [String], default: [] },
  settings: { type: Object, default: () => ({ notifications: true, sound: true, language: "en" }) },
}, [{ userId: 1 }]);

const Friendship = define("Friendship", {
  requesterId: { type: String, required: true },
  addresseeId: { type: String, required: true },
  status: { type: String, enum: ["pending", "accepted", "rejected"], default: "pending" },
}, [{ requesterId: 1, addresseeId: 1 }, { addresseeId: 1, status: 1 }]);

const Block = define("Block", {
  userId: { type: String, required: true },
  blockedId: { type: String, required: true },
}, [{ userId: 1, blockedId: 1 }]);

const RoomRecord = define("RoomRecord", {
  code: { type: String, required: true },
  name: { type: String, default: "" },
  hostId: { type: String, required: true },
  isPublic: { type: Boolean, default: true },
  hasPassword: { type: Boolean, default: false },
  status: { type: String, enum: ["lobby", "playing", "finished", "closed"], default: "lobby" },
  mode: { type: String, default: "classic" },
  playerCount: { type: Number, default: 0 },
  maxPlayers: { type: Number, default: 8 },
}, [{ code: 1 }, { isPublic: 1, status: 1 }]);

const RoomMember = define("RoomMember", {
  roomCode: { type: String, required: true },
  userId: { type: String, required: true },
  role: { type: String, enum: ["host", "player"], default: "player" },
  joinedAt: { type: Number, default: () => Date.now() },
  leftAt: { type: Number, default: 0 },
}, [{ roomCode: 1, userId: 1 }]);

const Message = define("Message", {
  roomCode: { type: String, default: "" },
  conversationId: { type: String, default: "" },
  senderId: { type: String, required: true },
  senderName: { type: String, default: "" },
  text: { type: String, default: "", maxlength: 1000 },
  kind: { type: String, enum: ["chat", "system", "command"], default: "chat" },
  reactions: { type: Object, default: () => ({}) },
  replyToId: { type: String, default: "" },
  deleted: { type: Boolean, default: false },
}, [{ roomCode: 1, createdAt: 1 }, { conversationId: 1, createdAt: 1 }]);

const GameSession = define("GameSession", {
  roomCode: { type: String, required: true },
  mode: { type: String, default: "classic" },
  playerIds: { type: [String], default: [] },
  winnerId: { type: String, default: "" },
  winScore: { type: Number, default: 50 },
  startedAt: { type: Number, default: () => Date.now() },
  endedAt: { type: Number, default: 0 },
  status: { type: String, enum: ["active", "finished", "abandoned"], default: "active" },
}, [{ roomCode: 1 }, { playerIds: 1, startedAt: -1 }]);

const GameTurn = define("GameTurn", {
  sessionId: { type: String, required: true },
  roomCode: { type: String, default: "" },
  turnNumber: { type: Number, default: 0 },
  playerId: { type: String, required: true },
  type: { type: String, enum: ["truth", "dare"], default: "truth" },
  cardText: { type: String, default: "" },
  cardSource: { type: String, enum: ["random", "custom"], default: "random" },
  dealtById: { type: String, default: "" },
  answer: { type: String, default: "" },
  proofImage: { type: String, default: "" },
  outcome: { type: String, enum: ["completed", "skipped", "timeout", "pending"], default: "pending" },
  points: { type: Number, default: 0 },
}, [{ sessionId: 1, turnNumber: 1 }]);

const cardFields = {
  textEn: { type: String, required: true },
  textBn: { type: String, default: "" },
  category: { type: String, required: true },
  difficulty: { type: String, enum: ["easy", "medium", "hard"], default: "easy" },
  adult: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
};
const TruthQuestion = define("TruthQuestion", cardFields, [{ category: 1, difficulty: 1, active: 1 }]);
const DareChallenge = define("DareChallenge", {
  ...cardFields,
  proofType: { type: String, enum: ["photo", "video", "voice"], default: "photo" },
}, [{ category: 1, difficulty: 1, active: 1 }]);

// Community-fed random pool (user order, 2026-12-07): a Custom card a
// dealer deals in a PUBLIC room is captured here so future Random draws
// can serve it back. One entry per (normalizedText, kind, language) —
// the unique index is the production backstop for the service-level
// dedupe in services/communityPool.js (which also dedupes against the
// curated TruthQuestion/DareChallenge pools). `adult` is stamped from
// the origin room's mode at capture time and is the hard segregation
// filter at draw time: adult community cards are drawable ONLY in
// adult rooms, and never leak into non-adult draws (and vice versa).
const CommunityCard = define("CommunityCard", {
  textEn: { type: String, required: true },
  textBn: { type: String, default: "" },
  normalizedText: { type: String, required: true },
  kind: { type: String, enum: ["truth", "dare"], required: true },
  category: { type: String, required: true },
  difficulty: { type: String, enum: ["easy", "medium", "hard"], default: "medium" },
  proofType: { type: String, default: "photo" },
  mode: { type: String, default: "classic" },
  language: { type: String, enum: ["en", "bn", "mixed"], default: "mixed" },
  adult: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  source: { type: String, default: "community" },
}, [
  { key: { normalizedText: 1, kind: 1, language: 1 }, options: { unique: true } },
  { kind: 1, adult: 1, active: 1 },
]);

const PlayerScore = define("PlayerScore", {
  sessionId: { type: String, required: true },
  userId: { type: String, required: true },
  score: { type: Number, default: 0 },
  truths: { type: Number, default: 0 },
  dares: { type: Number, default: 0 },
  skips: { type: Number, default: 0 },
  won: { type: Boolean, default: false },
}, [{ sessionId: 1 }, { userId: 1, score: -1 }]);

const AchievementDef = define("AchievementDef", {
  key: { type: String, required: true },
  name: { type: String, required: true },
  description: { type: String, default: "" },
  icon: { type: String, default: "🏆" },
}, [{ key: 1 }]);

const UserAchievement = define("UserAchievement", {
  userId: { type: String, required: true },
  achievementKey: { type: String, required: true },
  unlockedAt: { type: Number, default: () => Date.now() },
}, [{ userId: 1, achievementKey: 1 }]);

const Notification = define("Notification", {
  userId: { type: String, required: true },
  kind: { type: String, default: "info" },
  title: { type: String, default: "" },
  body: { type: String, default: "" },
  data: { type: Object, default: () => ({}) },
  read: { type: Boolean, default: false },
}, [{ userId: 1, read: 1, createdAt: -1 }]);

const Report = define("Report", {
  reporterId: { type: String, required: true },
  // "user" = a player report (the original flow); "card" = a dealt
  // Truth/Dare card reported from the answer stage / review board.
  kind: { type: String, enum: ["user", "card"], default: "user" },
  reporterName: { type: String, default: "" },
  targetUserId: { type: String, default: "" },
  targetName: { type: String, default: "" },
  roomCode: { type: String, default: "" },
  reason: { type: String, default: "", maxlength: 500 },
  status: { type: String, enum: ["open", "reviewed", "actioned", "dismissed"], default: "open" },
  // ---- card-report context (kind === "card") ----
  cardText: { type: String, default: "" },
  cardType: { type: String, default: "" },
  cardSource: { type: String, default: "" },
  cardDifficulty: { type: String, default: "" },
  cardCategory: { type: String, default: "" },
  cardTwist: { type: Boolean, default: false },
  dealerId: { type: String, default: "" },
  dealerName: { type: String, default: "" },
  // Room configuration snapshot at report time.
  roomMode: { type: String, default: "" },
  roomLanguage: { type: String, default: "" },
  roomType: { type: String, default: "" },
  roomWinScore: { type: Number, default: 0 },
  roomMaxPlayers: { type: Number, default: 0 },
}, [{ status: 1, createdAt: -1 }]);

// Password-reset tokens (email flow). Only the SHA-256 HASH of the token
// is stored — the raw token exists solely in the emailed link. One live
// token per user: requesting a new one deletes the previous rows, and a
// successful reset deletes all of them (single-use).
const PasswordResetToken = define("PasswordResetToken", {
  userId: { type: String, required: true },
  tokenHash: { type: String, required: true },
  expiresAt: { type: Number, required: true },
}, [{ userId: 1 }, { tokenHash: 1 }]);

const Tournament = define("Tournament", {
  name: { type: String, required: true, maxlength: 80 },
  hostId: { type: String, required: true },
  mode: { type: String, default: "classic" },
  maxPlayers: { type: Number, default: 8 },
  status: { type: String, enum: ["registration", "running", "finished"], default: "registration" },
  winnerId: { type: String, default: "" },
  startsAt: { type: Number, default: 0 },
}, [{ status: 1, createdAt: -1 }]);

const TournamentParticipant = define("TournamentParticipant", {
  tournamentId: { type: String, required: true },
  userId: { type: String, required: true },
  seed: { type: Number, default: 0 },
  wins: { type: Number, default: 0 },
  eliminated: { type: Boolean, default: false },
}, [{ tournamentId: 1, userId: 1 }]);

// Admin-controlled runtime settings: ONE document (_id "app-settings")
// whose `values` object holds every advanced setting from the admin
// panel (see services/appSettings.js for defaults + validation).
const AppSettings = define("AppSettings", {
  values: { type: mongoose.Schema.Types.Mixed, default: {} },
});

// Admin audit log: one row per admin mutation (who, what, target, when).
const AdminAuditLog = define("AdminAuditLog", {
  adminId: { type: String, required: true },
  adminName: { type: String, default: "" },
  action: { type: String, required: true },
  targetId: { type: String, default: "" },
  targetName: { type: String, default: "" },
  details: { type: Object, default: () => ({}) },
}, [{ createdAt: -1 }, { adminId: 1, createdAt: -1 }]);

module.exports = {
  User, Guest, Profile, Friendship, Block, RoomRecord, RoomMember, Message,
  GameSession, GameTurn, TruthQuestion, DareChallenge,
  CommunityCard,
  PlayerScore, AchievementDef, UserAchievement, Notification, Report,
  Tournament, TournamentParticipant, PasswordResetToken, AppSettings, AdminAuditLog,
};
