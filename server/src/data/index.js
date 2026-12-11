const mongoose = require("mongoose");
const config = require("../config");
const { newId, matches, sortDocs } = require("../utils");
const models = require("../models");

/**
 * Data layer.
 *
 * Every collection exposes the same async interface:
 *   create(doc)            -> stored doc (adds id/_id/createdAt/updatedAt)
 *   get(id)                -> doc | null
 *   findOne(filter)        -> doc | null
 *   find(filter, options)  -> docs[]   options: { sort: {field: 1|-1}, limit, skip }
 *   update(id, patch)      -> updated doc | null
 *   remove(id)             -> boolean
 *   count(filter)          -> number
 *
 * Filters are plain equality/operator objects ($in, $ne, $gte, $lte, $gt, $lt,
 * $nin, $exists) understood by both implementations.
 *
 * If MONGODB_URI is set, Mongoose models back the collections. Otherwise an
 * in-memory implementation is used (development fallback — data is lost on
 * restart). Production must set MONGODB_URI.
 */

const COLLECTIONS = {
  users: models.User,
  guests: models.Guest,
  profiles: models.Profile,
  friendships: models.Friendship,
  blocks: models.Block,
  roomRecords: models.RoomRecord,
  roomMembers: models.RoomMember,
  messages: models.Message,
  sessions: models.GameSession,
  turns: models.GameTurn,
  truthQuestions: models.TruthQuestion,
  dareChallenges: models.DareChallenge,
  communityCards: models.CommunityCard,
  scores: models.PlayerScore,
  achievementDefs: models.AchievementDef,
  userAchievements: models.UserAchievement,
  notifications: models.Notification,
  reports: models.Report,
  tournaments: models.Tournament,
  participants: models.TournamentParticipant,
  passwordResetTokens: models.PasswordResetToken,
  appSettings: models.AppSettings,
  adminAuditLogs: models.AdminAuditLog,
};

// ---------------- In-memory implementation ----------------

class MemoryCollection {
  constructor() {
    this.docs = new Map();
  }
  async create(doc) {
    const now = Date.now();
    const stored = {
      ...doc,
      _id: doc._id || doc.id || newId(),
      createdAt: doc.createdAt || now,
      updatedAt: now,
    };
    stored.id = stored._id;
    this.docs.set(stored._id, stored);
    return { ...stored };
  }
  async get(id) {
    const d = this.docs.get(id);
    return d ? { ...d } : null;
  }
  async findOne(filter = {}) {
    for (const d of this.docs.values()) {
      if (matches(d, filter)) return { ...d };
    }
    return null;
  }
  async find(filter = {}, options = {}) {
    let out = [...this.docs.values()].filter((d) => matches(d, filter));
    out = sortDocs(out, options.sort);
    if (options.skip) out = out.slice(options.skip);
    if (options.limit) out = out.slice(0, options.limit);
    return out.map((d) => ({ ...d }));
  }
  async update(id, patch) {
    const d = this.docs.get(id);
    if (!d) return null;
    const next = { ...d, ...patch, updatedAt: Date.now() };
    next.id = next._id;
    this.docs.set(id, next);
    return { ...next };
  }
  async remove(id) {
    return this.docs.delete(id);
  }
  async count(filter = {}) {
    let n = 0;
    for (const d of this.docs.values()) if (matches(d, filter)) n++;
    return n;
  }
}

// ---------------- Mongo implementation ----------------

function normalize(doc) {
  if (!doc) return null;
  const obj = doc.toObject ? doc.toObject() : { ...doc };
  obj.id = obj._id;
  return obj;
}

class MongoCollection {
  constructor(model) {
    this.model = model;
  }
  async create(doc) {
    const { id, ...rest } = doc;
    const _id = doc._id || id || newId();
    const created = await this.model.create({ ...rest, _id });
    return normalize(created);
  }
  async get(id) {
    return normalize(await this.model.findById(id).exec());
  }
  async findOne(filter = {}) {
    return normalize(await this.model.findOne(filter).exec());
  }
  async find(filter = {}, options = {}) {
    let q = this.model.find(filter);
    if (options.sort) q = q.sort(options.sort);
    if (options.skip) q = q.skip(options.skip);
    if (options.limit) q = q.limit(options.limit);
    const docs = await q.exec();
    return docs.map(normalize);
  }
  async update(id, patch) {
    const { id: _drop, _id: _drop2, ...rest } = patch;
    const updated = await this.model
      .findByIdAndUpdate(id, { ...rest, updatedAt: Date.now() }, { new: true })
      .exec();
    return normalize(updated);
  }
  async remove(id) {
    const res = await this.model.findByIdAndDelete(id).exec();
    return Boolean(res);
  }
  async count(filter = {}) {
    return this.model.countDocuments(filter).exec();
  }
}

