"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";
import {
  FiBell, FiBookOpen, FiEye, FiHome, FiLogOut, FiMoon, FiSettings, FiShield, FiStar,
  FiSun, FiUser, FiUsers, FiClock, FiAward,
} from "react-icons/fi";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { POINTS_ENABLED } from "@/lib/features";
import { api } from "@/lib/api";
import Avatar, { displayNameOf } from "./Avatar";
import Logo from "./Logo";

const LINKS = [
  { href: "/", labelKey: "nav.dashboard", icon: FiHome },
  { href: "/watch", labelKey: "nav.watch", icon: FiEye },
  // Leaderboard nav entry exists only while the points system is on.
  ...(POINTS_ENABLED ? [{ href: "/leaderboard", labelKey: "nav.leaderboard", icon: FiStar }] : []),
  { href: "/rules", labelKey: "nav.rules", icon: FiBookOpen },
  { href: "/friends", labelKey: "nav.friends", icon: FiUsers },
  { href: "/tournaments", labelKey: "nav.tournaments", icon: FiAward },
  { href: "/history", labelKey: "nav.history", icon: FiClock },
  { href: "/profile", labelKey: "nav.profile", icon: FiUser },
  { href: "/settings", labelKey: "nav.settings", icon: FiSettings },
];

export function LangToggle() {
  const lang = useStore((s) => s.lang);
  const setLang = useStore((s) => s.setLang);
  return (
    <div className="flex overflow-hidden rounded-full border border-white/10 text-xs font-bold" role="group" aria-label="Language">
      <button
        onClick={() => setLang("en")}
        className={`px-2 py-1.5 transition sm:px-2.5 ${lang === "en" ? "bg-primary text-[#2A1500]" : "text-muted hover:text-white"}`}
      >
        EN
      </button>
      <button
        onClick={() => setLang("bn")}
        className={`px-2 py-1.5 transition sm:px-2.5 ${lang === "bn" ? "bg-primary text-[#2A1500]" : "text-muted hover:text-white"}`}
      >
        বাং
      </button>
    </div>
  );
}

/**
 * Animated theme toggle (Classic <-> Midnight), sitting next to the
 * language toggle so it is one tap away on every screen outside a
 * room. A sliding knob carries the sun/moon icon across a gradient
 * track with a violet glow; the whole switch animates via CSS
 * transforms only (no layout shift) and honours
 * prefers-reduced-motion. State lives in the store (setTheme), which
 * persists to localStorage "td-theme" and flips
 * html[data-apptheme] instantly — same path as Settings -> Theme.
 */
export function ThemeToggle() {
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const t = useT();
  const midnight = theme === "midnight";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={midnight}
      aria-label={t(midnight ? "nav.themeToClassic" : "nav.themeToMidnight")}
      title={t(midnight ? "nav.themeToClassic" : "nav.themeToMidnight")}
      onClick={() => setTheme(midnight ? "classic" : "midnight")}
      className={`theme-toggle${midnight ? " is-midnight" : ""}`}
    >
      <span className="theme-toggle-track" aria-hidden>
        <span className="theme-toggle-stars" />
        <span className="theme-toggle-knob">
          <FiSun className="theme-toggle-icon theme-toggle-icon--sun" size={13} />
          <FiMoon className="theme-toggle-icon theme-toggle-icon--moon" size={13} />
        </span>
      </span>
    </button>
  );
}

