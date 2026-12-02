import "./globals.css";
import Providers from "@/components/Providers";
import Navbar from "@/components/Navbar";
import Toasts from "@/components/Toasts";

export const metadata = {
  title: "TRUTH & DARE — Online Multiplayer Party Game",
  description: "Play Truth & Dare online with friends in real time. Spin the bottle, answer truths, complete dares with photo proof, and race to 50 points.",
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
