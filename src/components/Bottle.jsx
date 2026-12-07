"use client";

import Bottle2D from "./Bottle2D";

/**
 * Spin-the-bottle stage. The server picks the target; the client animates.
 * The three.js 3D board was retired (2026-12-07) — the 2D board is the
 * ONLY bottle everywhere: it carries the full behaviour (seat layout,
 * spin landing the mouth on the answerer and the back on the dealer,
 * dealer ring + "?" badge, answerer highlight, glow/rings while
 * spinning) and loads with no WebGL at all.
 */
export default function Bottle(props) {
  return <Bottle2D {...props} />;
}
