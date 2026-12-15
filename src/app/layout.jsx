import "./globals.css";
import "./globals-2.css";
import "./globals-3.css";
import "./premium.css";
// The three art stylesheets (hero-art / profile-cover / room-art) are
// deliberately NOT imported here: each is a large base64 data-URI
// background used by exactly one surface, so the owning page imports
// its own (page.jsx, profile/page.jsx, room/[code]/page.jsx) and the
// ~250 KB of art CSS no longer ships render-blocking on every route.
import { Bricolage_Grotesque, Hind_Siliguri } from "next/font/google";
import Providers from "@/components/Providers";
import Navbar from "@/components/Navbar";
import FeatureStrip from "@/components/FeatureStrip";
import TabBar from "@/components/TabBar";
import Toasts from "@/components/Toasts";
import ConnectionBanner from "@/components/ConnectionBanner";
import AnnouncementBanner from "@/components/AnnouncementBanner";
import MaintenancePopup from "@/components/MaintenancePopup";
import ErrorBoundary from "@/components/ErrorBoundary";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const bn = Hind_Siliguri({ subsets: ["bengali", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-bn", display: "swap" });

// userScalable off + maximumScale 1: this is a game UI, so pinch zoom
// must never scale the board (in the Android app it read as the whole
// app zooming in). Applies to the website too — intended for a game.
export const viewport = { themeColor: "#0b0615", width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover" };

export const metadata = {
  title: { default: "TRUTH & DARE — Play Together", template: "%s | TRUTH & DARE" },
  description: "Create a room, invite friends and play Truth & Dare online in real time. Spin the bottle, answer truths and take on fun dares.",
  applicationName: "TRUTH & DARE",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://truth-dare-online-shamim4010s-projects.vercel.app"),
  manifest: "/manifest.webmanifest",
  // Logo is the bottle only (2026-12-15); it ships as icon.svg
  // (the PNG/ICO set is generated in public/ for binary-capable syncs).
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  openGraph: { title: "TRUTH & DARE — Play Together", description: "A real-time online Truth & Dare party game.", type: "website" },
};

// API / realtime origins, known at build time. Preconnecting lets the
// browser finish DNS + TCP + TLS to the backend while the JS bundle is
// still loading, so the first auth/data fetch doesn't pay for it serially
// (the backend also cold-starts on the free tier — every saved round trip
// shortens the loading screen).
const preconnectOrigins = [...new Set(
  [process.env.NEXT_PUBLIC_API_URL, process.env.NEXT_PUBLIC_SOCKET_URL]
    .filter(Boolean)
    .map((u) => { try { return new URL(u).origin; } catch { return null; } })
    .filter(Boolean)
)];

// Runs before the app paints: restores the saved UI theme
// (localStorage "td-theme") onto <html data-apptheme> so a Midnight
// user never sees a flash of the Classic theme on load. The store
// (initLang / setTheme) keeps the attribute in sync afterwards.
const themeInitScript = `try{var t=localStorage.getItem("td-theme");if(t==="midnight"||t==="classic")document.documentElement.dataset.apptheme=t;}catch(e){}`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${display.variable} ${bn.variable}`} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {preconnectOrigins.map((origin) => (
          <link key={origin} rel="preconnect" href={origin} crossOrigin="anonymous" />
        ))}
        {preconnectOrigins.map((origin) => (
          <link key={`dns-${origin}`} rel="dns-prefetch" href={origin} />
        ))}
        <Providers>
          <a href="#main" className="skip-link">Skip to content</a>
          {/* App shell: a full-viewport flex column. <main> grows, so the
              feature strip is pushed to the very bottom of the screen on
              short pages instead of floating up under the content, and
              simply follows the content on long pages. */}
          <div className="app-shell">
            <Navbar />
            <AnnouncementBanner />
            <ConnectionBanner />
            <main id="main" className="app-main mx-auto w-full max-w-7xl px-4 py-6"><ErrorBoundary>{children}</ErrorBoundary></main>
            <FeatureStrip />
            <TabBar />
          </div>
          <Toasts />
          {/* Maintenance popup lock: full-screen, no close, login/logout
              only for non-admins on every page except /login itself. */}
          <MaintenancePopup />
        </Providers>
      </body>
    </html>
  );
}
