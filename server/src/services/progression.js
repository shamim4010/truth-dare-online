const { db } = require("../data");
const { newId } = require("../utils");

/** Achievement definitions (seeded into the DB and used by the engine). */
const ACHIEVEMENTS = [
  { key: "first-steps", name: "First Steps", description: "Play your first game", icon: "🎮" },
  { key: "first-win", name: "Champion", description: "Win your first game", icon: "🏆" },
  { key: "truth-teller", name: "Truth Teller", description: "Answer 10 Truth questions", icon: "💬" },
  { key: "daredevil", name: "Daredevil", description: "Complete 10 Dare challenges", icon: "🔥" },
  { key: "streak-3", name: "On Fire", description: "Win 3 games in a row", icon: "⚡" },
  { key: "scorer-500", name: "Point Machine", description: "Earn 500 total points", icon: "💎" },
  { key: "social-star", name: "Social Star", description: "Play a game with 6 or more players", icon: "🎉" },
];

function levelForXp(xp) {
  return Math.floor(xp / 100) + 1;
}

async function notify(userId, kind, title, body, data = {}) {
  try {
    await db.collections.notifications.create({
      _id: newId(), userId, kind, title, body, data, read: false,
    });
  } catch {
    /* notifications are best-effort */
  }
}

/**
 * Records a finished game's results into user stats, awards XP/levels/coins
 * and unlocks achievements. Called by the game engine at game end.
 * results: [{ userId, score, truths, dares, skips, won, playerCount }]
 */
async function recordGameResults(results) {
  for (const r of results) {
    const user = await db.collections.users.get(r.userId);
    if (!user) continue;
    const s = { ...(user.stats || {}) };
    s.gamesPlayed = (s.gamesPlayed || 0) + 1;
    if (r.won) {
      s.gamesWon = (s.gamesWon || 0) + 1;
      s.winStreak = (s.winStreak || 0) + 1;
      s.bestStreak = Math.max(s.bestStreak || 0, s.winStreak);
    } else {
      s.winStreak = 0;
    }
    s.truthsAnswered = (s.truthsAnswered || 0) + (r.truths || 0);
    s.daresCompleted = (s.daresCompleted || 0) + (r.dares || 0);
    s.skipsUsed = (s.skipsUsed || 0) + (r.skips || 0);
    s.totalScore = (s.totalScore || 0) + (r.score || 0);
    const xpGain = 10 + Math.floor((r.score || 0) / 2) + (r.won ? 25 : 0);
    s.xp = (s.xp || 0) + xpGain;
    s.level = levelForXp(s.xp);
    s.coins = (s.coins || 0) + Math.floor(xpGain / 5) + (r.won ? 10 : 0);
    await db.collections.users.update(user.id, { stats: s, lastSeenAt: Date.now() });

    // Achievements
    const checks = [
      ["first-steps", s.gamesPlayed >= 1],
      ["first-win", s.gamesWon >= 1],
      ["truth-teller", s.truthsAnswered >= 10],
      ["daredevil", s.daresCompleted >= 10],
      ["streak-3", (s.bestStreak || 0) >= 3],
      ["scorer-500", s.totalScore >= 500],
      ["social-star", (r.playerCount || 0) >= 6],
    ];
    for (const [key, ok] of checks) {
      if (!ok) continue;
      const existing = await db.collections.userAchievements.findOne({
        userId: user.id, achievementKey: key,
      });
      if (!existing) {
        await db.collections.userAchievements.create({
          _id: newId(), userId: user.id, achievementKey: key, unlockedAt: Date.now(),
        });
        const def = ACHIEVEMENTS.find((a) => a.key === key);
        if (def) {
          await notify(user.id, "achievement", `Achievement unlocked: ${def.name}`,
            def.description, { achievementKey: key });
        }
      }
    }
  }
}

async function seedAchievementDefs() {
  for (const def of ACHIEVEMENTS) {
    const existing = await db.collections.achievementDefs.findOne({ key: def.key });
    if (!existing) {
      await db.collections.achievementDefs.create({ _id: newId(), ...def });
    }
  }
}

module.exports = { ACHIEVEMENTS, levelForXp, notify, recordGameResults, seedAchievementDefs };
