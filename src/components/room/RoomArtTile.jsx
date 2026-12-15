"use client";

import { FiMessageCircle, FiZap } from "react-icons/fi";
import { BottleMark } from "@/components/Logo";

/**
 * Room header art tile: two neon dice with the gold crown on top,
 * drawn as inline SVG (no external image) to match the reference.
 */
function RoomArtTile() {
  const die = (x, y, size, rotate, pips, fill, pip) => (
    <g transform={`translate(${x} ${y}) rotate(${rotate} ${size / 2} ${size / 2})`}>
      <rect width={size} height={size} rx={size * 0.22} fill={fill} stroke="rgba(240,171,252,.75)" strokeWidth="1.6" />
      {pips.map(([cx, cy], i) => (
        <circle key={i} cx={size * cx} cy={size * cy} r={size * 0.085} fill={pip} />
      ))}
    </g>
  );
  return (
    <div className="room-art-tile" aria-hidden>
      <BottleMark size={34} className="room-art-crown" />
      <svg viewBox="0 0 100 100" className="h-[78%] w-[78%]" aria-hidden focusable="false">
        <defs>
          <linearGradient id="dieA" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4c1d95" />
            <stop offset="1" stopColor="#1e0745" />
          </linearGradient>
          <linearGradient id="dieB" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#6d28d9" />
            <stop offset="1" stopColor="#2a0a56" />
          </linearGradient>
        </defs>
        {die(6, 34, 52, -10, [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]], "url(#dieA)", "#f0abfc")}
        {die(48, 14, 46, 12, [[0.3, 0.3], [0.7, 0.7]], "url(#dieB)", "#e9d5ff")}
      </svg>
    </div>
  );
}

/** Small line icon for a card type: ice message for Truth, flare bolt for Dare. */
function TypeIcon({ type, size = 14 }) {
  const Icon = type === "truth" ? FiMessageCircle : FiZap;
  return <Icon size={size} className="inline-block align-[-2px]" aria-hidden />;
}

export default RoomArtTile;
export { TypeIcon };
