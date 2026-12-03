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
  profiles: models.Profile,
  friendships: models.Friendship,
  blocks: models.Block,
  roomRecords: models.RoomRecord,
  roomMembers: models.RoomMember,
  messages: models.Message,
  conversations: models.Conversation,
  sessions: models.GameSession,
  turns: models.GameTurn,
  truthQuestions: models.TruthQuestion,
  dareChallenges: models.DareChallenge,
  scores: models.PlayerScore,
  achievementDefs: models.AchievementDef,
  userAchievements: models.UserAchievement,
  notifications: models.Notification,
  reports: models.Report,
  tournaments: models.Tournament,
  participants: models.TournamentParticipant,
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

module.exports = { db, initDb };
