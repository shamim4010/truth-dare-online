import { FiAward, FiFeather, FiHeart, FiMusic, FiShuffle, FiSliders, FiSmile, FiStar, FiTarget, FiUser, FiUsers, FiZap } from "react-icons/fi";

/**
 * The ONE canonical game-mode list for the whole client.
 *
 * Every surface that names a mode consumes this module — the
 * create-room mode pills (CreateRoomModal), the room settings mode
 * select (MODE_IDS), the dashboard mode cards (HOME_MODES) and the
 * create-room intensity presets (MODE_PRESETS) — so the ten modes can
 * never drift apart between screens again. Keep in sync with
 * MODE_CATEGORIES on the server (server/src/socket/game.js). "adult"
 * is the 18+ mode and is badged as such wherever it is offered.
 */
export const MODES = [
  { value: "classic", labelKey: "mode.classic", icon: FiAward, accent: "yellow" },
  { value: "friends", labelKey: "mode.friends", icon: FiUsers, accent: "teal" },
  { value: "party", labelKey: "mode.party", icon: FiMusic, accent: "pink" },
  { value: "funny", labelKey: "mode.funny", icon: FiSmile, accent: "yellow" },
  { value: "couples", labelKey: "mode.couples", icon: FiHeart, accent: "magenta" },
  { value: "challenge", labelKey: "mode.challenge", icon: FiZap, accent: "pink" },
  { value: "random", labelKey: "mode.random", icon: FiShuffle, accent: "teal" },
  { value: "custom", labelKey: "mode.custom", icon: FiSliders, accent: "violet" },
  { value: "solo", labelKey: "mode.solo", icon: FiUser, accent: "teal" },
  { value: "adult", labelKey: "mode.adult", icon: FiStar, accent: "magenta" },
];

/** Just the mode ids, in canonical order (room settings select). */
export const MODE_IDS = MODES.map((m) => m.value);

const modeById = (id) => MODES.find((m) => m.value === id);

/**
 * Intensity presets for the create-room "Modes" grid (ModeGrid): each
 * preset is only a mode + difficulty pair applied to the room settings
 * — no gameplay categories of their own.
 */
export const MODE_PRESETS = [
  { id: "soft", icon: FiFeather, accent: "teal", mode: "classic", difficulty: "easy" },
  { id: "fun", icon: FiSmile, accent: "yellow", mode: "funny", difficulty: "mixed" },
  { id: "hard", icon: FiZap, accent: "pink", mode: "challenge", difficulty: "medium" },
  { id: "extreme", icon: FiTarget, accent: "magenta", mode: "challenge", difficulty: "hard" },
];

/**
 * The dashboard's three featured mode cards. Presentation fields
 * (icon / accent / difficulty / blurb key) live here; the title key is
 * derived from the canonical MODES entry so it cannot drift.
 */
export const HOME_MODES = [
  { id: "classic", icon: FiAward, accent: "yellow", mode: "classic", difficulty: "easy", subKey: "preset.softDesc" },
  { id: "funny", icon: FiSmile, accent: "pink", mode: "funny", difficulty: "mixed", subKey: "preset.funDesc" },
  { id: "challenge", icon: FiZap, accent: "teal", mode: "challenge", difficulty: "hard", subKey: "preset.extremeDesc" },
].map((card) => ({ ...card, titleKey: modeById(card.mode).labelKey }));
