"use client";

import { useCallback, useEffect, useState } from "react";
import {
  FiAward, FiFlag, FiGrid, FiLock, FiPlay, FiRotateCw, FiUsers,
} from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import CustomSelect from "@/components/CustomSelect";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

const CATEGORIES = ["funny", "friendship", "personal", "relationship", "romantic", "embarrassing", "creative", "adventure", "random"];
// Report reason labels: the current behaviour-focused preset plus the
// retired keys older reports were filed under, so history renders too.
const REPORT_REASON_LABELS = {
  "bad-behaviour": "Bad behaviour",
  "abusive-language": "Abusive language",
  "chat-abuse": "Chat abuse / spam",
  cheating: "Cheating",
  abusive: "Abusive or hateful",
  "minor-safety": "Sexual content / minor safety concern",
  spam: "Spam or nonsense",
  other: "Other",
};

function CardManager({ kind }) {
  const toast = useStore((s) => s.toast);
  const base = kind === "truth" ? "/api/admin/questions" : "/api/admin/challenges";
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ textEn: "", textBn: "", category: "funny", difficulty: "easy" });

  const load = useCallback(async () => {
    try {
      const d = await api(base);
      setItems(d.items || []);
    } catch (e) { toast(e.message, "error"); }
  }, [base, toast]);

  useEffect(() => { load(); }, [load]);

  const add = async () => {
    try {
      await api(base, { method: "POST", body: form });
      setForm({ textEn: "", textBn: "", category: "funny", difficulty: "easy" });
      load();
    } catch (e) { toast(e.message, "error"); }
  };

  return (
    <div>
      <div className="card mb-4 p-4">
        <h3 className="font-bold">Add a {kind} card</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <input className="input" placeholder="English text" maxLength={300} value={form.textEn}
            onChange={(e) => setForm((f) => ({ ...f, textEn: e.target.value }))} />
          <input className="input" placeholder="বাংলা text" maxLength={300} value={form.textBn}
            onChange={(e) => setForm((f) => ({ ...f, textBn: e.target.value }))} />
          <CustomSelect value={form.category} onChange={(v) => setForm((f) => ({ ...f, category: v }))}
            options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
          <CustomSelect value={form.difficulty} onChange={(v) => setForm((f) => ({ ...f, difficulty: v }))}
            options={["easy", "medium", "hard"].map((d) => ({ value: d, label: d }))} />
        </div>
        <button className="btn-primary mt-3" disabled={form.textEn.trim().length < 3} onClick={add}>Add Card</button>
      </div>
      <p className="mb-2 text-sm text-muted">{items.length} cards (most recent first)</p>
      <div className="space-y-2">
        {items.map((c) => (
          <div key={c.id} className={`flex flex-wrap items-center gap-3 rounded-xl px-4 py-2.5 ${c.active ? "bg-white/[0.04]" : "bg-white/[0.02] opacity-50"}`}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{c.textEn}</p>
              <p className="truncate text-xs text-muted">{c.textBn || "—"} · {c.category} · {c.difficulty}</p>
            </div>
            <button className="btn-ghost px-3 py-1 text-xs"
              onClick={async () => {
                try { await api(`${base}/${c.id}`, { method: "PATCH", body: { active: !c.active } }); load(); }
                catch (e) { toast(e.message, "error"); }
              }}>
              {c.active ? "Disable" : "Enable"}
            </button>
            <button className="btn-ghost px-3 py-1 text-xs text-red-300"
              onClick={async () => {
                try { await api(`${base}/${c.id}`, { method: "DELETE" }); load(); }
                catch (e) { toast(e.message, "error"); }
              }}>
              Delete
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function AdminView() {
  const toast = useStore((s) => s.toast);
  const [tab, setTab] = useState("stats");
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [reports, setReports] = useState([]);
  const [denied, setDenied] = useState(false);
  const [loadError, setLoadError] = useState("");

  const loadStats = useCallback(async () => {
    try {
      const d = await api("/api/admin/stats");
      setStats(d);
      setLoadError("");
    } catch (e) {
      // Only an auth rejection means "not an admin". A network or
      // server failure used to land on the same "Admin access
      // required" card, sending real admins hunting for a permissions
      // problem that did not exist.
      if (e.status === 401 || e.status === 403) setDenied(true);
      else setLoadError(e.message || "Could not load the admin dashboard.");
    }
  }, []);

  useEffect(() => { loadStats(); }, [loadStats]);

  useEffect(() => {
    if (tab === "users") api("/api/admin/users").then((d) => setUsers(d.users || [])).catch((e) => toast(e.message, "error"));
    if (tab === "reports") api("/api/admin/reports").then((d) => setReports(d.reports || [])).catch((e) => toast(e.message, "error"));
  }, [tab, toast]);

  if (loadError && !stats) {
    return (
      <div className="rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm">
        <p className="text-rose-200">{loadError}</p>
        <button onClick={loadStats} className="mt-3 text-xs font-bold text-primary hover:text-white">Try again</button>
      </div>
    );
  }
  if (denied) {
    return (
      <div className="card p-10 text-center">
        <FiLock className="mx-auto text-4xl text-muted" />
        <p className="mt-3 font-semibold">Admin access required</p>
        <p className="mt-1 text-sm text-muted">Your account email must be listed in the server&apos;s ADMIN_EMAILS setting.</p>
      </div>
    );
  }
  if (!stats) return <p className="text-muted">Loading admin dashboard…</p>;

  const tabs = [
    ["stats", "Overview"], ["questions", "Truth Questions"], ["challenges", "Dare Challenges"],
    ["reports", `Reports (${stats.openReports})`], ["users", "Users"],
  ];

  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-2">
        {tabs.map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`rounded-full px-4 py-1.5 text-sm ${tab === key ? "bg-primary text-white" : "bg-white/5 text-muted hover:text-white"}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === "stats" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Total Users", stats.totalUsers, FiUsers],
              ["Games Played", stats.totalGames, FiPlay],
              ["Online Now", stats.onlinePlayers, null],
              ["Active Rooms", stats.activeRooms, FiGrid],
              ["Games In Progress", stats.gamesInProgress, FiRotateCw],
              ["Open Reports", stats.openReports, FiFlag],
              ["Tournaments", stats.totalTournaments, FiAward],
            ].map(([label, value, Icon]) => (
              <div key={label} className="card p-4">
                <p className="flex h-5 items-center text-primary">
                  {Icon ? <Icon size={20} /> : <span className="status-dot" aria-hidden />}
                </p>
                <p className="tnum mt-2 text-xl font-bold">{value}</p>
                <p className="text-xs text-muted">{label}</p>
              </div>
            ))}
          </div>
          <div className="card p-5">
            <h3 className="font-bold">Live rooms</h3>
            {stats.liveRooms.length === 0 && <p className="mt-2 text-sm text-muted">No live rooms.</p>}
            <div className="mt-2 space-y-1.5">
              {stats.liveRooms.map((r) => (
                <p key={r.code} className="rounded-lg bg-white/[0.04] px-3 py-2 text-sm">
                  <b>{r.name}</b> · {r.code} · {r.mode} · {r.status} · {r.playerCount}/{r.maxPlayers} players
                </p>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "questions" && <CardManager kind="truth" />}
      {tab === "challenges" && <CardManager kind="dare" />}

      {tab === "reports" && (
        <div className="space-y-2">
          {reports.length === 0 && <p className="text-muted">No reports.</p>}
          {reports.map((r) => (
            <div key={r.id} className="card flex flex-wrap items-start gap-3 p-4">
              <span className={`rounded px-2 py-0.5 text-xs font-bold ${r.status === "open" ? "bg-red-500/20 text-red-300" : "bg-white/5 text-muted"}`}>
                {r.status}
              </span>
              <div className="min-w-0 flex-1">
                {r.kind === "card" ? (
                  <>
                    <p className="text-sm">
                      <span className="mr-1.5 rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-fuchsia-200">Player report · card</span>
                      <b>{r.reporterName || "?"}</b> reported <b>{r.targetName || "—"}</b> over a {r.cardType || "card"} card
                      {r.roomCode ? ` in room ${r.roomCode}` : ""}
                    </p>
                    <p className="mt-1.5 rounded-lg bg-black/25 px-3 py-2 text-sm font-semibold leading-snug text-white">
                      “{r.cardText || "—"}”
                    </p>
                    <p className="mt-1.5 text-xs leading-5 text-muted">
                      Reason: <b className="text-zinc-200">{REPORT_REASON_LABELS[r.reason] || r.reason || "—"}</b>
                      {" · "}Source: {r.cardSource || "—"}
                      {r.cardDifficulty ? ` · Difficulty: ${r.cardDifficulty}` : ""}
                      {r.cardCategory ? ` · Category: ${r.cardCategory}` : ""}
                      {r.cardTwist ? " · ⚡ Twist" : ""}
                      <br />
                      Dealt by: <b className="text-zinc-200">{r.dealerName || "—"}</b>
                      {" · "}Answered by (target): <b className="text-zinc-200">{r.targetName || "—"}</b>
                      {" · "}Reported by: <b className="text-zinc-200">{r.reporterName || "—"}</b>
                      <br />
                      Room: {r.roomCode || "—"}
                      {r.roomMode ? ` · Mode: ${r.roomMode}` : ""}
                      {r.roomLanguage ? ` · Language: ${r.roomLanguage}` : ""}
                      {r.roomType ? ` · Type: ${r.roomType}` : ""}
                      {r.roomWinScore ? ` · First to ${r.roomWinScore} pts` : ""}
                      {r.roomMaxPlayers ? ` · Max ${r.roomMaxPlayers} players` : ""}
                      {r.createdAt ? ` · ${new Date(r.createdAt).toLocaleString()}` : ""}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm"><b>{r.reporterName || "?"}</b> reported <b>{r.targetName || "—"}</b>{r.roomCode ? ` in room ${r.roomCode}` : ""}</p>
                    <p className="mt-1 text-xs leading-5 text-muted">
                      Reason: <b className="text-zinc-200">{REPORT_REASON_LABELS[r.reason] || r.reason || "—"}</b>
                      {r.targetUserId ? ` · Player ID: ${r.targetUserId}` : ""}
                      {r.roomMode ? ` · Mode: ${r.roomMode}` : ""}
                      {r.roomLanguage ? ` · Language: ${r.roomLanguage}` : ""}
                      {r.roomType ? ` · Type: ${r.roomType}` : ""}
                      {r.createdAt ? ` · ${new Date(r.createdAt).toLocaleString()}` : ""}
                    </p>
                  </>
                )}
              </div>
              {r.status === "open" && (
                <div className="flex gap-1.5">
                  {["reviewed", "actioned", "dismissed"].map((s) => (
                    <button key={s} className="btn-ghost px-3 py-1 text-xs capitalize"
                      onClick={async () => {
                        try {
                          await api(`/api/admin/reports/${r.id}/resolve`, { method: "POST", body: { status: s } });
                          const d = await api("/api/admin/reports");
                          setReports(d.reports || []);
                          loadStats();
                        } catch (e) { toast(e.message, "error"); }
                      }}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === "users" && (
        <div className="space-y-2">
          {users.map((u) => (
            <div key={u.id} className="card flex flex-wrap items-center gap-3 p-3.5">
              <Avatar user={u} size={34} />
              <div>
                <p className="text-sm font-semibold">{u.username} {u.banned && <span className="text-red-400">(banned)</span>} {u.isGuest && <span className="text-muted">(guest)</span>}</p>
                <p className="text-xs text-muted">{u.email || "—"} · {u.stats?.gamesPlayed || 0} games · {u.stats?.totalScore || 0} pts</p>
              </div>
              <div className="ml-auto">
                {u.banned ? (
                  <button className="btn-secondary px-3 py-1.5 text-xs"
                    onClick={async () => {
                      try {
                        await api(`/api/admin/users/${u.id}/unban`, { method: "POST" });
                        const d = await api("/api/admin/users"); setUsers(d.users || []);
                      } catch (e) { toast(e.message, "error"); }
                    }}>
                    Unban
                  </button>
                ) : (
                  <button className="btn-accent px-3 py-1.5 text-xs"
                    onClick={async () => {
                      try {
                        await api(`/api/admin/users/${u.id}/ban`, { method: "POST" });
                        toast(`${u.username} banned.`, "success");
                        const d = await api("/api/admin/users"); setUsers(d.users || []);
                      } catch (e) { toast(e.message, "error"); }
                    }}>
                    Ban
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AdminPage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-5xl">
        <h1 className="mb-5 text-2xl font-extrabold">Admin Dashboard</h1>
        <AdminView />
      </div>
    </AuthGuard>
  );
}
