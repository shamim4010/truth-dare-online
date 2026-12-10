import "./download.css";
import DownloadContent from "./DownloadContent";

/**
 * Public download page for the Android app.
 *
 * Deliberately outside the app shell: the navbar, feature strip and
 * tab bar all skip this route, and the page brings its own restrained
 * charcoal + white + violet styling (download.css) instead of the
 * game's theme.
 *
 * This file stays a server component so it can export metadata; the
 * visible page lives in DownloadContent (a client component) because
 * the EN | বাংলা toggle switches the full copy client-side. English
 * is the default language.
 */
export const metadata = {
  title: "Truth & Dare — Download for Android",
  description: "Download Truth & Dare for Android. A multiplayer truth or dare game for 2–12 players, with dealer-dealt cards and live voting. Free.",
};

export default function DownloadPage() {
  return <DownloadContent />;
}
