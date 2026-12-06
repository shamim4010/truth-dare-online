import { useId } from "react";

/**
 * The TRUTH & DARE brand mark: a gold-gradient crown (the concept's
 * crown-topped wordmark) with a pink centre gem. Drawn as pure SVG paths
 * so it stays sharp from the 34px navbar tile down to favicon size.
 *
 * - CrownMark: the bare crown glyph.
 * - LogoMark:  the crown inside a rounded neon tile (compact spots).
 * - Logo:      mark + "TRUTH & DARE" wordmark (& in a pink gradient);
 *              `stacked` puts the crown above the text, concept-style.
 */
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
      {/* tip jewels */}
      <circle cx="5" cy="9" r="3.1" fill={`url(#${goldId})`} />
      <circle cx="24" cy="5" r="3.6" fill={`url(#${goldId})`} />
      <circle cx="43" cy="9" r="3.1" fill={`url(#${goldId})`} />
      {/* crown body */}
      <path
        d="M7 27 L4.6 12.6 L15.5 19.8 L24 8.6 L32.5 19.8 L43.4 12.6 L41 27 Z"
        fill={`url(#${goldId})`}
      />
      {/* base band */}
      <rect x="7" y="28.4" width="34" height="5" rx="2.5" fill={`url(#${goldId})`} />
      {/* gems: pink centre, soft pink sides */}
      <circle cx="24" cy="21.4" r="2.6" fill={`url(#${pinkId})`} />
      <circle cx="23.2" cy="20.6" r="0.9" fill="#fff" opacity="0.85" />
      <circle cx="14.5" cy="23.2" r="1.15" fill="#FF7AC0" opacity="0.9" />
      <circle cx="33.5" cy="23.2" r="1.15" fill="#FF7AC0" opacity="0.9" />
    </svg>
  );
}

export function LogoMark({ size = 34, className = "" }) {
  return (
    <span
      className={`logo-tile ${className}`}
      style={{ width: size, height: size, borderRadius: Math.max(8, Math.round(size * 0.32)) }}
      aria-hidden="true"
    >
      <CrownMark size={Math.round(size * 0.72)} />
    </span>
  );
}

export default function Logo({ size = 34, stacked = false, className = "" }) {
  if (stacked) {
    return (
      <span className={`inline-flex flex-col items-center gap-2 ${className}`}>
        <CrownMark size={46} />
        <span className="font-extrabold tracking-tight">
          TRUTH <span className="logo-amp">&amp;</span> DARE
        </span>
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark size={size} />
      <span>
        TRUTH <span className="logo-amp">&amp;</span> DARE
      </span>
    </span>
  );
}
