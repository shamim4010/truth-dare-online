/**
 * Community-fed random pool (user order, 2026-12-07).
 *
 * When a dealer deals a CUSTOM card in a PUBLIC room, the dealt card is
 * captured here so it can be drawn later as a Random card — the pool
 * keeps growing from real games ("add hote thakbe"). Private rooms
 * never feed the pool.
 *
 * Capture rules:
 *  - Only at the moment the custom card is actually DEALT (dealCustom),
 *    never from a draft or a random preview.
 *  - NO DUPLICATES: the text is normalised (trim, collapse whitespace,
 *    lowercase, strip trailing punctuation) and stored once per
 *    (normalizedText, kind, language). A Mongo unique index on the same
 *    triple is the production backstop. Cards that merely repeat a
 *    CURATED pool card (either language version) are not stored either.
 *  - Junk filter: a text containing a slur/abuse word from the shared
 *    blocklist is skipped. Every failure path is silent — capturing a
 *    card must never error or delay the game it came from.
 *  - Adult segregation is stamped at capture: a card dealt in an
 *    "adult" mode room is adult:true and can only ever be drawn in
 *    adult rooms; cards from non-adult rooms are adult:false and are
 *    the only community cards non-adult rooms can draw.
 *
 * Draw side: game.js drawFromPool asks communityCandidates() for the
 * cards eligible in the current room — matching kind, the room's adult
 * flag, the draw language (a card stored from a "mixed" room serves
 * both languages; "en"/"bn" cards serve only their own), and the
 * mode-category profile (each captured card carries ONE category taken
 * from its origin room's profile, so it is eligible exactly where a
 * curated card of that category would be).
 */

const crypto = require("crypto");
const { db } = require("../data");
const { newId, containsProfanity } = require("../utils");
const appSettings = require("./appSettings");

const PROOF_TYPES = ["photo", "video", "voice"];

/**
 * Canonical form for duplicate detection: lowercase, whitespace
 * collapsed, surrounding spaces and trailing punctuation (including the
 * Bangla danda) stripped. "What is this?" / " what  IS this " /
 * "What is this" all normalise to the same key.
 */
function normalizeCardText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[\s.!?…।,;:"'""''«»()\[\]{}<>*]+$/u, "")
    .trim();
}

/** Normalised texts of every curated card of a kind (both languages). */
async function curatedKeys(kind) {
  const coll = kind === "truth" ? db.collections.truthQuestions : db.collections.dareChallenges;
  const docs = await coll.find({});
  const keys = new Set();
  for (const doc of docs) {
    const enKey = normalizeCardText(doc.textEn);
    if (enKey) keys.add(enKey);
    const bnKey = normalizeCardText(doc.textBn);
    if (bnKey) keys.add(bnKey);
  }
  return keys;
}

/**
 * Try to store a just-dealt custom card. `cats` is the origin room's
 * mode-category profile (categoriesFor(room), passed in by game.js to
 * avoid a require cycle). Resolves true when a new card was stored,
 * false when it was skipped for any reason. NEVER throws.
 */
async function captureCommunityCard(room, card, rawText, cats) {
  try {
    // Admin master switch for the community pool (advanced settings).
    if (!appSettings.getSettings().communityPoolEnabled) return false;
    if (!room || room.isPublic !== true) return false;
    if (!card || (card.type !== "truth" && card.type !== "dare")) return false;
    const text = String(card.text || "").trim();
    // Same sanity window dealCustom enforces on custom cards.
    if (text.length < 3 || text.length > 300) return false;
    // Blocklist runs on the RAW text: the dealt text is profanity-masked,
    // and a masked slur must not slip into the pool as asterisks.
    if (containsProfanity(rawText || text) || containsProfanity(text)) return false;

    const kind = card.type;
    const mode = (room.settings && room.settings.mode) || "classic";
    const adult = mode === "adult";
    const language = ["en", "bn", "mixed"].includes(room.settings && room.settings.language)
      ? room.settings.language
      : "mixed";
    const normalizedText = normalizeCardText(text);
    if (!normalizedText) return false;

    // Dedupe against the curated pool (a community copy of a built-in
    // card adds nothing) and against the community pool itself.
    if ((await curatedKeys(kind)).has(normalizedText)) return false;
    const existing = await db.collections.communityCards.findOne({ normalizedText, kind, language });
    if (existing) return false;

    const profile = Array.isArray(cats) && cats.length ? cats : ["random"];
    const category = profile[crypto.randomInt(0, profile.length)];
    await db.collections.communityCards.create({
      _id: newId(),
      textEn: text,
      textBn: "",
      normalizedText,
      kind,
      category,
      difficulty: "medium",
      proofType: PROOF_TYPES.includes(card.proofType) ? card.proofType : "photo",
      mode,
      language,
      adult,
      active: true,
      source: "community",
    });
    return true;
  } catch {
    // Duplicate-key races (Mongo unique index) and any storage hiccup
    // land here: the game flow is never affected by pool capture.
    return false;
  }
}

/**
 * Community cards eligible for a draw: matching kind and adult flag,
 * the draw language (or stored from a mixed-language room), and a
 * category inside the room's mode-category profile.
 */
async function communityCandidates({ kind, adult, lang, cats }) {
  const docs = await db.collections.communityCards.find({ kind, adult: Boolean(adult), active: true });
  return docs.filter(
    (c) => (c.language === lang || c.language === "mixed") && (!cats || cats.includes(c.category))
  );
}

module.exports = { normalizeCardText, captureCommunityCard, communityCandidates };
