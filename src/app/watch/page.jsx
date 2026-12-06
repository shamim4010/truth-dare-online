"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FiEye, FiLock, FiPlay, FiRefreshCw, FiUsers } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Global Watch page: every public room that is live right now (lobby or
 * mid-game), refreshed by polling — the same pattern as the dashboard list.
 * "Watch" opens the room in spectator mode (?watch=1): no player seat, no
 * effect on the game, and none of the players' private state (the server
 * never sends spectators the dealer's private card preview).
 */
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

  const visible = rooms.filter((r) => {
    if (filter === "lobby") return r.status === "lobby";
    if (filter === "playing") return r.status === "playing";
    if (filter === "seats") return r.playerCount < r.maxPlayers;
    return true;
  });

  const load = useCallback(async () => {
    try {
      const data = await api("/api/rooms/public");
      // Finished rooms are over — the watch list is for live games only.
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
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-1">Spectate</p>
          <h1 className="text-2xl font-extrabold sm:text-3xl">{t("watch.title")}</h1>
          <p className="mt-2 max-w-xl text-sm text-zinc-300">{t("watch.subtitle")}</p>
        </div>
        <button onClick={load} className="btn-ghost px-3 py-2 text-xs"><FiRefreshCw /> {t("dash.refresh")}</button>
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

      <div className="card p-5">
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
        <div className="space-y-2">
          {visible.map((r) => (
            <div key={r.code} className="room-row flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 truncate font-semibold">
                  {r.name} {r.hasPassword && <FiLock size={13} className="shrink-0 text-muted" aria-label="Password required" />}
                  {r.status === "playing" ? (
                    <span className="ml-1 inline-flex shrink-0 items-center gap-1.5 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300"><span className="h-1.5 w-1.5 rounded-full bg-red-400" />{t("watch.live")}</span>
                  ) : (
                    <span className="ml-1 shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-zinc-300">{t("watch.lobbyStatus")}</span>
                  )}
                </p>
                <p className="text-xs text-muted">
                  {r.code} · {t("watch.host", { name: r.hostName || "—" })} ·{" "}
                  {t("watch.players", { n: r.playerCount, max: r.maxPlayers })}
                  {r.spectatorCount > 0 && <> · <FiEye size={12} className="inline" /> {t("watch.watching", { n: r.spectatorCount })}</>}
                </p>
                <p className="mt-1.5 flex flex-wrap gap-1.5">
                  <span className="meta-pill">{t(`mode.${r.mode}`)}</span>
                  <span className="meta-pill">{r.language === "bn" ? "বাংলা" : r.language === "en" ? "English" : "BN + EN"}</span>
                </p>
              </div>
              <div className="ml-auto flex -space-x-2">
                {r.players.slice(0, 5).map((p) => <Avatar key={p.userId} user={p} size={28} />)}
              </div>
              {r.status === "lobby" && (
                <Link href={`/room/${r.code}`} className="btn-ghost px-4 py-2 text-sm">
                  <FiPlay /> {t("watch.joinPlay")}
                </Link>
              )}
              <Link href={`/room/${r.code}?watch=1`} className="btn-primary px-4 py-2 text-sm">
                <FiEye /> {t("watch.btn")}
              </Link>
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
