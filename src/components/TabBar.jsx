"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FiClock, FiEye, FiHome, FiStar, FiUser, FiUsers } from "react-icons/fi";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { POINTS_ENABLED } from "@/lib/features";

/**
 * Mobile bottom tab bar in the concept's style: five icon + label tabs
 * over the app's real pages, the active one lit with a gradient pill and
 * a gold dot. Desktop keeps the top navbar instead (the bar is hidden
 * at lg+ by CSS), and the bar is not rendered inside a game room, where
 * it would sit on top of the in-game controls. The spacer keeps page
 * content (and the footer strip) clear of the fixed bar.
 */
const TABS = [
  { href: "/", labelKey: "nav.dashboard", icon: FiHome },
  { href: "/watch", labelKey: "nav.watch", icon: FiEye },
  // While the points system is off, the Leaderboard tab is replaced by
  // History (the player's own past games — no rankings). Flipping
  // POINTS_ENABLED back on restores the Leaderboard tab.
  ...(POINTS_ENABLED
    ? [{ href: "/leaderboard", labelKey: "nav.leaderboard", icon: FiStar }]
    : [{ href: "/history", labelKey: "nav.history", icon: FiClock }]),
  { href: "/friends", labelKey: "nav.friends", icon: FiUsers },
  { href: "/profile", labelKey: "nav.profile", icon: FiUser },
];

export default function TabBar() {
  const user = useStore((s) => s.user);
  const t = useT();
  const pathname = usePathname();

  if (!user) return null;
  if (pathname?.startsWith("/room")) return null;
  if (pathname?.startsWith("/download")) return null;

  return (
    <>
      <div className="tabbar-spacer" aria-hidden />
      <nav className="tabbar" aria-label="Primary">
        <div className="tabbar-inner">
          {TABS.map(({ href, labelKey, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname?.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={`tabbar-tab ${active ? "is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={21} aria-hidden />
                <span>{t(labelKey)}</span>
                <span className="tabbar-dot" aria-hidden />
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
