"use client";

import { useEffect, useState } from "react";
import {
  FiAward, FiDisc, FiMessageCircle, FiPlay, FiSkipForward, FiStar, FiTrendingUp, FiZap,
} from "react-icons/fi";
import { FaCrown } from "react-icons/fa";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

const STAT_ROWS = [
  ["gamesPlayed", "Games Played", FiPlay],
  ["gamesWon", "Games Won", FiAward],
  ["truthsAnswered", "Truths Answered", FiMessageCircle],
  ["daresCompleted", "Dares Completed", FiZap],
  ["skipsUsed", "Skips Used", FiSkipForward],
  ["totalScore", "Total Points", FiStar],
  ["bestStreak", "Best Win Streak", FiTrendingUp],
  ["coins", "Coins", FiDisc],
];

function ProfileView() {
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const [data, setData] = useState(null);
  const [bio, setBio] = useState("");
  const [color, setColor] = useState("#8B5CF6");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api("/api/users/me/profile")
      .then((d) => {
        setData(d);
        setBio(d.user.bio || "");
        setColor(d.user.avatarColor || "#8B5CF6");
      })
      .catch((e) => toast(e.message, "error"));
  }, [toast]);

  if (!data) return <p className="text-muted">Loading profile…</p>;
  const stats = user.stats || {};
  const xp = stats.xp || 0;
  const level = stats.level || 1;
  const xpIntoLevel = xp % 100;

  const save = async () => {
    setSaving(true);
    try {
      const res = await api("/api/users/me/profile", {
        method: "PATCH",
        body: { bio, avatarColor: color },
      });
      useStore.setState({ user: res.user });
      toast("Profile updated.", "success");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card profile-hero flex flex-wrap items-center gap-4 p-6">
        <Avatar user={{ ...user, avatarColor: color }} size={76} />
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold">
            {user.username}
            <FaCrown size={19} className="shrink-0 text-amber-300" aria-hidden />
            {user.isGuest && <span className="rounded bg-white/10 px-2 py-0.5 text-xs text-muted">GUEST</span>}
          </h1>
          <p className="text-sm text-muted">{user.email || "Guest account"} · Joined {new Date(user.createdAt).toLocaleDateString()}</p>
          <div className="mt-2 w-56">
            <div className="flex justify-between text-xs text-muted">
              <span>Level {level}</span>
              <span>{xpIntoLevel}/100 XP to level {level + 1}</span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-white/10">
              <div className="xp-fill h-full rounded-full" style={{ width: `${xpIntoLevel}%` }} />
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STAT_ROWS.map(([key, label, Icon]) => (
          <div key={key} className="card p-4">
            <p className="text-primary"><Icon size={20} /></p>
            <p className="tnum mt-2 text-xl font-bold">{stats[key] || 0}</p>
            <p className="text-xs text-muted">{label}</p>
          </div>
        ))}
      </div>

      <div className="card p-6">
        <h2 className="font-bold">Achievements</h2>
        {(!data.achievements || data.achievements.length === 0) && (
          <p className="mt-2 text-sm text-muted">No achievements yet — play a game to unlock your first badge!</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {(data.achievements || []).map((a) => (
            <span key={a.id} className="flex items-center gap-2 rounded-full bg-white/5 px-3 py-1.5 text-sm" title={a.def?.description || ""}>
              <span className="text-primary">{a.def?.icon || <FiAward size={14} />}</span> {a.def?.name || a.achievementKey}
            </span>
          ))}
        </div>
      </div>

      <div className="card p-6">
        <h2 className="font-bold">Edit profile</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="bio">Bio</label>
            <textarea id="bio" className="input" rows={3} maxLength={200} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Tell everyone a little about you…" />
          </div>
          <div>
            <label className="label" htmlFor="color">Avatar color</label>
            <div className="flex items-center gap-3">
              <input id="color" type="color" value={color} onChange={(e) => setColor(e.target.value)}
                className="h-11 w-16 cursor-pointer rounded-lg border border-white/10 bg-white/5" />
              <span className="text-sm text-muted">{color}</span>
            </div>
          </div>
        </div>
        <button onClick={save} disabled={saving} className="btn-primary mt-4">{saving ? "Saving…" : "Save Changes"}</button>
      </div>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-4xl">
        <ProfileView />
      </div>
    </AuthGuard>
  );
}
