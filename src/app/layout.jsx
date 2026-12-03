import "./globals.css";
import { Bricolage_Grotesque, Hind_Siliguri } from "next/font/google";
import Providers from "@/components/Providers";
import Navbar from "@/components/Navbar";
import Toasts from "@/components/Toasts";
import ConnectionBanner from "@/components/ConnectionBanner";
import ErrorBoundary from "@/components/ErrorBoundary";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const bn = Hind_Siliguri({ subsets: ["bengali", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-bn", display: "swap" });

export const viewport = { themeColor: "#170C1F", width: "device-width", initialScale: 1, viewportFit: "cover" };

export const metadata = {
  title: { default: "TRUTH & DARE — Play Together", template: "%s | TRUTH & DARE" },
  description: "Create a room, invite friends and play Truth & Dare online in real time. Spin the bottle, answer truths and take on fun dares.",
  applicationName: "TRUTH & DARE",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://truth-dare-online-shamim4010s-projects.vercel.app"),
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  openGraph: { title: "TRUTH & DARE — Play Together", description: "A real-time online Truth & Dare party game.", type: "website" },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${display.variable} ${bn.variable}`}>
      <body>
        <Providers>
          <a href="#main" className="skip-link">Skip to content</a>
          <Navbar />
          <ConnectionBanner />
          <main id="main" className="mx-auto w-full max-w-7xl px-4 py-6"><ErrorBoundary>{children}</ErrorBoundary></main>
          <Toasts />
        </Providers>
      </body>
    </html>
  );
}
