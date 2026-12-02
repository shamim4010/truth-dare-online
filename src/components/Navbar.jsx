"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  FiBell, FiHome, FiLogOut, FiSettings, FiShield, FiStar,
  FiUser, FiUsers, FiClock, FiAward,
} from "react-icons/fi";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { api } from "@/lib/api";
import Avatar from "./Avatar";

const LINKS = [
  { href: "/", labelKey: "nav.dashboard", icon: FiHome },
  { href: "/leaderboard", labelKey: "nav.leaderboard", icon: FiStar },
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
        className={`px-2.5 py-1.5 transition ${lang === "en" ? "bg-primary text-white" : "text-muted hover:text-white"}`}
      >
        EN
      </button>
      <button
        onClick={() => setLang("bn")}
        className={`px-2.5 py-1.5 transition ${lang === "bn" ? "bg-primary text-white" : "text-muted hover:text-white"}`}
      >
        বাং
      </button>
    </div>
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

  if (!user) return null;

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
    <header className="sticky top-0 z-50 border-b border-white/5 bg-bg/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
          <span className="bg-gradient-to-r from-primary via-accent to-secondary bg-clip-text text-transparent">
            TRUTH &amp; DARE
          </span>
        </Link>
        <nav className="ml-4 hidden items-center gap-1 lg:flex">
          {LINKS.map(({ href, labelKey, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${
                pathname === href ? "bg-white/10 text-white" : "text-muted hover:bg-white/5 hover:text-white"
              }`}
            >
              <Icon size={15} /> {t(labelKey)}
            </Link>
          ))}
          {user.isAdmin && (
            <Link
              href="/admin"
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${
                pathname === "/admin" ? "bg-white/10 text-white" : "text-muted hover:bg-white/5 hover:text-white"
              }`}
            >
              <FiShield size={15} /> {t("nav.admin")}
            </Link>
          )}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <LangToggle />
          <div className="relative">
            <button onClick={openNotifs} className="relative rounded-full p-2 text-muted transition hover:bg-white/5 hover:text-white" aria-label={t("nav.notifications")}>
              <FiBell size={19} />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">
                  {unread}
                </span>
              )}
            </button>
            {showNotifs && (
              <div className="card absolute right-0 top-11 w-80 p-2">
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
              </div>
            )}
          </div>
          <Link href="/profile" className="flex items-center gap-2">
            <Avatar user={user} size={34} />
            <span className="hidden text-sm font-medium sm:block">{user.username}</span>
            <span className="hidden rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] text-muted sm:block">
              Lv {user.stats?.level || 1}
            </span>
          </Link>
          <button
            onClick={() => { logout(); router.push("/login"); }}
            className="rounded-full p-2 text-muted transition hover:bg-white/5 hover:text-white"
            aria-label={t("nav.logout")}
          >
            <FiLogOut size={18} />
          </button>
        </div>
      </div>
      <nav className="flex gap-1 overflow-x-auto px-4 pb-2 lg:hidden">
        {LINKS.map(({ href, labelKey, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${
              pathname === href ? "bg-white/10 text-white" : "text-muted hover:bg-white/5"
            }`}
          >
            <Icon size={15} /> {t(labelKey)}
          </Link>
        ))}
        {user.isAdmin && (
          <Link href="/admin" className="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-muted">
            <FiShield size={15} /> {t("nav.admin")}
          </Link>
        )}
      </nav>
    </header>
  );
}
