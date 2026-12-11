"use client";

import "./hero-art.css"; // --hero-art background: used only by this page's hero/dashboard art
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  FiArrowRight, FiAward, FiLayers, FiLock, FiPlay, FiPlus,
  FiRefreshCw, FiRotateCw, FiUsers, FiZap,
} from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import LoadingScreen from "@/components/LoadingScreen";
import AnimatedNumber from "@/components/AnimatedNumber";
import Avatar, { displayNameOf } from "@/components/Avatar";
import CreateRoomModal from "@/components/CreateRoomModal";
import MaintenanceNotice from "@/components/MaintenanceNotice";
import { useMaintenance } from "@/lib/publicSettings";
import { CrownMark } from "@/components/Logo";
import { api, PUBLIC_ROOMS_POLL_MS } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { POINTS_ENABLED } from "@/lib/features";
import { HOME_MODES } from "@/lib/modes";

function Landing() {
  const t = useT();
  const { locked } = useMaintenance();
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

  const rawTitle = t("land.heroTitle");
  const ampIdx = rawTitle.indexOf("&");
  const titleHead = ampIdx >= 0 ? rawTitle.slice(0, ampIdx + 1) : rawTitle;
  const titleTail = ampIdx >= 0 ? rawTitle.slice(ampIdx + 1).trim() : "";

  return (
    <div className="mx-auto max-w-6xl py-4 sm:py-8">
      <MaintenanceNotice />
      <section className="hero-stage">
        <div className="hero-art" aria-hidden />
        <div className="hero-copy">
          <motion.div initial={{ opacity: 0, scale: .8 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: .6, ease: [.22, 1, .36, 1] }} className="splash-crown mb-3" aria-hidden>
            <CrownMark size={76} />
          </motion.div>
          <motion.h1 initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .7, ease: [.2, .8, .2, 1] }} className="hero-title hero-title--concept">
            {titleHead}{" "}
            {titleTail && <span className="hero-title-dare">{titleTail}</span>}
          </motion.h1>
          <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .55, delay: .1, ease: [.22, 1, .36, 1] }} className="hero-modes hero-modes--gold">{t("land.heroModes")}</motion.p>
          <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .55, delay: .18, ease: [.22, 1, .36, 1] }} className="mt-4 max-w-md text-base leading-7 text-zinc-200 sm:text-lg">{t("land.heroSub")}</motion.p>
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .55, delay: .26, ease: [.22, 1, .36, 1] }} className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link href="/login" className="btn-primary px-7 py-3.5"><FiPlay /> {locked ? t("land.login") : t("land.playNow")}</Link>
            {!locked && (
              <Link href="/register" className="btn-gold-outline px-7 py-3.5"><FiPlus className="text-[#ffd93b]" /> {t("land.createRoomBtn")}</Link>
            )}
          </motion.div>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .5, delay: .34 }} className="splash-links mt-6">
            <Link href="/login">{t("land.login")}</Link>
            {!locked && (
              <>
                <span className="splash-sep" aria-hidden />
                <Link href="/register">{t("land.signUp")}</Link>
              </>
            )}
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
            <div className="feature-card-ic mb-4" aria-hidden>
              <feature.icon size={22} />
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
  const { locked } = useMaintenance();
  const [createOpen, setCreateOpen] = useState(false);
  const [createPreset, setCreatePreset] = useState(null);

  const openCreate = (preset = null) => {
    if (locked) return;
    setCreatePreset(preset);
    setCreateOpen(true);
  };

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
    const interval = setInterval(loadRooms, PUBLIC_ROOMS_POLL_MS);
    api("/api/users/friends")
      .then((d) => setFriends((d.friends || []).filter((f) => f.online)))
      .catch(() => {});
    return () => clearInterval(interval);
  }, [loadRooms]);

  // Reconnect: if the app (re)opens here while the player still holds a
  // seat in a room (stored by the room page), re-enter that SAME room
  // automatically — no code re-entry. This only fires when the socket
  // (re)connects during this dashboard visit (fresh app open / network
  // return); a plain in-app navigation keeps an already-connected socket
  // and must not bounce the user back into the room. An explicit Leave
  // clears the stored room, and a failed sync (seat released after the
  // grace window, room closed) clears it too.
  useEffect(() => {
    if (locked) return undefined;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("td:lastRoom") || "null"); } catch { /* ignore */ }
    if (!saved?.code || Date.now() - (saved.at || 0) > 30 * 60 * 1000) return undefined;
    const sock = getSocket();
    if (sock.connected) return undefined;
    let done = false;
    const onConnect = () => {
      if (done) return;
      done = true;
      sock.emit("room:sync", { code: saved.code }, (res) => {
        if (res?.ok && res.room) {
          router.push(`/room/${saved.code}`);
        } else if (res?.ok && res.pending) {
          router.push(`/room/${saved.code}`);
        } else {
          try { localStorage.removeItem("td:lastRoom"); } catch { /* ignore */ }
        }
      });
    };
    sock.on("connect", onConnect);
    return () => sock.off("connect", onConnect);
  }, [router, locked]);

  const quickMatch = () => {
    if (locked) return;
    const open = rooms.find((r) => r.status === "lobby" && !r.hasPassword && r.playerCount < r.maxPlayers);
    if (open) router.push(`/room/${open.code}`);
    else {
      toast("No open rooms right now — creating one for you.", "info");
      openCreate(null);
    }
  };

  return (
    <div className="space-y-5">
      <MaintenanceNotice />
      <section className="dashboard-hero dashboard-hero--art flex flex-wrap items-center justify-between gap-5 px-5 py-6 sm:px-7 sm:py-7">
        <div className="relative z-10">
          <p className="eyebrow mb-2">{t("dash.gameSpace")}</p>
          <h1 className="text-2xl font-extrabold sm:text-3xl">{t("dash.hey", { name: displayNameOf(user) })}</h1>
          {/* Points-derived hero stats (Level · XP · wins · coins) are
              hidden while the points system is off; the greeting and the
              live tiles beside it stay. Stored stats are untouched. */}
          {POINTS_ENABLED && (
            <p className="mt-2 text-sm text-zinc-300">{t("dash.level")} {user.stats?.level || 1} · {user.stats?.xp || 0} XP · {user.stats?.gamesWon || 0} {t("dash.wins")} · {(user.stats?.coins || 0).toLocaleString()} {t("dash.coins")}</p>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <button onClick={quickMatch} disabled={locked} className="btn-primary px-6 py-3 disabled:cursor-not-allowed disabled:opacity-50"><FiPlay /> {t("land.playNow")}</button>
            <button onClick={() => openCreate(null)} disabled={locked} className="btn-ghost px-6 py-3 disabled:cursor-not-allowed disabled:opacity-50"><FiPlus /> {t("land.createRoomBtn")}</button>
          </div>
        </div>
        <div className="relative z-10 grid min-w-full grid-cols-3 gap-2 sm:min-w-[330px]">
          <div className="stat-tile text-center"><p className="text-xl font-extrabold text-paper">{typeof stats?.onlinePlayers === "number" ? <AnimatedNumber value={stats.onlinePlayers} /> : "—"}</p><p className="mt-1 text-[11px] text-muted">{t("dash.online")}</p></div>
          <div className="stat-tile text-center"><p className="text-xl font-extrabold text-paper">{typeof stats?.activeRooms === "number" ? <AnimatedNumber value={stats.activeRooms} /> : "—"}</p><p className="mt-1 text-[11px] text-muted">{t("dash.rooms")}</p></div>
          <div className="stat-tile text-center"><p className="text-xl font-extrabold text-paper">{typeof stats?.gamesInProgress === "number" ? <AnimatedNumber value={stats.gamesInProgress} /> : "—"}</p><p className="mt-1 text-[11px] text-muted">{t("dash.inGame")}</p></div>
        </div>
      </section>

      <section aria-label={t("dash.quickAccess")} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <button onClick={quickMatch} disabled={locked} className="big-action btn-quick disabled:cursor-not-allowed disabled:opacity-50">
            <span className="ba-ic" aria-hidden><FiZap size={22} /></span>
            <span><span className="ba-title">{t("dash.quickPlay")}</span><span className="ba-sub">{t("dash.quickPlaySub")}</span></span>
          </button>
          <button onClick={() => openCreate(null)} disabled={locked} className="big-action btn-create-big disabled:cursor-not-allowed disabled:opacity-50">
            <span className="ba-ic" aria-hidden><FiPlus size={22} /></span>
            <span><span className="ba-title">{t("dash.createRoom")}</span><span className="ba-sub">{t("dash.createRoomSub")}</span></span>
          </button>
        </div>
        <div className="flex gap-2">
          <input disabled={locked} className="input min-w-0 uppercase tracking-[.18em] disabled:opacity-50" aria-label={t("dash.roomCode")} placeholder={t("dash.roomCode")} maxLength={6}
            value={joinCode} onChange={(e) => setJoinCode(e.target.value.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase())} />
          <button
            className="btn-ghost shrink-0"
            disabled={locked || joinCode.trim().length < 4}
            onClick={() => router.push(`/room/${joinCode.trim()}`)}
          >
            <FiPlay /> {t("dash.join")}
          </button>
        </div>
      </section>

      <section aria-label={t("dash.modesTitle")}>
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="home-section-title mb-0">{t("dash.modesTitle")}</h2>
          <button type="button" disabled={locked} onClick={() => openCreate(null)} className="inline-flex items-center gap-1 text-xs font-bold text-[#ff7ac0] hover:text-white transition disabled:cursor-not-allowed disabled:opacity-50">
            <span>See All</span> <FiArrowRight size={13} />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {HOME_MODES.map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                disabled={locked}
                onClick={() => openCreate({ mode: m.mode, difficulty: m.difficulty })}
                className="mode-card mode-card--compact disabled:cursor-not-allowed disabled:opacity-50"
                data-accent={m.accent}
              >
                <span className="mode-ic" aria-hidden>
                  <Icon size={20} />
                </span>
                <span className="min-w-0">
                  <span className="mode-name text-sm">{t(m.titleKey)}</span>
                  <span className="mode-desc line-clamp-1 text-[11px]">{t(m.subKey)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-1">Discover and play</p>
          <h2 className="text-xl font-extrabold sm:text-2xl">{t("dash.publicRooms")}</h2>
        </div>
        <span className="text-xs text-muted">
          {stats ? `${stats.onlinePlayers || 0} ${t("dash.online")} · ` : ""}Live room list · refreshes automatically
        </span>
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
          <div className="space-y-2.5">
            {rooms.map((r) => (
              <div key={r.code} className="room-row flex flex-wrap items-center gap-3 px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate font-bold text-white">
                    {r.name}
                    {r.hasPassword && <FiLock size={13} className="shrink-0 text-muted" aria-label="Password required" />}
                  </p>
                  <p className="text-xs text-muted">
                    {r.code} · {r.status === "playing" ? t("dash.inGameStatus") : t("dash.lobbyStatus")} · {r.playerCount}/{r.maxPlayers} {t("dash.playersCount")}
                  </p>
                  <p className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="meta-pill">{t(`mode.${r.mode}`)}</span>
                    {r.mode === "adult" && <span className="badge-18">18+</span>}
                    <span className="meta-pill">{r.language === "bn" ? "বাংলা" : r.language === "en" ? "English" : "BN + EN"}</span>
                  </p>
                </div>
                <div className="ml-auto flex -space-x-2">
                  {r.players.slice(0, 5).map((p) => <Avatar key={p.userId} user={p} size={28} />)}
                </div>
                {locked ? (
                  <span aria-disabled="true" className="btn-primary cursor-not-allowed px-4 py-2 text-sm opacity-50">
                    {r.status === "playing" ? t("dash.spectate") : t("dash.joinBtn")}
                  </span>
                ) : (
                  <Link href={r.status === "playing" ? `/room/${r.code}?watch=1` : `/room/${r.code}`} className="btn-primary px-4 py-2 text-sm">
                    {r.status === "playing" ? t("dash.spectate") : t("dash.joinBtn")}
                  </Link>
                )}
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
                {POINTS_ENABLED && <span className="ml-auto text-xs text-muted">Lv {f.stats?.level || 1}</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
      <CreateRoomModal open={createOpen} onClose={() => setCreateOpen(false)} preset={createPreset} />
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
