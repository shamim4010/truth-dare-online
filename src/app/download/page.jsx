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

export default function DownloadPage() {
  return (
    <>
      <div className="dl-bg" aria-hidden="true" />
      <div className="dl-page">
        {/* Hero */}
        <header className="dl-hero">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="dl-hero-icon" src="/icon-512.png" alt="Truth & Dare app icon" width="112" height="112" />
          <h1>Truth &amp; Dare</h1>
          <p className="dl-tagline">The multiplayer truth-or-dare party game — spin the bottle, take the dare, play live with friends.</p>
          <DownloadButtons />
          <p className="dl-hero-note">Free · Android 7.0+ · 1.8 MB</p>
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
          <h2>Get the app</h2>
          <p className="dl-section-sub">Install Truth &amp; Dare on your Android phone and take the game anywhere.</p>
          <DownloadButtons />
          <p className="dl-install-hint">Android 7.0+ · 1.8 MB · Free. After downloading, open the file and allow “Install unknown apps” if Android asks.</p>
        </section>

        {/* Footer */}
        <footer className="dl-footer">
          <p>Truth &amp; Dare — play together, anywhere.</p>
          <p><a href="/">Play in your browser instead →</a></p>
          <p>© 2026 Truth &amp; Dare</p>
        </footer>
      </div>
    </>
  );
}
