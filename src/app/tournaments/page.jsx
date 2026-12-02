"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

/** Tournaments — Phase 2 module. Create/join/lobby are functional;
 * automated bracket matches are scheduled for a later phase. */
function TournamentsView() {
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const [items, setItems] = useState(null);
  const [form, setForm] = useState({ name: "", mode: "classic", maxPlayers: 8 });
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api("/api/tournaments");
      setItems(d.tournaments || []);
    } catch (e) { toast(e.message, "error"); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setCreating(true);
    try {
      await api("/api/tournaments", {
        method: "POST",
        body: { name: form.name.trim(), mode: form.mode, maxPlayers: Number(form.maxPlayers) },
      });
      toast("Tournament created!", "success");
      setForm({ name: "", mode: "classic", maxPlayers: 8 });
      load();
    } catch (e) { toast(e.message, "error"); } finally { setCreating(false); }
  };

  const join = async (id) => {
    try { await api(`/api/tournaments/${id}/join`, { method: "POST" }); toast("Registered!", "success"); load(); }
    catch (e) { toast(e.message, "error"); }
  };
  const leave = async (id) => {
    try { await api(`/api/tournaments/${id}/leave`, { method: "POST" }); load(); }
    catch (e) { toast(e.message, "error"); }
  };
  const start = async (id) => {
    try { await api(`/api/tournaments/${id}/start`, { method: "POST" }); toast("Tournament started!", "success"); load(); }
    catch (e) { toast(e.message, "error"); }
  };

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h2 className="font-bold">Create a tournament <span className="ml-1 rounded bg-accent/20 px-1.5 py-0.5 text-[10px] text-accent">Phase 2</span></h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_160px_120px_auto]">
          <input className="input" placeholder="Tournament name" maxLength={80} value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          <select className="input" value={form.mode} onChange={(e) => setForm((f) => ({ ...f, mode: e.target.value }))}>
            {["classic", "party", "funny", "challenge", "couples"].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <input className="input" type="number" min={4} max={64} value={form.maxPlayers}
            onChange={(e) => setForm((f) => ({ ...f, maxPlayers: e.target.value }))} />
          <button className="btn-primary" disabled={creating || form.name.trim().length < 3} onClick={create}>Create</button>
        </div>
      </div>

      {!items && <p className="text-muted">Loading tournaments…</p>}
      {items && items.length === 0 && (
        <div className="card p-10 text-center text-muted">
          <p className="text-4xl">🏟️</p>
          <p className="mt-2">No tournaments yet. Create the first one!</p>
        </div>
      )}
      {(items || []).map((t) => {
        const mine = t.players.some((p) => p.user.id === user.id);
        const isHost = t.hostId === user.id;
        return (
          <div key={t.id} className="card p-5">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <h3 className="font-bold">{t.name}</h3>
                <p className="text-xs text-muted">
                  Host: {t.hostName} · {t.mode} · {t.players.length}/{t.maxPlayers} players ·{" "}
                  <span className="capitalize">{t.status}</span>
                </p>
              </div>
              <div className="ml-auto flex gap-2">
                {t.status === "registration" && !mine && (
                  <button className="btn-primary px-4 py-2 text-sm" onClick={() => join(t.id)}>Register</button>
                )}
                {t.status === "registration" && mine && !isHost && (
                  <button className="btn-ghost px-4 py-2 text-sm" onClick={() => leave(t.id)}>Leave</button>
                )}
                {t.status === "registration" && isHost && (
                  <button className="btn-secondary px-4 py-2 text-sm" disabled={t.players.length < 4} onClick={() => start(t.id)}>
                    Start ({t.players.length}/4+)
                  </button>
                )}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {t.players.map(({ participant, user: u }) => (
                <span key={participant.id} className="flex items-center gap-1.5 rounded-full bg-white/5 py-1 pl-1 pr-3 text-xs">
                  <Avatar user={u} size={22} /> #{participant.seed} {u.username}
                </span>
              ))}
            </div>
            {t.status === "running" && (
              <p className="mt-3 text-xs text-muted">
                Bracket matches run in regular rooms — the host creates a room and invites participants.
                Automated brackets arrive in a later phase.
              </p>
            )}
          </div>
        );
      })}
      <p className="text-center text-xs text-muted">
        Looking for a regular game? <Link href="/" className="text-primary hover:underline">Back to dashboard</Link>
      </p>
    </div>
  );
}

export default function TournamentsPage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-1 text-2xl font-extrabold">Tournaments</h1>
        <p className="mb-5 text-sm text-muted">Compete in seeded brackets with other players.</p>
        <TournamentsView />
      </div>
    </AuthGuard>
  );
}
