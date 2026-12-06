"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { FiAward, FiGlobe, FiLayers, FiLock, FiPlay, FiPlus, FiRefreshCw, FiRotateCw, FiTrendingUp, FiUsers, FiZap } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import LoadingScreen from "@/components/LoadingScreen";
import ModeGrid from "@/components/ModeGrid";
import AnimatedNumber from "@/components/AnimatedNumber";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";

const MODES = [
  { value: "classic", labelKey: "mode.classic" },
  { value: "friends", labelKey: "mode.friends" },
  { value: "party", labelKey: "mode.party" },
  { value: "funny", labelKey: "mode.funny" },
  { value: "couples", labelKey: "mode.couples" },
  { value: "challenge", labelKey: "mode.challenge" },
  { value: "random", labelKey: "mode.random" },
  { value: "custom", labelKey: "mode.custom" },
  { value: "solo", labelKey: "mode.solo" },
];
const CATEGORIES = ["funny", "friendship", "personal", "relationship", "romantic", "embarrassing", "creative", "adventure", "random"];

/**
 * Numeric form field that never fights the user's keystrokes.
 *
 * The previous controlled inputs clamped the value on EVERY change event,
 * so clearing the field instantly snapped it back to the minimum and typing
 * a multi-digit number overwrote itself mid-edit. This field keeps a local
 * string while the user is typing and only parses + clamps to [min, max]
 * when the value is committed (blur / Enter / form submit reads the last
 * committed number, and clicking a submit button blurs first).
 */
