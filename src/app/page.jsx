"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { FiAward, FiLayers, FiLock, FiPlay, FiPlus, FiRefreshCw, FiRotateCw, FiTrendingUp, FiUsers, FiZap } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import LoadingScreen from "@/components/LoadingScreen";
import AnimatedNumber from "@/components/AnimatedNumber";
import Avatar, { displayNameOf } from "@/components/Avatar";
import CreateRoomModal from "@/components/CreateRoomModal";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";

function Landing() {
  const t = useT();
  // Real live counts for the hero stat chips (the endpoint is public);
  // chips simply stay hidden until real numbers arrive — never faked.
  const [stats, setStats] = useState(null);
  useEffect(() => {
    api("/api/rooms/meta/stats").then(setStats).catch(() => {});
  }, []);
  const features = [
    { icon: FiRotateCw, title: t("land.f1t"), body: t("land.f1b") },
    { icon: FiLayers, title: t("land.f2t"), body: t("land.f2b") },
    { icon: FiAward, title: t("land.f3t"), body: t("land.f3b") },
  ];
  const chips = stats ? [
    { icon: FiUsers, value: stats.onlinePlayers, label: t("dash.online") },
    { icon: FiLayers, value: stats.activeRooms, label: t("dash.rooms") },
    { icon: FiZap, value: stats.gamesInProgress, label: t("dash.inGame") },
  ].filter((c) => typeof c.value === "number") : [];
  return (
    <div className="mx-auto max-w-6xl py-4 sm:py-8">
      <section className="hero-stage">
        <div className="hero-art" aria-hidden />
        <div className="hero-copy">
          <motion.h1 initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .7, ease: [.2, .8, .2, 1] }} className="hero-title hero-title--concept">
            {t("land.heroTitle")}
          </motion.h1>
          <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .55, delay: .1, ease: [.22, 1, .36, 1] }} className="hero-modes">{t("land.heroModes")}</motion.p>
          <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .55, delay: .18, ease: [.22, 1, .36, 1] }} className="mt-4 max-w-md text-base leading-7 text-zinc-200 sm:text-lg">{t("land.heroSub")}</motion.p>
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .55, delay: .26, ease: [.22, 1, .36, 1] }} className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link href="/login" className="btn-primary px-7 py-3.5"><FiPlay /> {t("land.playNow")}</Link>
            <Link href="/register" className="btn-ghost px-7 py-3.5"><FiPlus /> {t("land.createRoomBtn")}</Link>
          </motion.div>
          {chips.length > 0 && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .5, delay: .4 }} className="mt-7 flex flex-wrap gap-2.5">
              {chips.map((chip) => (
                <span key={chip.label} className="stat-chip">
                  <chip.icon size={15} aria-hidden /> <strong>{chip.value}</strong> {chip.label}
                </span>
              ))}
            </motion.div>
          )}
        </div>
      </section>
      <section className="mt-5 grid gap-4 sm:grid-cols-3">
        {features.map((feature, i) => (
          <motion.article
            key={feature.title}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: .5, delay: .3 + i * .09, ease: [.22, 1, .36, 1] }}
            className="card card-hover p-5 sm:p-6"
          >
            <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl border border-white/10 bg-white/[.04] text-primary" aria-hidden>
              <feature.icon size={20} />
            </div>
            <h2 className="font-bold text-white">{feature.title}</h2>
            <p className="mt-2 text-sm leading-6 text-muted">{feature.body}</p>
          </motion.article>
        ))}
      </section>
    </div>
  );
}

