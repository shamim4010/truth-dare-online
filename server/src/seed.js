require("dotenv").config();
const { initDb, db } = require("./data");
const { newId } = require("./utils");
const { allCards } = require("./seedData");
const { seedAchievementDefs } = require("./services/progression");

/**
 * Seed script — fills the Truth/Dare card pools and achievement definitions.
 * Usage:  npm run seed
 * Safe to re-run: existing cards (matched by English text) are skipped.
 */
(async () => {
  await initDb();
  const cards = allCards();
  let added = 0;
  for (const card of cards) {
    const coll = card.kind === "truth"
      ? db.collections.truthQuestions
      : db.collections.dareChallenges;
    const existing = await coll.findOne({ textEn: card.textEn });
    if (existing) continue;
    const { kind, ...doc } = card;
    await coll.create({ _id: newId(), ...doc });
    added++;
  }
  await seedAchievementDefs();
  const truthCount = await db.collections.truthQuestions.count({});
  const dareCount = await db.collections.dareChallenges.count({});
  console.log(`[seed] Done. Added ${added} new cards. Pool: ${truthCount} truths, ${dareCount} dares. Data layer: ${db.mode}`);
  process.exit(0);
})().catch((err) => {
  console.error("[seed] Failed:", err);
  process.exit(1);
});