function NumberField({ value, min, max, step, onCommit }) {
  const [text, setText] = useState(String(value));
  const [editing, setEditing] = useState(false);
  // Keep the visible text in sync with the committed value whenever the
  // user is not actively editing (e.g. defaults restored, stepper commit).
  useEffect(() => {
    if (!editing) setText(String(value));
  }, [value, editing]);
  const commit = (raw) => {
    const n = parseInt(raw, 10);
    if (Number.isNaN(n)) {
      setText(String(value)); // empty / invalid input reverts to the last good value
      return;
    }
    const clamped = Math.max(min, Math.min(max, n));
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };
  return (
    <input
      className="input"
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      value={text}
      onFocus={() => setEditing(true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => { setEditing(false); commit(e.target.value); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
    />
  );
}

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
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null); // { kind: "own" | "taken" | "password", code?, name? }
  const [form, setForm] = useState({
    name: "", password: "", visibility: "public", maxPlayers: 8, mode: "classic",
    language: "mixed", difficulty: "mixed", turnTimerSec: 0, skipLimit: 3,
    winScore: 50, categories: [],
  });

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

  const createRoom = () => {
    if (form.name.trim().length > 60 || form.maxPlayers < 2 || form.maxPlayers > 20) {
      toast("Please check the room name and player limit.", "error");
      return;
    }
    // Private rooms MUST have a password (the server rejects them
    // without one too) — catch it here with a clear inline message.
    if (form.visibility === "private" && !form.password.trim()) {
      setCreateError({ kind: "password" });
      return;
    }
    setCreating(true);
    setCreateError(null);
    const sock = getSocket();
    const { visibility, ...rest } = form;
    const payload = {
      name: form.name.trim(),
      password: form.password || undefined,
      // Room type alone decides listing + spectating; the password (if any)
      // independently gates seat joins, in public rooms too.
      settings: { ...rest, isPublic: visibility === "public" },
    };
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      sock.off("connect", send);
      setCreating(false);
      if (res?.ok) router.push(`/room/${res.code}`);
      else if (res?.errorCode === "already-have-room") {
        // Server says this user already hosts a live room — show where it is.
        setCreateError({ kind: "own", code: res.roomCode, name: res.roomName });
      } else if (res?.errorCode === "room-name-taken") {
        setCreateError({ kind: "taken", name: res.roomName });
      } else if (res?.errorCode === "password-required") {
        setCreateError({ kind: "password" });
      } else toast(res?.error || "Could not create the room.", "error");
    };
    const send = () => {
      sock.emit("room:create", payload, finish);
    };
    const timeout = setTimeout(() => finish({ error: "Connection timed out. Please try again." }), 12000);
    if (sock.connected) send();
    else sock.once("connect", send);
  };

  const quickMatch = () => {
    const open = rooms.find((r) => r.status === "lobby" && !r.hasPassword && r.playerCount < r.maxPlayers);
    if (open) router.push(`/room/${open.code}`);
    else {
      toast("No open rooms right now — creating one for you.", "info");
      setShowCreate(true);
    }
  };

  // Text / select / checkbox fields only. Numeric fields go through
  // NumberField, which clamps on commit instead of on every keystroke.
  const set = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: v }));
  };
  const toggleCat = (c) =>
    setForm((f) => ({
      ...f,
      categories: f.categories.includes(c) ? f.categories.filter((x) => x !== c) : [...f.categories, c],
    }));

  return (
    <div className="space-y-6">
      <section className="dashboard-hero dashboard-hero--art flex flex-wrap items-center justify-between gap-5 px-5 py-6 sm:px-7 sm:py-7">
        <div className="relative z-10">
          <p className="eyebrow mb-2">Your game space</p>
          <h1 className="text-2xl font-extrabold sm:text-3xl">{t("dash.hey", { name: user.username })}</h1>
          <p className="mt-2 text-sm text-zinc-300">{t("dash.level")} {user.stats?.level || 1} · {user.stats?.xp || 0} XP · {user.stats?.gamesWon || 0} {t("dash.wins")} · {user.stats?.coins || 0} {t("dash.coins")}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button onClick={quickMatch} className="btn-primary px-6 py-3"><FiPlay /> {t("land.playNow")}</button>
            <button onClick={() => setShowCreate(true)} className="btn-ghost px-6 py-3"><FiPlus /> {t("land.createRoomBtn")}</button>
          </div>
        </div>
        <div className="relative z-10 grid min-w-full grid-cols-3 gap-2 sm:min-w-[330px]">
          <div className="stat-tile text-center"><p className="text-xl font-extrabold text-paper">{typeof stats?.onlinePlayers === "number" ? <AnimatedNumber value={stats.onlinePlayers} /> : "—"}</p><p className="mt-1 text-[11px] text-muted">{t("dash.online")}</p></div>
          <div className="stat-tile text-center"><p className="text-xl font-extrabold text-paper">{typeof stats?.activeRooms === "number" ? <AnimatedNumber value={stats.activeRooms} /> : "—"}</p><p className="mt-1 text-[11px] text-muted">{t("dash.rooms")}</p></div>
          <div className="stat-tile text-center"><p className="text-xl font-extrabold text-paper">{typeof stats?.gamesInProgress === "number" ? <AnimatedNumber value={stats.gamesInProgress} /> : "—"}</p><p className="mt-1 text-[11px] text-muted">{t("dash.inGame")}</p></div>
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

      <div className="grid gap-3 sm:grid-cols-3">
        <button onClick={() => setShowCreate((v) => !v)} className="btn-primary py-3.5"><FiPlus /> {t("dash.createRoom")}</button>
        <button onClick={quickMatch} className="btn-secondary py-3.5"><FiZap /> {t("dash.quickMatch")}</button>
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
      </div>

      {showCreate && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="card p-5">
          <h2 className="font-bold">{t("dash.createTitle")}</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ModeGrid
              mode={form.mode}
              difficulty={form.difficulty}
              onPick={(p) => setForm((f) => ({ ...f, mode: p.mode, difficulty: p.difficulty }))}
            />
            <div>
              <label className="label">{t("dash.roomName")}</label>
              <input className="input" maxLength={60} placeholder={t("dash.roomNamePh")} value={form.name} onChange={(e) => { set("name")(e); setCreateError(null); }} />
            </div>
            <div>
              <label className="label">{form.visibility === "private" ? t("dash.passwordReq") : t("dash.passwordOpt")}</label>
              <input className="input" type="password" maxLength={40} placeholder={t("dash.passwordPh")} value={form.password} onChange={(e) => { set("password")(e); setCreateError(null); }} />
            </div>
            <div>
              <label className="label">{t("dash.roomType")}</label>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1" role="group" aria-label={t("dash.roomType")}>
                {[
                  { value: "public", icon: FiGlobe, label: t("dash.typePublic") },
                  { value: "private", icon: FiLock, label: t("dash.typePrivate") },
                ].map(({ value, icon: Icon, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={form.visibility === value}
                    onClick={() => setForm((f) => ({ ...f, visibility: value }))}
                    className={`flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors ${
                      form.visibility === value ? "bg-primary text-[#2A1500]" : "text-muted hover:text-white"
                    }`}
                  >
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="label">{t("dash.mode")}</label>
              <select className="input" value={form.mode} onChange={set("mode")}>
                {MODES.map((m) => <option key={m.value} value={m.value}>{t(m.labelKey)}</option>)}
              </select>
            </div>
            <div>
              <label className="label">{t("dash.maxPlayers")}</label>
              <NumberField min={2} max={20} value={form.maxPlayers} onCommit={(n) => setForm((f) => ({ ...f, maxPlayers: n }))} />
            </div>
            <div>
              <label className="label">{t("dash.language")}</label>
              <select className="input" value={form.language} onChange={set("language")}>
                <option value="mixed">{t("langOpt.mixed")}</option>
                <option value="en">{t("langOpt.en")}</option>
                <option value="bn">{t("langOpt.bn")}</option>
              </select>
            </div>
            <div>
              <label className="label">{t("dash.difficulty")}</label>
              <select className="input" value={form.difficulty} onChange={set("difficulty")}>
                <option value="mixed">{t("diff.mixed")}</option>
                <option value="easy">{t("diff.easy")}</option>
                <option value="medium">{t("diff.medium")}</option>
                <option value="hard">{t("diff.hard")}</option>
              </select>
            </div>
            <div>
              <label className="label">{t("dash.turnTimer")}</label>
              <NumberField min={0} max={300} step={15} value={form.turnTimerSec} onCommit={(n) => setForm((f) => ({ ...f, turnTimerSec: n }))} />
            </div>
            <div>
              <label className="label">{t("dash.skipLimit")}</label>
              <NumberField min={0} max={10} value={form.skipLimit} onCommit={(n) => setForm((f) => ({ ...f, skipLimit: n }))} />
            </div>
            <div>
              <label className="label">{t("dash.pointsToWin")}</label>
              <select className="input" value={form.winScore} onChange={(e) => setForm((f) => ({ ...f, winScore: Number(e.target.value) }))}>
                {[25, 50, 75, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>
          {form.mode === "custom" && (
            <div className="mt-4">
              <label className="label">{t("dash.categories")}</label>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map((c) => (
                  <button key={c} onClick={() => toggleCat(c)}
                    aria-pressed={form.categories.includes(c)}
                    className={`rounded-full px-3.5 py-2 text-sm capitalize transition-all duration-200 ease-out active:scale-95 ${form.categories.includes(c) ? "bg-primary font-bold text-[#2A1500]" : "bg-white/5 text-muted hover:bg-white/10 hover:text-white"}`}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="mt-4 text-xs leading-5 text-muted">{t("dash.modeHint")}</p>
          {createError?.kind === "own" && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/20 bg-amber-400/[.06] p-4 text-sm">
              <p className="min-w-0 flex-1 text-amber-100">{t("dash.errAlreadyRoom", { name: createError.name, code: createError.code })}</p>
              <Link href={`/room/${createError.code}`} className="btn-primary shrink-0 px-4 py-2 text-sm">{t("dash.goToRoom")}</Link>
            </div>
          )}
          {createError?.kind === "taken" && (
            <div className="mt-4 rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm text-rose-200">
              {t("dash.errNameTaken", { name: createError.name })}
            </div>
          )}
          {createError?.kind === "password" && (
            <div className="mt-4 rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm text-rose-200">
              {t("dash.errPasswordRequired")}
            </div>
          )}
          <div className="mt-5 flex gap-2">
            <button onClick={createRoom} disabled={creating} className="btn-primary">
              {creating ? t("dash.creating") : t("dash.createEnter")}
            </button>
            <button onClick={() => setShowCreate(false)} className="btn-ghost">{t("dash.cancel")}</button>
          </div>
        </motion.div>
      )}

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
                <span className="text-sm font-medium">{f.username}</span>
                <span className="ml-auto text-xs text-muted">Lv {f.stats?.level || 1}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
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