// ---------------- Selection ----------------

const db = { mode: "memory", collections: {} };
for (const name of Object.keys(COLLECTIONS)) {
  db.collections[name] = new MemoryCollection();
}

// ---------------- Account helpers ----------------
// Registered accounts live in `users`, guest accounts in `guests`. Code that
// works with "an account" regardless of kind (auth lookup, stats updates,
// profiles, moderation) goes through these helpers so a guest id and a user
// id both resolve — while writes always land in the collection the account
// actually belongs to.

db.getAccount = async (id) => {
  if (!id) return null;
  return (await db.collections.users.get(id)) || (await db.collections.guests.get(id));
};

db.updateAccount = async (id, patch) => {
  if (!id) return null;
  const updated = await db.collections.users.update(id, patch);
  if (updated) return updated;
  return db.collections.guests.update(id, patch);
};

db.findAccountByUsernameLower = async (usernameLower) => {
  if (!usernameLower) return null;
  return (
    (await db.collections.users.findOne({ usernameLower })) ||
    (await db.collections.guests.findOne({ usernameLower }))
  );
};

/**
 * One-time, idempotent data migration for the users/guests split:
 *  - moves legacy guest accounts (previously stored in `users` with
 *    isGuest: true) into the dedicated `guests` collection, preserving ids
 *    and all fields, then removes them from `users`;
 *  - backfills `usernameLower` on any registered account missing it, so
 *    login-by-username works for every pre-existing account;
 *  - makes sure the unique indexes exist (Mongo mode). Index problems are
 *    logged, never fatal — the API-level checks still enforce uniqueness.
 * Safe to run on every boot: after the first run there is nothing to move.
 */
async function migrateGuests() {
  try {
    const legacyGuests = await db.collections.users.find({ isGuest: true });
    let moved = 0;
    for (const guest of legacyGuests) {
      const existing = await db.collections.guests.get(guest.id);
      if (!existing) await db.collections.guests.create({ ...guest });
      await db.collections.users.remove(guest.id);
      moved += 1;
    }
    if (moved) {
      console.log(`[db] Migrated ${moved} guest account(s) from users -> guests.`);
    }
    const registered = await db.collections.users.find({});
    let backfilled = 0;
    for (const user of registered) {
      if (!user.usernameLower && user.username) {
        await db.collections.users.update(user.id, {
          usernameLower: user.username.toLowerCase(),
        });
        backfilled += 1;
      }
    }
    if (backfilled) {
      console.log(`[db] Backfilled usernameLower on ${backfilled} account(s).`);
    }
    if (db.mode === "mongo") {
      for (const model of [models.User, models.Guest, models.CommunityCard]) {
        try {
          await model.createIndexes();
        } catch (err) {
          console.warn(`[db] Index creation warning (${model.modelName}): ${err.message}`);
        }
      }
    }
  } catch (err) {
    console.error("[db] Guest migration failed:", err.message);
  }
}

async function initDb() {
  if (!config.mongoUri) {
    if (config.nodeEnv === "production") {
      throw new Error("MONGODB_URI is required in production; refusing to start with volatile in-memory storage.");
    }
    console.log("[db] MONGODB_URI not set — using in-memory data layer (development only).");
    db.mode = "memory";
    return db;
  }
  try {
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });
    for (const [name, model] of Object.entries(COLLECTIONS)) {
      db.collections[name] = new MongoCollection(model);
    }
    db.mode = "mongo";
    console.log("[db] Connected to MongoDB.");
  } catch (err) {
    console.error("[db] MongoDB connection failed:", err.message);
    if (config.nodeEnv === "production") throw err;
    console.warn("[db] Development fallback: using volatile in-memory storage.");
    db.mode = "memory";
  }
  return db;
}

module.exports = { db, initDb, migrateGuests };
