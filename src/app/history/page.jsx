"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FiClock } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import { api } from "@/lib/api";
import { POINTS_ENABLED } from "@/lib/features";
import AnimeBanner from "@/components/AnimeBanner";
import "../banner-cozy.css"; // --banner-cozy art: Midnight banner on this page only

function HistoryList() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/users/me/history")
      .then((d) => setItems(d.history || []))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="text-red-400">{error}</p>;
  if (!items) return <p className="text-muted">Loading history…</p>;
  if (items.length === 0) {
    return (
      <div>
        <AnimeBanner variant="cozy" />
        <div className="card p-10 text-center text-muted">
          <FiClock className="mx-auto text-4xl" />
          <p className="mt-3">You have not played any games yet.</p>
          <Link href="/" className="btn-primary mt-4">Play Now</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <AnimeBanner variant="cozy" />
      {items.map((h) => (
        <div key={h.sessionId} className="card flex flex-wrap items-center gap-3 p-4">
          <span className={`rounded-lg px-2.5 py-1 text-xs font-bold ${h.won ? "bg-emerald-500/20 text-emerald-300" : "bg-white/5 text-muted"}`}>
            {h.won ? "Won" : h.status === "finished" ? "Finished" : h.status}
          </span>
          <div>
            <p className="font-semibold">Room {h.roomCode} · {h.mode}</p>
            <p className="text-xs text-muted">
              {new Date(h.startedAt).toLocaleString()} · {h.playerCount} players
              {h.winnerName && <> · Winner: {h.winnerName}</>}
            </p>
          </div>
          {POINTS_ENABLED && <span className="ml-auto font-bold">{h.myScore} pts</span>}
        </div>
      ))}
    </div>
  );
}

export default function HistoryPage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-1 text-2xl font-extrabold">Game History</h1>
        <p className="mb-5 text-sm text-muted">Your recent matches and results.</p>
        <HistoryList />
      </div>
    </AuthGuard>
  );
}
