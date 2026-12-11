"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FiArrowLeft, FiEye, FiLock, FiPlay, FiRefreshCw, FiSearch, FiSettings, FiUsers } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import { api, PUBLIC_ROOMS_POLL_MS } from "@/lib/api";
import { useT } from "@/lib/i18n";
import AnimeBanner from "@/components/AnimeBanner";
import "../banner-watch.css"; // --banner-watch art: Midnight banner on this page only

const FILTERS = [
  { value: "all", labelKey: "watch.filterAll" },
  { value: "lobby", labelKey: "watch.filterLobby" },
  { value: "playing", labelKey: "watch.filterLive" },
  { value: "seats", labelKey: "watch.filterSeats" },
];

function WatchList() {
  const t = useT();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const visible = rooms.filter((r) => {
    if (filter === "lobby" && r.status !== "lobby") return false;
    if (filter === "playing" && r.status !== "playing") return false;
    if (filter === "seats" && r.playerCount >= r.maxPlayers) return false;
    if (q && !(r.name || "").toLowerCase().includes(q) && !(r.code || "").toLowerCase().includes(q) && !(r.hostName || "").toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  const load = useCallback(async () => {
    try {
      const data = await api("/api/rooms/public");
      setRooms((data.rooms || []).filter((r) => r.status === "lobby" || r.status === "playing"));
      setError("");
    } catch (err) {
      setError(err?.message || "Could not load live rooms.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, PUBLIC_ROOMS_POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="btn-ghost hit-44 rounded-full px-0" aria-label={t("nav.dashboard")}>
            <FiArrowLeft size={18} />
          </Link>
          <div>
            <p className="eyebrow mb-0.5">Spectate &amp; Join</p>
            <h1 className="text-2xl font-extrabold sm:text-3xl">{t("watch.title")}</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load} className="btn-ghost px-3 py-2 text-xs"><FiRefreshCw /> {t("dash.refresh")}</button>
          <Link href="/settings" className="btn-ghost hit-44 rounded-full px-0" aria-label={t("nav.settings")}>
            <FiSettings size={17} />
          </Link>
        </div>
      </div>
      <p className="max-w-xl text-sm text-zinc-300">{t("watch.subtitle")}</p>
      <AnimeBanner variant="watch" />

      <div className="search-bar-wrap">
        <FiSearch className="search-bar-ic" size={17} aria-hidden />
        <input
          type="search"
          className="search-bar-input"
          placeholder="Search rooms by name, code or host…"
          aria-label="Search rooms"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t("watch.title")}>
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={`filter-chip ${filter === f.value ? "is-active" : ""}`}
          >
            {t(f.labelKey)}
            <span className="filter-chip-count">
              {f.value === "all" ? rooms.length
                : f.value === "lobby" ? rooms.filter((r) => r.status === "lobby").length
                : f.value === "playing" ? rooms.filter((r) => r.status === "playing").length
                : rooms.filter((r) => r.playerCount < r.maxPlayers).length}
            </span>
          </button>
        ))}
      </div>

      <div className="card p-4 sm:p-5">
        {loading && rooms.length === 0 && (
          <div className="grid gap-2 py-4" aria-label="Loading live rooms">
            {[0, 1, 2].map((item) => <div key={item} className="skeleton h-[68px]" />)}
          </div>
        )}
        {!loading && error && rooms.length === 0 && (
          <div className="rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm">
            <p className="text-rose-200">{error}</p>
            <button onClick={load} className="mt-3 text-xs font-bold text-primary hover:text-white">Try again</button>
          </div>
        )}
        {!loading && !error && rooms.length === 0 && (
          <div className="py-10 text-center text-muted">
            <FiEye className="mx-auto mb-2 text-3xl" />
            <p>{t("watch.empty")}</p>
          </div>
        )}
        {!loading && !error && rooms.length > 0 && visible.length === 0 && (
          <div className="py-10 text-center text-muted">
            <FiEye className="mx-auto mb-2 text-3xl" />
            <p>{t("watch.empty")}</p>
          </div>
        )}
        <div className="space-y-3">
          {visible.map((r) => (
            <div key={r.code} className="room-row flex flex-wrap items-center gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 truncate font-bold text-white">
                    {r.name} {r.hasPassword && <FiLock size={13} className="shrink-0 text-muted" aria-label="Password required" />}
                    {r.status === "playing" ? (
                      <span className="ml-1 inline-flex shrink-0 items-center gap-1.5 rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold text-red-300 border border-red-400/25"><span className="h-1.5 w-1.5 rounded-full bg-red-400" />{t("watch.live")}</span>
                    ) : (
                      <span className="ml-1 shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-zinc-200">{t("watch.lobbyStatus")}</span>
                    )}
                  </p>
                  <span className="room-count-badge tnum shrink-0">{r.playerCount}/{r.maxPlayers}</span>
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  #{r.code} · {t("watch.host", { name: r.hostName || "—" })}
                  {r.spectatorCount > 0 && <> · <FiEye size={12} className="inline" /> {t("watch.watching", { n: r.spectatorCount })}</>}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <div className="flex -space-x-2 mr-1">
                    {r.players.slice(0, 5).map((p) => <Avatar key={p.userId} user={p} size={26} />)}
                  </div>
                  <span className="meta-pill">{t(`mode.${r.mode}`)}</span>
                  {r.mode === "adult" && <span className="badge-18">18+</span>}
                  <span className="meta-pill">{r.language === "bn" ? "বাংলা" : r.language === "en" ? "English" : "BN + EN"}</span>
                </div>
              </div>
              <div className="ml-auto flex items-center gap-2">
                {r.status === "lobby" && (
                  <Link href={`/room/${r.code}`} className="btn-ghost px-4 py-2 text-sm">
                    <FiPlay /> {t("watch.joinPlay")}
                  </Link>
                )}
                <Link href={`/room/${r.code}?watch=1`} className="btn-primary px-4 py-2 text-sm">
                  <FiEye /> {t("watch.btn")}
                </Link>
              </div>
            </div>
          ))}
        </div>
        {rooms.length > 0 && (
          <p className="mt-4 flex items-center gap-1.5 text-[11px] text-muted">
            <FiUsers size={12} /> Live list · refreshes automatically
          </p>
        )}
      </div>
    </div>
  );
}

export default function WatchPage() {
  return (
    <AuthGuard>
      <WatchList />
    </AuthGuard>
  );
}
