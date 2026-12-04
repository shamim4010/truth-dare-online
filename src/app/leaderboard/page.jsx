"use client";

import { useEffect, useState } from "react";
import { FiAward } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

function Board() {
  const me = useStore((s) => s.user);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/users/leaderboard")
      .then((d) => setRows(d.leaderboard || []))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="text-red-400">{error}</p>;
  if (!rows) return <p className="text-muted">Loading leaderboard…</p>;
  if (rows.length === 0) {
    return (
      <div className="card p-10 text-center text-muted">
        <FiAward className="mx-auto text-4xl text-primary" />
        <p className="mt-3">No games played yet. Be the first champion.</p>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      {rows.map((row) => (
        <div
          key={row.user.id}
          className={`flex items-center gap-3 border-b border-white/5 px-4 py-3 last:border-0 ${
            row.user.id === me.id ? "bg-primary/10" : ""
          }`}
        >
          <span className={`tnum w-8 text-center font-extrabold ${
            row.rank === 1 ? "text-primary" : row.rank === 2 ? "text-paper" : row.rank === 3 ? "text-[#C97E4E]" : "text-muted"
          }`}>
            {row.rank}
          </span>
          <Avatar user={row.user} size={38} />
          <div>
            <p className="font-semibold">
              {row.user.username}
              {row.user.id === me.id && <span className="text-muted"> (you)</span>}
              {row.online && <span className="ml-2 inline-block h-2 w-2 rounded-full bg-emerald-400" />}
            </p>
            <p className="text-xs text-muted">
              Level {row.user.stats?.level || 1} · {row.user.stats?.gamesWon || 0} wins / {row.user.stats?.gamesPlayed || 0} games
            </p>
          </div>
          <span className="ml-auto font-bold">{row.user.stats?.totalScore || 0} pts</span>
        </div>
      ))}
    </div>
  );
}

export default function LeaderboardPage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-1 text-2xl font-extrabold">Leaderboard</h1>
        <p className="mb-5 text-sm text-muted">Top players by lifetime points across all games.</p>
        <Board />
      </div>
    </AuthGuard>
  );
}
