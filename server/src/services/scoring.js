/**
 * Scoring engine. Pure functions, server-authoritative: the client only ever
 * receives the result and the breakdown (for display).
 *
 * Old rule: every accepted card = +5, skip = -5.
 * New rule: accepted card = base for difficulty + bonuses, capped.
 *
 *   base       easy 4 · medium 5 · hard 7 · custom card 5
 *   video      +1  video-proof dare (more effort than a photo or voice note)
 *   twist      +2  dare that carried a Twist
 *   streak     +1/+2/+3  for the 2nd/3rd/4th+ completed turn in a row
 *   quick      +2  answered fast (first 35% of the timer, or within 25s when
 *                  there is no timer — then +1)
 *   comeback   +2  last place, 3+ players, 10+ points behind the leader
 *
 *   skip       first skip -2, later skips -5 (and the streak resets)
 *   timeout    0 points, streak resets
 *
 * A single turn can never award more than MAX_TURN_POINTS.
 */

const BASE = { easy: 4, medium: 5, hard: 7 };
const CUSTOM_BASE = 5;
const MAX_TURN_POINTS = 14;
const QUICK_NO_TIMER_MS = 25_000;
const QUICK_TIMER_FRACTION = 0.35;
const COMEBACK_GAP = 10;

const SKIP_FIRST = -2;
const SKIP_LATER = -5;

/**
 * Points for an ACCEPTED submission.
 * input: {
 *   card: { type, difficulty, source, twistBonus, answerMedium },
 *   player: { score, streak }, players: [{ score }],
 *   turnTimerSec, answerStartedAt, submittedAt
 * }
 * returns { points, breakdown: [{ key, points }], streak }
 */
function awardForAccept(input) {
  const { card, player, players = [], turnTimerSec = 0, answerStartedAt = 0, submittedAt = Date.now() } = input;
  const breakdown = [];
  const add = (key, points) => { if (points) breakdown.push({ key, points }); };

  const isCustom = !card || card.source === "custom" || !BASE[card.difficulty];
  add(isCustom ? "custom" : card.difficulty, isCustom ? CUSTOM_BASE : BASE[card.difficulty]);

  if (card && card.type === "dare" && card.answerMedium === "video") add("video", 1);
  if (card && card.twistBonus) add("twist", card.twistBonus);

  const prevStreak = player.streak || 0;
  const newStreak = prevStreak + 1;
  if (prevStreak >= 1) add("streak", Math.min(3, prevStreak));

  if (answerStartedAt) {
    const elapsed = Math.max(0, submittedAt - answerStartedAt);
    if (turnTimerSec > 0) {
      if (elapsed <= turnTimerSec * 1000 * QUICK_TIMER_FRACTION) add("quick", 2);
    } else if (elapsed <= QUICK_NO_TIMER_MS) {
      add("quick", 1);
    }
  }

  if (players.length >= 3) {
    const scores = players.map((p) => p.score || 0);
    const leader = Math.max(...scores);
    const lowest = Math.min(...scores);
    const mine = player.score || 0;
    if (mine === lowest && leader - mine >= COMEBACK_GAP) add("comeback", 2);
  }

  let points = breakdown.reduce((s, b) => s + b.points, 0);
  if (points > MAX_TURN_POINTS) {
    breakdown.push({ key: "cap", points: MAX_TURN_POINTS - points });
    points = MAX_TURN_POINTS;
  }
  return { points, breakdown, streak: newStreak };
}

/** Points for a manual skip. Forced skips (host / disconnect) cost nothing. */
function awardForSkip({ player, forced = false }) {
  if (forced) return { points: 0, breakdown: [], streak: 0 };
  const points = (player.skipsUsed || 0) <= 1 ? SKIP_FIRST : SKIP_LATER; // skipsUsed already incremented
  return { points, breakdown: [{ key: "skip", points }], streak: 0 };
}

/** Fun end-of-game titles, derived from the round data. */
function computeTitles(players) {
  const titles = [];
  const best = (field, min = 1) => {
    let top = null;
    for (const p of players) {
      const v = p[field] || 0;
      if (v >= min && (!top || v > top[field])) top = p;
    }
    return top;
  };
  const truthKing = best("truths", 2);
  const daredevil = best("dares", 2);
  const streaker = best("bestStreak", 3);
  const quick = best("quickAnswers", 2);
  if (truthKing) titles.push({ key: "truthKing", userId: truthKing.userId, value: truthKing.truths });
  if (daredevil) titles.push({ key: "daredevil", userId: daredevil.userId, value: daredevil.dares });
  if (streaker) titles.push({ key: "streaker", userId: streaker.userId, value: streaker.bestStreak });
  if (quick) titles.push({ key: "quick", userId: quick.userId, value: quick.quickAnswers });
  return titles;
}

module.exports = {
  BASE, MAX_TURN_POINTS, SKIP_FIRST, SKIP_LATER,
  awardForAccept, awardForSkip, computeTitles,
};
