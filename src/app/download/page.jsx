import "./download.css";
import { FiDownload, FiEye, FiGlobe, FiPlay, FiRefreshCw, FiRotateCcw, FiShield, FiThumbsUp } from "react-icons/fi";

/**
 * Public download landing page for the Android app.
 *
 * Deliberately outside the app shell: the navbar, feature strip and
 * tab bar all skip this route, and the page brings its own restrained
 * charcoal + white + violet styling (download.css) instead of the
 * game's theme. No login, no client state — pure static markup.
 *
 * The APK button points at the permanent GitHub Release asset for
 * v1.0; the Play button stays badged "Coming Soon" until the store
 * listing exists.
 */
const APK_URL = "https://github.com/shamim4010/truth-dare-online/releases/download/v1.0/truth-dare.apk";

export const metadata = {
  title: "Download the Android App",
  description: "Get the Truth & Dare Android app — the multiplayer truth-or-dare party game. 2–12 players, 10 modes, live voting. Free APK download.",
};

const STATS = [
  { num: "2–12", label: "Players per room" },
  { num: "10", label: "Game modes" },
  { num: "Live", label: "Answer voting" },
  { num: "Free", label: "No cost, ever" },
];

const FEATURES = [
  { icon: FiRefreshCw, title: "Dealer & Bottle Spin", text: "One dealer runs the round — the bottle picks who answers." },
  { icon: FiThumbsUp, title: "Live Answer Voting", text: "Everyone votes on every answer, as it happens." },
  { icon: FiEye, title: "Watch as Spectator", text: "Drop into any public room and watch the game unfold." },
  { icon: FiRotateCcw, title: "Reconnect, Keep Your Seat", text: "Connection dropped? Your seat waits 3 minutes for you." },
  { icon: FiGlobe, title: "English + Bangla", text: "The full game in English or বাংলা — your choice." },
  { icon: FiShield, title: "Report & Safety", text: "Report players, block strangers, play safe." },
];

const STEPS = [
  { title: "Create a room", text: "Open a room in seconds and share the code with friends." },
  { title: "Spin the bottle", text: "The bottle lands on a player — the dealer deals the card." },
  { title: "Truth or Dare", text: "Answer, prove it, and let the room vote on your answer." },
];

const MODES = [
  "Classic", "Friends Only", "Party", "Funny", "Couples",
  "Challenge", "Random Multiplayer", "Custom", "Solo Practice", "Adult",
];

function DownloadButtons() {
  return (
    <div className="dl-actions">
      <a className="dl-btn dl-btn-primary" href={APK_URL}>
        <FiDownload aria-hidden="true" /> Download APK
      </a>
      <span className="dl-btn dl-btn-play" aria-disabled="true">
        <FiPlay aria-hidden="true" /> Google Play <span className="dl-soon">Coming Soon</span>
      </span>
    </div>
  );
}

/** Pure CSS/SVG phone mockup: a stylised live room — seats around a
 *  bottle, with the purple-neon truth card in front. No images. */
function PhoneMockup() {
  return (
    <div className="dl-phone-wrap" aria-hidden="true">
      <div className="dl-phone">
        <div className="dl-phone-notch" />
        <div className="dl-phone-screen">
          <div className="dl-ph-top">
            <span className="dl-ph-live" /> Live room · 6 players
          </div>
          <div className="dl-ph-stage">
            <span className="dl-ph-seat dl-ph-seat-1" />
            <span className="dl-ph-seat dl-ph-seat-2" />
            <span className="dl-ph-seat dl-ph-seat-3 is-active" />
            <span className="dl-ph-seat dl-ph-seat-4" />
            <span className="dl-ph-seat dl-ph-seat-5" />
            <span className="dl-ph-seat dl-ph-seat-6" />
            <svg className="dl-ph-bottle" viewBox="0 0 48 96" focusable="false">
              <path d="M20 4h8v10l5 8v66a6 6 0 0 1-6 6h-6a6 6 0 0 1-6-6V22l5-8V4z" fill="#8b5cf6" opacity="0.92" />
              <rect x="19" y="0" width="10" height="6" rx="2" fill="#a78bfa" />
              <path d="M18 30v52a4 4 0 0 0 4 4h1V30h-5z" fill="#ffffff" opacity="0.16" />
            </svg>
          </div>
          <div className="dl-ph-card">
            <span className="dl-ph-card-tag">Truth</span>
            <p className="dl-ph-card-q">What is the funniest thing you have ever done in public?</p>
            <div className="dl-ph-card-actions">
              <span className="dl-ph-pill dl-ph-pill-primary">Answer</span>
              <span className="dl-ph-pill">Vote</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DownloadPage() {
  return (
    <>
      <div className="dl-bg" aria-hidden="true" />
      <div className="dl-page">
        {/* Hero */}
        <header className="dl-hero">
          <div className="dl-hero-icon-tile">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="dl-hero-icon" src="/icon-512.png" alt="Truth & Dare app icon" width="112" height="112" />
          </div>
          <h1 className="dl-title">Truth &amp; Dare</h1>
          <p className="dl-tagline">The multiplayer truth-or-dare party game — spin the bottle, take the dare, play live with friends.</p>
          <DownloadButtons />
          <p className="dl-hero-note">Free · Android 7.0+ · 1.8 MB</p>
          <PhoneMockup />
        </header>

        {/* Stats */}
        <section className="dl-stats" aria-label="Game facts">
          {STATS.map((s) => (
            <div key={s.label}>
              <div className="dl-stat-num">{s.num}</div>
              <div className="dl-stat-label">{s.label}</div>
            </div>
          ))}
        </section>

        {/* Features */}
        <section className="dl-section">
          <p className="dl-eyebrow">Features</p>
          <h2>Built for game night</h2>
          <p className="dl-section-sub">Everything a real adda needs — nothing it doesn&apos;t.</p>
          <div className="dl-grid">
            {FEATURES.map((f) => (
              <article className="dl-card" key={f.title}>
                <div className="dl-card-icon"><f.icon aria-hidden="true" /></div>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section className="dl-section">
          <p className="dl-eyebrow">Gameplay</p>
          <h2>How it works</h2>
          <div className="dl-grid">
            {STEPS.map((s, i) => (
              <article className="dl-card" key={s.title}>
                <span className="dl-step-num">{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Modes */}
        <section className="dl-section">
          <p className="dl-eyebrow">Modes</p>
          <h2>10 ways to play</h2>
          <p className="dl-section-sub">One room, ten moods — from cosy to chaotic.</p>
          <div className="dl-modes">
            {MODES.map((m) => (
              <span className="dl-mode" key={m}>{m}{m === "Adult" ? <em>18+</em> : null}</span>
            ))}
          </div>
        </section>

        {/* Download */}
        <section className="dl-section dl-download">
          <p className="dl-eyebrow">Get the app</p>
          <h2>Take the game anywhere</h2>
          <p className="dl-section-sub">Install Truth &amp; Dare on your Android phone and take the game anywhere.</p>
          <DownloadButtons />
          <p className="dl-install-hint">Android 7.0+ · 1.8 MB · Free. After downloading, open the file and allow “Install unknown apps” if Android asks.</p>
        </section>

        {/* Footer */}
        <footer className="dl-footer">
          <p className="dl-footer-brand">Truth &amp; Dare</p>
          <p>Play together, anywhere.</p>
          <p><a href="/">Play in your browser instead →</a></p>
          <p className="dl-footer-fine">© 2026 Truth &amp; Dare</p>
        </footer>
      </div>
    </>
  );
}
