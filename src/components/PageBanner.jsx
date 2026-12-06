/**
 * PageBanner — the per-screen anime artwork strip.
 * Renders the screen's anime art (from anime-art.css variables) as a
 * rounded, neon-bordered banner at the top of a page. Purely decorative:
 * the page keeps its own title and content below/overlapping it.
 * `art` picks the scene: watch | leaderboard | friends | profile | cozy | hero.
 * `overlap` pulls the following content up over the banner's lower edge.
 */
export default function PageBanner({ art, overlap = false }) {
  return (
    <div
      aria-hidden
      className={`page-banner page-banner--${art}${overlap ? " page-banner--overlap" : ""}`}
    />
  );
}
