"use client";

/**
 * Anime banner strip for the Midnight theme (user order 2026-12-11:
 * upgrade the new theme and put the anime banners back, like the old
 * Classic theme had). The artwork is the recovered Classic per-screen
 * art, shipped as base64 CSS variables from src/app/banner-*.css —
 * each page imports only its own banner file, so no page pays for
 * another screen's art.
 *
 * Classic is untouched: .anime-banner is display:none unless
 * html[data-apptheme="midnight"] (see globals.css), so in Classic
 * this renders nothing and takes no space.
 *
 * variant: "watch" | "friends" | "cozy" | "trophy"
 * title/subtitle are optional overlay text (already-localised strings
 * passed by the page); the art itself is decorative.
 */
export default function AnimeBanner({ variant, title, subtitle }) {
  return (
    <div className={`anime-banner anime-banner--${variant}`} aria-hidden={!title}>
      <div className="anime-banner-art" aria-hidden />
      {(title || subtitle) && (
        <div className="anime-banner-copy">
          {title && <p className="anime-banner-title">{title}</p>}
          {subtitle && <p className="anime-banner-sub">{subtitle}</p>}
        </div>
      )}
    </div>
  );
}
