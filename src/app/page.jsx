"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { FiPlay, FiPlus, FiRefreshCw, FiUsers, FiZap } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useStore } from "@/lib/store";

const MODES = [
  { value: "classic", label: "Classic" },
  { value: "friends", label: "Friends Only" },
  { value: "party", label: "Party" },
  { value: "funny", label: "Funny" },
  { value: "couples", label: "Couples" },
  { value: "challenge", label: "Challenge" },
  { value: "random", label: "Random Multiplayer" },
  { value: "custom", label: "Custom" },
  { value: "solo", label: "Solo Practice" },
];
const CATEGORIES = ["funny", "friendship", "personal", "relationship", "romantic", "embarrassing", "creative", "adventure", "random"];

function Landing() {
  return (
    <div className="py-14 text-center">
      <motion.h1
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-5xl font-black tracking-tight sm:text-6xl"
      >
        <span className="bg-gradient-to-r from-primary via-accent to-secondary bg-clip-text text-transparent">
          TRUTH &amp; DARE
        </span>
      </motion.h1>
      <p className="mx-auto mt-4 max-w-xl text-muted">
        The online multiplayer party game. Spin the bottle, pick Truth or Dare, answer honestly,
        prove your dares with a photo — first to 50 points wins.
      </p>
      <div className="mt-8 flex justify-center gap-3">
        <Link href="/register" className="btn-primary px-7 py-3">Create Account</Link>
        <Link href="/login" className="btn-ghost px-7 py-3">Log In / Guest</Link>
      </div>
      <div className="mx-auto mt-12 grid max-w-3xl gap-4 text-left sm:grid-cols-3">
        {[
          ["🎡", "Real-time rooms", "2–20 players, public or private rooms, invite links and live chat."],
          ["🃏", "Random + Custom cards", "Friends deal you random cards from the bank — or write their own."],
          ["🏆", "Levels & achievements", "Earn XP, unlock badges and climb the global leaderboard."],
        ].map(([icon, title, body]) => (
          <div key={title} className="card p-5">
            <div className="text-3xl">{icon}</div>
            <h3 className="mt-2 font-bold">{title}</h3>
            <p className="mt-1 text-sm text-muted">{body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Dashboard() {
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const router = useRouter();
  const [stats, setStats] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [friends, setFriends] = useState([]);
  const [joinCode, setJoinCode] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    name: "", password: "", isPublic: true, maxPlayers: 8, mode: "classic",
    language: "mixed", difficulty: "mixed", turnTimerSec: 0, skipLimit: 3,
    winScore: 50, categories: [],
  });

  const loadRooms = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([api("/api/rooms/public"), api("/api/rooms/meta/stats")]);
      setRooms(r.rooms || []);
      setStats(s);
    } catch { /* ignore */ }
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
    setCreating(true);
    const sock = getSocket();
    const payload = {
      name: form.name.trim(),
      password: form.password || undefined,
      settings: { ...form, isPublic: form.isPublic },
    };
    const send = () => {
      sock.emit("room:create", payload, (res) => {
        setCreating(false);
        if (res?.ok) router.push(`/room/${res.code}`);
        else toast(res?.error || "Could not create the room.", "error");
      });
    };
    if (sock.connected) send();
    else sock.once("connect", send);
  };

  const quickMatch = () => {
    const open = rooms.find((r) => r.status === "lobby" && !r.hasPassword && r.playerCount < r.maxPlayers);
    if (open) router.push(`/room/${open.code}`);
    else {
      toast("No open rooms right now — creating one for you!", "info");
      setShowCreate(true);
    }
  };

  const set = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: e.target.type === "number" ? Number(v) : v }));
  };
  const toggleCat = (c) =>
    setForm((f) => ({
      ...f,
      categories: f.categories.includes(c) ? f.categories.filter((x) => x !== c) : [...f.categories, c],
    }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Hey, {user.username} 👋</h1>
          <p className="text-sm text-muted">
            Level {user.stats?.level || 1} · {user.stats?.xp || 0} XP · {user.stats?.gamesWon || 0} wins · 🪙 {user.stats?.coins || 0}
          </p>
        </div>
        {stats && (
          <div className="flex gap-4 text-center text-sm">
            <div><p className="text-lg font-bold text-secondary">{stats.onlinePlayers}</p><p className="text-muted">online</p></div>
            <div><p className="text-lg font-bold text-primary">{stats.activeRooms}</p><p className="text-muted">rooms</p></div>
            <div><p className="text-lg font-bold text-accent">{stats.gamesInProgress}</p><p className="text-muted">in game</p></div>
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <button onClick={() => setShowCreate((v) => !v)} className="btn-primary py-3.5"><FiPlus /> Create Room</button>
        <button onClick={quickMatch} className="btn-secondary py-3.5"><FiZap /> Quick Match</button>
        <div className="flex gap-2">
          <input className="input uppercase" placeholder="ROOM CODE" maxLength={6}
            value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} />
          <button
            className="btn-ghost shrink-0"
            disabled={joinCode.trim().length < 4}
            onClick={() => router.push(`/room/${joinCode.trim()}`)}
          >
            <FiPlay /> Join
          </button>
        </div>
      </div>

      {showCreate && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="card p-5">
          <h2 className="font-bold">Create a room</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="label">Room name</label>
              <input className="input" maxLength={60} placeholder="Friday Adda" value={form.name} onChange={set("name")} />
            </div>
            <div>
              <label className="label">Password (optional)</label>
              <input className="input" type="password" maxLength={40} placeholder="Private room password" value={form.password} onChange={set("password")} />
            </div>
            <div>
              <label className="label">Game mode</label>
              <select className="input" value={form.mode} onChange={set("mode")}>
                {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Max players (2–20)</label>
              <input className="input" type="number" min={2} max={20} value={form.maxPlayers} onChange={set("maxPlayers")} />
            </div>
            <div>
              <label className="label">Language</label>
              <select className="input" value={form.language} onChange={set("language")}>
                <option value="mixed">Mixed (BN + EN)</option>
                <option value="en">English</option>
                <option value="bn">বাংলা</option>
              </select>
            </div>
            <div>
              <label className="label">Difficulty</label>
              <select className="input" value={form.difficulty} onChange={set("difficulty")}>
                <option value="mixed">Mixed</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
            <div>
              <label className="label">Turn timer (seconds, 0 = off)</label>
              <input className="input" type="number" min={0} max={300} step={15} value={form.turnTimerSec} onChange={set("turnTimerSec")} />
            </div>
            <div>
              <label className="label">Skip limit per player</label>
              <input className="input" type="number" min={0} max={10} value={form.skipLimit} onChange={set("skipLimit")} />
            </div>
            <div>
              <label className="label">Points to win</label>
              <select className="input" value={form.winScore} onChange={(e) => setForm((f) => ({ ...f, winScore: Number(e.target.value) }))}>
                {[25, 50, 75, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>
          {form.mode === "custom" && (
            <div className="mt-4">
              <label className="label">Categories (Custom mode)</label>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map((c) => (
                  <button key={c} onClick={() => toggleCat(c)}
                    className={`rounded-full px-3 py-1 text-sm capitalize ${form.categories.includes(c) ? "bg-primary text-white" : "bg-white/5 text-muted"}`}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
          )}
          <label className="mt-4 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isPublic} onChange={set("isPublic")} className="h-4 w-4 accent-violet-500" />
            Public room (listed on the dashboard)
          </label>
          <div className="mt-5 flex gap-2">
            <button onClick={createRoom} disabled={creating} className="btn-primary">
              {creating ? "Creating…" : "Create & Enter Room"}
            </button>
            <button onClick={() => setShowCreate(false)} className="btn-ghost">Cancel</button>
          </div>
        </motion.div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">Public Rooms</h2>
            <button onClick={loadRooms} className="btn-ghost px-2.5 py-1.5 text-xs"><FiRefreshCw /> Refresh</button>
          </div>
          {rooms.length === 0 && (
            <div className="py-10 text-center text-muted">
              <FiUsers className="mx-auto mb-2 text-3xl" />
              <p>No public rooms right now. Create the first one!</p>
            </div>
          )}
          <div className="space-y-2">
            {rooms.map((r) => (
              <div key={r.code} className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.04] px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{r.name} {r.hasPassword && "🔒"}</p>
                  <p className="text-xs text-muted">
                    {r.code} · {r.mode} · {r.status === "playing" ? "In game" : "Lobby"} · {r.playerCount}/{r.maxPlayers} players
                  </p>
                </div>
                <div className="ml-auto flex -space-x-2">
                  {r.players.slice(0, 5).map((p) => <Avatar key={p.userId} user={p} size={28} />)}
                </div>
                <Link href={`/room/${r.code}`} className="btn-primary px-4 py-2 text-sm">
                  {r.status === "playing" ? "Spectate" : "Join"}
                </Link>
              </div>
            ))}
          </div>
        </div>

        <div className="card h-fit p-5">
          <h2 className="font-bold">Friends Online</h2>
          {friends.length === 0 && (
            <p className="mt-3 text-sm text-muted">
              No friends online. <Link href="/friends" className="text-primary hover:underline">Add friends</Link> to invite them to rooms.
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
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/10 border-t-primary" />
      </div>
    );
  }
  if (!user) return <Landing />;
  return (
    <AuthGuard>
      <Dashboard />
    </AuthGuard>
  );
}