function Dashboard() {
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const t = useT();
  const router = useRouter();
  const [stats, setStats] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsError, setRoomsError] = useState("");
  const [friends, setFriends] = useState([]);
  const [joinCode, setJoinCode] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  const loadRooms = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([api("/api/rooms/public"), api("/api/rooms/meta/stats")]);
      setRooms(r.rooms || []);
      setStats(s);
      setRoomsError("");
    } catch (error) {
      setRoomsError(error?.message || "Could not load public rooms.");
    } finally {
      setRoomsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRooms();
    const t = setInterval(loadRooms, 8000);
    api("/api/users/friends")
      .then((d) => setFriends((d.friends || []).filter((f) => f.online)))
      .catch(() => {});
    return () => clearInterval(t);
  }, [loadRooms]);

  const quickMatch = () => {
    const open = rooms.find((r) => r.status === "lobby" && !r.hasPassword && r.playerCount < r.maxPlayers);
    if (open) router.push(`/room/${open.code}`);
    else {
      toast("No open rooms right now — creating one for you.", "info");
      setCreateOpen(true);
    }
  };

  return (
    <div className="space-y-6">
      <section className="dashboard-hero dashboard-hero--art flex flex-wrap items-center justify-between gap-4 px-5 py-5 sm:gap-5 sm:px-7 sm:py-7">
        <div className="relative z-10">
          <p className="eyebrow mb-2">Your game space</p>
          <h1 className="text-2xl font-extrabold sm:text-3xl">{t("dash.hey", { name: displayNameOf(user) })}</h1>
          <p className="mt-2 text-sm text-zinc-300">{t("dash.level")} {user.stats?.level || 1} · {user.stats?.xp || 0} XP · {user.stats?.gamesWon || 0} {t("dash.wins")} · {user.stats?.coins || 0} {t("dash.coins")}</p>
          <div className="mt-4 flex flex-wrap gap-3 sm:mt-5">
            <button onClick={quickMatch} className="btn-primary px-6 py-3"><FiPlay /> {t("land.playNow")}</button>
            <button onClick={() => setCreateOpen(true)} className="btn-ghost px-6 py-3"><FiPlus /> {t("land.createRoomBtn")}</button>
          </div>
        </div>
        <div className="relative z-10 grid min-w-full grid-cols-3 gap-2 sm:min-w-[330px]">
          <div className="stat-tile text-center"><p className="text-lg font-extrabold text-paper sm:text-xl">{typeof stats?.onlinePlayers === "number" ? <AnimatedNumber value={stats.onlinePlayers} /> : "—"}</p><p className="mt-1 text-[11px] text-muted">{t("dash.online")}</p></div>
          <div className="stat-tile text-center"><p className="text-lg font-extrabold text-paper sm:text-xl">{typeof stats?.activeRooms === "number" ? <AnimatedNumber value={stats.activeRooms} /> : "—"}</p><p className="mt-1 text-[11px] text-muted">{t("dash.rooms")}</p></div>
          <div className="stat-tile text-center"><p className="text-lg font-extrabold text-paper sm:text-xl">{typeof stats?.gamesInProgress === "number" ? <AnimatedNumber value={stats.gamesInProgress} /> : "—"}</p><p className="mt-1 text-[11px] text-muted">{t("dash.inGame")}</p></div>
        </div>
      </section>
      {/* Primary actions sit at the top, right under the hero: create a
          room (opens the popup form) or quick-join one by code. */}
      <section aria-label={t("dash.quickAccess")} className="grid gap-3 sm:grid-cols-3">
        <button onClick={() => setCreateOpen(true)} className="btn-primary py-3"><FiPlus /> {t("dash.createRoom")}</button>
        <button onClick={quickMatch} className="btn-secondary py-3"><FiZap /> {t("dash.quickMatch")}</button>
        <div className="flex gap-2">
          <input className="input min-w-0 uppercase tracking-[.18em]" aria-label={t("dash.roomCode")} placeholder={t("dash.roomCode")} maxLength={6}
            value={joinCode} onChange={(e) => setJoinCode(e.target.value.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase())} />
          <button
            className="btn-ghost shrink-0"
            disabled={joinCode.trim().length < 4}
            onClick={() => router.push(`/room/${joinCode.trim()}`)}
          >
            <FiPlay /> {t("dash.join")}
          </button>
        </div>
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        {[
          { icon: FiTrendingUp, title: t("feat.levelUp"), body: t("feat.levelUpSub"), href: "/leaderboard", accent: "gold" },
          { icon: FiAward, title: t("feat.tournaments"), body: t("feat.tournamentsSub"), href: "/tournaments", accent: "gold" },
          { icon: FiUsers, title: t("feat.friends"), body: t("feat.friendsSub"), href: "/friends", accent: "violet" },
        ].map((f) => (
          <Link key={f.title} href={f.href} className="card card-hover feature-card block p-5 sm:p-6" data-accent={f.accent}>
            <div className="feature-card-ic" aria-hidden>
              <f.icon size={22} />
            </div>
            <h2 className="font-bold text-white">{f.title}</h2>
            <p className="mt-1.5 text-sm leading-6 text-muted">{f.body}</p>
          </Link>
        ))}
      </section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-1">Discover and play</p>
          <h2 className="text-xl font-extrabold sm:text-2xl">{t("dash.publicRooms")}</h2>
        </div>
        <span className="text-xs text-muted">Live room list · refreshes automatically</span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-bold">{t("dash.publicRooms")}</h2>
            <button onClick={loadRooms} className="btn-ghost px-2.5 py-1.5 text-xs"><FiRefreshCw /> {t("dash.refresh")}</button>
          </div>
          {roomsLoading && rooms.length === 0 && (
            <div className="grid gap-2 py-4" aria-label="Loading public rooms">
              {[0, 1, 2].map((item) => <div key={item} className="skeleton h-[68px]" />)}
            </div>
          )}
          {!roomsLoading && roomsError && rooms.length === 0 && (
            <div className="rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm">
              <p className="text-rose-200">{roomsError}</p>
              <button onClick={loadRooms} className="mt-3 text-xs font-bold text-primary hover:text-white">Try again</button>
            </div>
          )}
          {!roomsLoading && !roomsError && rooms.length === 0 && (
            <div className="py-10 text-center text-muted">
              <FiUsers className="mx-auto mb-2 text-3xl" />
              <p>{t("dash.noRooms")}</p>
            </div>
          )}
          <div className="space-y-2">
            {rooms.map((r) => (
              <div key={r.code} className="room-row flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate font-semibold">{r.name} {r.hasPassword && <FiLock size={13} className="shrink-0 text-muted" aria-label="Password required" />}</p>
                  <p className="text-xs text-muted">
                    {r.code} · {r.status === "playing" ? t("dash.inGameStatus") : t("dash.lobbyStatus")} · {r.playerCount}/{r.maxPlayers} {t("dash.playersCount")}
                  </p>
                  <p className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="meta-pill">{t(`mode.${r.mode}`)}</span>
                    <span className="meta-pill">{r.language === "bn" ? "বাংলা" : r.language === "en" ? "English" : "BN + EN"}</span>
                  </p>
                </div>
                <div className="ml-auto flex -space-x-2">
                  {r.players.slice(0, 5).map((p) => <Avatar key={p.userId} user={p} size={28} />)}
                </div>
                <Link href={r.status === "playing" ? `/room/${r.code}?watch=1` : `/room/${r.code}`} className="btn-primary px-4 py-2 text-sm">
                  {r.status === "playing" ? t("dash.spectate") : t("dash.joinBtn")}
                </Link>
              </div>
            ))}
          </div>
        </div>

        <div className="card h-fit p-5">
          <h2 className="font-bold">{t("dash.friendsOnline")}</h2>
          {friends.length === 0 && (
            <p className="mt-3 text-sm text-muted">
              {t("dash.noFriendsPre")} <Link href="/friends" className="text-primary hover:underline">{t("dash.addFriends")}</Link> {t("dash.noFriendsPost")}
            </p>
          )}
          <div className="mt-3 space-y-2">
            {friends.map((f) => (
              <div key={f.id} className="flex items-center gap-2.5">
                <span className="relative">
                  <Avatar user={f} size={32} />
                  <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-bg" />
                </span>
                <span className="text-sm font-medium">{displayNameOf(f)}</span>
                <span className="ml-auto text-xs text-muted">Lv {f.stats?.level || 1}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <CreateRoomModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}

export default function HomePage() {
  const user = useStore((s) => s.user);
  const authLoading = useStore((s) => s.authLoading);
  if (authLoading) {
    return <LoadingScreen />;
  }
  if (!user) return <Landing />;
  return (
    <AuthGuard>
      <Dashboard />
    </AuthGuard>
  );
}
