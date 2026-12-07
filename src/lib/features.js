/**
 * Feature switches shared by the whole client.
 *
 * POINTS_ENABLED — the points / leaderboard system is TEMPORARILY OFF
 * (user's order, 2026-12-07: Truth & Dare is a friends' hangout game and
 * points felt out of place). While false, the UI hides every points
 * surface: scoreboard points, award breakdowns, win targets, the
 * leaderboard nav/tab, and points-derived profile/dashboard stats. All
 * stored data (scores, XP, levels, coins, achievements) is untouched.
 *
 * To bring points back: set this to true AND set POINTS_ENABLED=true in
 * the server environment (server/src/config.js reads the same-named env
 * var; the server awards no points and ends no game by score while off).
 */
export const POINTS_ENABLED = false;
