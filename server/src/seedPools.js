const { db } = require("./data");
const { newId } = require("./utils");
const { allCards } = require("./seedData");

/** Inserts any seed cards that are missing (matched by English text). */
async function seedPoolsIfEmpty() {
  const truthCount = await db.collections.truthQuestions.count({});
  const dareCount = await db.collections.dareChallenges.count({});
  if (truthCount > 0 && dareCount > 0) return { added: 0 };
  let added = 0;
  for (const card of allCards()) {
    const coll = card.kind === "truth"
      ? db.collections.truthQuestions
      : db.collections.dareChallenges;
    const existing = await coll.findOne({ textEn: card.textEn });
    if (existing) continue;
    const { kind, ...doc } = card;
    await coll.create({ _id: newId(), ...doc });
    added++;
  }
  if (added) console.log(`[seed] Auto-seeded ${added} cards into empty pools.`);
  return { added };
}

module.exports = { seedPoolsIfEmpty };