export default function Navbar() {
  const user = useStore((s) => s.user);
  const logout = useStore((s) => s.logout);
  const t = useT();
  const pathname = usePathname();
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [showNotifs, setShowNotifs] = useState(false);
  const [notifs, setNotifs] = useState([]);
  const [navHidden, setNavHidden] = useState(false);
  const lastYRef = useRef(0);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    const load = async () => {
      try {
        const data = await api("/api/users/me/notifications");
        if (!alive) return;
        setNotifs(data.notifications || []);
        setUnread((data.notifications || []).filter((n) => !n.read).length);
      } catch { /* ignore */ }
    };
    load();
    const t = setInterval(load, 20000);
    return () => { alive = false; clearInterval(t); };
  }, [user]);

  // Auto hide/unhide: the header slides up out of view while the user
  // scrolls down (more room for the game) and slides back the moment
  // they scroll up. A small delta threshold keeps it from jittering on
  // tiny scroll wobbles, and near the top of the page it is always
  // visible. The whole header moves as one unit via .nav-hidden.
  useEffect(() => {
    lastYRef.current = window.scrollY;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY;
        const last = lastYRef.current;
        if (y <= 64) {
          setNavHidden(false);
        } else if (y > last + 6) {
          setNavHidden(true);
          setShowNotifs(false);
        } else if (y < last - 6) {
          setNavHidden(false);
        }
        lastYRef.current = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!user) return null;

  // Inside a game room the global header is not rendered: the room has
  // its own header (name, code chip, invite / close / leave). Same
  // pattern as the bottom TabBar, which also hides in rooms.
  if (pathname?.startsWith("/room")) return null;

  // The public /download landing page stands outside the app shell.
  if (pathname?.startsWith("/download")) return null;

  const openNotifs = async () => {
    setShowNotifs((v) => !v);
    if (!showNotifs && unread > 0) {
      try {
        await api("/api/users/me/notifications/read", { method: "POST" });
        setUnread(0);
      } catch { /* ignore */ }
    }
  };

  return (
    <header className={`app-header sticky top-0 z-50${navHidden ? " nav-hidden" : ""}`}>
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 py-3 sm:gap-3 sm:px-4">
        <Link href="/" className="flex shrink-0 items-center text-base font-extrabold tracking-tight text-paper" aria-label="TRUTH & DARE — home">
          <Logo />
        </Link>
        <nav className="ml-4 hidden items-center gap-1 lg:flex">
          {LINKS.map(({ href, labelKey, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`nav-link ${pathname === href ? "active" : ""}`}
            >
              <Icon size={15} /> {t(labelKey)}
            </Link>
          ))}
          {user.isAdmin && (
            <Link
              href="/admin"
              className={`nav-link ${pathname === "/admin" ? "active" : ""}`}
            >
              <FiShield size={15} /> {t("nav.admin")}
            </Link>
          )}
        </nav>
        <div className="ml-auto flex items-center gap-1.5 sm:gap-3">
          <ThemeToggle />
          <LangToggle />
          <div className="relative">
            <button onClick={openNotifs} className="relative grid h-10 w-10 place-items-center rounded-full text-muted transition hover:bg-white/5 hover:text-white" aria-label={t("nav.notifications")} aria-expanded={showNotifs}>
              <FiBell size={19} />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">
                  {unread}
                </span>
              )}
            </button>
            <AnimatePresence>
            {showNotifs && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: -2 }}
                transition={{ type: "spring", stiffness: 380, damping: 28 }}
                style={{ transformOrigin: "calc(100% - 20px) top" }}
                className="card shadow-lift absolute right-0 top-12 w-80 p-2"
              >
                {notifs.length === 0 && <p className="p-3 text-sm text-muted">{t("nav.noNotifications")}</p>}
                {notifs.slice(0, 10).map((n) => (
                  <button
                    key={n.id}
                    onClick={() => {
                      setShowNotifs(false);
                      if (n.data?.roomCode) router.push(`/room/${n.data.roomCode}`);
                    }}
                    className="block w-full rounded-lg px-3 py-2 text-left transition hover:bg-white/5"
                  >
                    <p className="text-sm font-medium">{n.title}</p>
                    {n.body && <p className="text-xs text-muted">{n.body}</p>}
                    <p className="text-[11px] text-muted">{new Date(n.createdAt).toLocaleString()}</p>
                  </button>
                ))}
              </motion.div>
            )}
            </AnimatePresence>
          </div>
          <Link href="/profile" className="flex items-center gap-2">
            <Avatar user={user} size={34} />
            <span className="hidden text-sm font-medium sm:block">{displayNameOf(user)}</span>
            {POINTS_ENABLED && (
              <span className="hidden rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] text-muted sm:block">
                Lv {user.stats?.level || 1}
              </span>
            )}
          </Link>
          <button
            onClick={() => { logout(); router.push("/login"); }}
            className="grid h-10 w-10 place-items-center rounded-full text-muted transition hover:bg-white/5 hover:text-white"
            aria-label={t("nav.logout")}
          >
            <FiLogOut size={18} />
          </button>
        </div>
      </div>
      {/* Mobile link row: the pill menu sits under the header's main
          row and scrolls sideways inside its own strip — the strip's
          scrollbar is fully hidden (see .nav-links-scroll in
          globals.css) and a fade on the right edge hints that more
          links wait off-screen, so the page itself never overflows.
          The row is part of the header, so the auto hide/unhide
          slides it away together with the rest of the bar. */}
      <div className="nav-links-row lg:hidden">
        <nav className="nav-links-scroll" aria-label="Sections">
          {LINKS.map(({ href, labelKey, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`nav-link ${pathname === href ? "active" : ""}`}
            >
              <Icon size={15} /> {t(labelKey)}
            </Link>
          ))}
          {user.isAdmin && (
            <Link
              href="/admin"
              className={`nav-link ${pathname === "/admin" ? "active" : ""}`}
            >
              <FiShield size={15} /> {t("nav.admin")}
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
