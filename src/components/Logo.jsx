import { useId } from "react";

/**
 * App logo (user order 2026-12-15): ONLY the bottle.
 * No crown, no gems, no tile, no wordmark, no green emoji — the logo
 * is the bottle alone, in the game's purple/pink/gold colours.
 *
 * - BottleMark: the bottle glyph (the logo).
 * - LogoMark / Logo: the same bottle, nothing added.
 * - CrownMark: NOT the logo — kept only as the functional "host"
 *   indicator over a player's avatar in online rooms.
 */
export function BottleMark({ size = 34, className = "" }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const bodyId = `bottleBody${uid}`;
  return (
    <svg
      width={Math.round(size * 0.42)}
      height={size}
      viewBox="0 0 60 144"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={bodyId} x1="0" x2="1">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset=".55" stopColor="#ff2e88" />
          <stop offset="1" stopColor="#f4b53f" />
        </linearGradient>
      </defs>
      <rect x="23" y="2" width="14" height="16" rx="3" fill="#ffd93b" />
      <path
        d="M24 18 h12 v20 c0 9 14 15 14 32 v56 a14 14 0 0 1 -14 14 h-12 a14 14 0 0 1 -14 -14 V70 c0-17 14-23 14-32 z"
        fill={`url(#${bodyId})`}
      />
    </svg>
  );
}

export function LogoMark({ size = 34, className = "" }) {
  return <BottleMark size={size} className={className} />;
}

export default function Logo({ size = 34, className = "" }) {
  return <BottleMark size={size} className={className} />;
}

/** Host indicator only (avatar crown in online rooms) — not the logo. */
export function CrownMark({ size = 34, className = "" }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const goldId = `crownGold${uid}`;
  const pinkId = `crownPink${uid}`;
  return (
    <svg
      width={size}
      height={Math.round(size * 0.75)}
      viewBox="0 0 48 36"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={goldId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFE9A8" />
          <stop offset=".45" stopColor="#F5BD4F" />
          <stop offset="1" stopColor="#C07F16" />
        </linearGradient>
        <linearGradient id={pinkId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FF7AC0" />
          <stop offset="1" stopColor="#FF2E88" />
        </linearGradient>
      </defs>
      <circle cx="5" cy="9" r="3.1" fill={`url(#${goldId})`} />
      <circle cx="24" cy="5" r="3.6" fill={`url(#${goldId})`} />
      <circle cx="43" cy="9" r="3.1" fill={`url(#${goldId})`} />
      <path d="M7 27 L4.6 12.6 L15.5 19.8 L24 8.6 L32.5 19.8 L43.4 12.6 L41 27 Z" fill={`url(#${goldId})`} />
      <rect x="7" y="28.4" width="34" height="5" rx="2.5" fill={`url(#${goldId})`} />
      <circle cx="24" cy="21.4" r="2.6" fill={`url(#${pinkId})`} />
      <circle cx="23.2" cy="20.6" r="0.9" fill="#fff" opacity="0.85" />
      <circle cx="14.5" cy="23.2" r="1.15" fill="#FF7AC0" opacity="0.9" />
      <circle cx="33.5" cy="23.2" r="1.15" fill="#FF7AC0" opacity="0.9" />
    </svg>
  );
}
