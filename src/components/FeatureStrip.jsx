"use client";

import { usePathname } from "next/navigation";
import { FiAward, FiGlobe, FiShield, FiTrendingUp, FiUsers, FiZap } from "react-icons/fi";
import { useT } from "@/lib/i18n";

/**
 * Footer feature band, modelled on the reference concept's bottom strip:
 * six short, TRUE claims about the app (real-time multiplayer, XP/levels,
 * achievements, server-checked fair play, EN/BN, responsive performance).
 * No audience metrics — those would be invented numbers.
 */
const ITEMS = [
  { icon: FiUsers, title: "strip.multiplayer", sub: "strip.multiplayerSub", accent: "yellow" },
  { icon: FiTrendingUp, title: "strip.xp", sub: "strip.xpSub", accent: "gold" },
  { icon: FiAward, title: "strip.achieve", sub: "strip.achieveSub", accent: "pink" },
  { icon: FiShield, title: "strip.secure", sub: "strip.secureSub", accent: "gold" },
  { icon: FiGlobe, title: "strip.lang", sub: "strip.langSub", accent: "cyan" },
  { icon: FiZap, title: "strip.smooth", sub: "strip.smoothSub", accent: "yellow" },
];

export default function FeatureStrip() {
  const t = useT();
  const pathname = usePathname();

  // The game room keeps its own full-height layout and chrome, like the
  // navbar and the tab bar the strip is not rendered there.
  if (pathname?.startsWith("/room")) return null;
  if (pathname?.startsWith("/download")) return null;
  if (pathname?.startsWith("/offline")) return null;

  return (
    <footer className="feature-strip" aria-label="Features">
      <div className="feature-strip-inner">
        {ITEMS.map((item) => (
          <div key={item.title} className="feature-strip-item">
            <span className="feature-strip-ic" data-accent={item.accent} aria-hidden>
              <item.icon size={19} />
            </span>
            <span className="min-w-0">
              <span className="feature-strip-title">{t(item.title)}</span>
              <span className="feature-strip-sub">{t(item.sub)}</span>
            </span>
          </div>
        ))}
      </div>
    </footer>
  );
}
