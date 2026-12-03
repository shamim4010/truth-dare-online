import "./globals.css";
import Providers from "@/components/Providers";
import Navbar from "@/components/Navbar";
import Toasts from "@/components/Toasts";

export const metadata = {
  title: { default: "TRUTH & DARE — Play Together", template: "%s | TRUTH & DARE" },
  description: "Create a room, invite friends and play Truth & Dare online in real time. Spin the bottle, answer truths and take on fun dares.",
  applicationName: "TRUTH & DARE",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://truth-dare-online-shamim4010s-projects.vercel.app"),
  openGraph: { title: "TRUTH & DARE — Play Together", description: "A real-time online Truth & Dare party game.", type: "website" },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <Navbar />
          <main className="mx-auto w-full max-w-7xl px-4 py-6">{children}</main>
          <Toasts />
        </Providers>
      </body>
    </html>
  );
}
