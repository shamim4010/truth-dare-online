"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  FiArrowLeft, FiAward, FiCamera, FiChevronRight, FiClock, FiDisc,
  FiMessageCircle, FiPlay, FiSettings, FiSkipForward, FiStar, FiTrash2,
  FiTrendingUp, FiUsers, FiZap,
} from "react-icons/fi";
import { FaCrown } from "react-icons/fa";
import AuthGuard from "@/components/AuthGuard";
import Avatar, { displayNameOf } from "@/components/Avatar";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { POINTS_ENABLED } from "@/lib/features";

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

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
  const t = useT();
  const fileRef = useRef(null);
  const [data, setData] = useState(null);
  const [bio, setBio] = useState("");
  const [color, setColor] = useState("#8B5CF6");
  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api("/api/users/me/profile")
      .then((d) => {
        setData(d);
        setBio(d.user.bio || "");
        setColor(d.user.avatarColor || "#8B5CF6");
        setDisplayName(d.profile?.displayName || d.user.displayName || "");
        setAvatarUrl(d.user.avatarUrl || "");
      })
      .catch((e) => toast(e.message, "error"));
  }, [toast]);

  const onPhotoFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast(t("prof.errImageType"), "error");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      toast(t("prof.errImageSize"), "error");
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, 256 / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      setAvatarUrl(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast(t("prof.errImageLoad"), "error");
    };
    img.src = url;
  };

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
        body: {
          bio,
          avatarColor: color,
          displayName: displayName.trim() || user.username,
          avatarUrl,
        },
      });
      useStore.setState({ user: res.user });
      if (res.profile) setData((d) => ({ ...d, profile: res.profile }));
      setDisplayName(res.user.displayName || "");
      toast("Profile updated.", "success");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Link href="/" className="btn-ghost hit-44 rounded-full px-0" aria-label={t("nav.dashboard")}>
          <FiArrowLeft size={18} />
        </Link>
        <h1 className="text-lg font-extrabold tracking-tight text-white">My Profile</h1>
        <Link href="/settings" className="btn-ghost hit-44 rounded-full px-0" aria-label={t("nav.settings")}>
          <FiSettings size={18} />
        </Link>
      </div>

      <div className="card profile-hero flex flex-col items-center p-6 text-center">
        <div className="relative">
          <span className="profile-avatar-ring p-1">
            <Avatar user={{ ...user, avatarColor: color, avatarUrl }} size={88} />
          </span>
          <span className="profile-crown-chip" aria-hidden>
            <FaCrown size={13} />
          </span>
        </div>
        <h2 className="mt-3 flex items-center gap-2 text-2xl font-extrabold text-white">
          {displayNameOf({ ...user, displayName })} (You)
          {user.isGuest && <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-muted">GUEST</span>}
        </h2>
        <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
          <span className="status-dot inline-block h-2 w-2" /> Online
        </p>
        <p className="mt-1 text-xs text-muted">@{user.username} · {user.email || "Guest account"} · Joined {new Date(user.createdAt).toLocaleDateString()}</p>

        {/* XP / level bar — points-derived, hidden while points are off.
            The stored XP and level are untouched. */}
        {POINTS_ENABLED && (
          <div className="mt-4 w-full max-w-sm">
            <div className="flex justify-between text-xs font-bold">
              <span className="text-white">Lv.{level}</span>
              <span className="text-[#ff8ac2] tnum">{xpIntoLevel}%</span>
            </div>
            <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-black/40 border border-purple-400/20">
              <div className="xp-fill h-full rounded-full transition-all duration-500" style={{ width: `${xpIntoLevel}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-muted">{xpIntoLevel}/100 XP to level {level + 1}</p>
          </div>
        )}

        <div className={`mt-5 grid w-full max-w-md gap-2.5 ${POINTS_ENABLED ? "grid-cols-3" : "grid-cols-1"}`}>
          {POINTS_ENABLED && (
            <div className="home-stat home-stat--sm" data-accent="gold">
              <span className="hs-ic" aria-hidden><FiAward size={15} /></span>
              <span className="hs-value tnum">{stats.gamesWon || 0}</span>
              <span className="hs-label">Wins</span>
            </div>
          )}
          <div className="home-stat home-stat--sm" data-accent="cyan">
            <span className="hs-ic" aria-hidden><FiPlay size={15} /></span>
            <span className="hs-value tnum">{stats.gamesPlayed || 0}</span>
            <span className="hs-label">Games</span>
          </div>
          {POINTS_ENABLED && (
            <div className="home-stat home-stat--sm" data-accent="violet">
              <span className="hs-ic" aria-hidden><FiStar size={15} /></span>
              <span className="hs-value tnum">{xp}</span>
              <span className="hs-label">XP</span>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Wins / Total Points / Coins rows are points-derived and hidden
            while the points system is off; the rest stay. */}
        {STAT_ROWS.filter(([key]) => POINTS_ENABLED || !["gamesWon", "totalScore", "coins"].includes(key)).map(([key, label, Icon]) => (
          <div key={key} className="card p-4">
            <p className="text-primary"><Icon size={20} /></p>
            <p className="tnum mt-2 text-xl font-bold text-white">{stats[key] || 0}</p>
            <p className="text-xs text-muted">{label}</p>
          </div>
        ))}
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-white">Achievements</h2>
          <span className="text-xs font-semibold text-[#ff7ac0]">{(data.achievements || []).length} unlocked</span>
        </div>
        {(!data.achievements || data.achievements.length === 0) && (
          <p className="mt-2 text-sm text-muted">No achievements yet — play a game to unlock your first badge!</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2.5">
          {(data.achievements || []).map((a) => (
            <span key={a.id} className="achievement-chip" title={a.def?.description || ""}>
              <span className="achievement-ic">{a.def?.icon || <FiAward size={15} />}</span>
              <span className="font-semibold text-white">{a.def?.name || a.achievementKey}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="card divide-y divide-purple-400/15 overflow-hidden">
        <Link href="/history" className="profile-menu-row">
          <span className="profile-menu-ic" data-accent="pink"><FiClock size={17} /></span>
          <span className="font-semibold text-white">{t("nav.history")}</span>
          <FiChevronRight className="ml-auto text-muted" size={18} />
        </Link>
        <Link href="/friends" className="profile-menu-row">
          <span className="profile-menu-ic" data-accent="cyan"><FiUsers size={17} /></span>
          <span className="font-semibold text-white">{t("nav.friends")}</span>
          <FiChevronRight className="ml-auto text-muted" size={18} />
        </Link>
        <Link href="/settings" className="profile-menu-row">
          <span className="profile-menu-ic" data-accent="gold"><FiSettings size={17} /></span>
          <span className="font-semibold text-white">{t("nav.settings")}</span>
          <FiChevronRight className="ml-auto text-muted" size={18} />
        </Link>
      </div>

      <div className="card p-6">
        <h2 className="font-bold text-white">Edit profile</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="displayName">{t("prof.displayName")}</label>
            <input id="displayName" className="input" maxLength={40} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={t("prof.displayNamePh")} />
            <p className="mt-1.5 text-xs leading-5 text-muted">{t("prof.displayNameHint")}</p>
          </div>
          <div>
            <span className="label">{t("prof.photo")}</span>
            <div className="flex items-center gap-3">
              <Avatar user={{ ...user, avatarColor: color, avatarUrl, displayName }} size={52} />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => fileRef.current?.click()} className="btn-ghost px-3.5 py-2 text-sm">
                  <FiCamera /> {avatarUrl ? t("prof.changePhoto") : t("prof.uploadPhoto")}
                </button>
                {avatarUrl && (
                  <button type="button" onClick={() => setAvatarUrl("")} className="btn-ghost px-3.5 py-2 text-sm">
                    <FiTrash2 /> {t("prof.removePhoto")}
                  </button>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPhotoFile} aria-label={t("prof.photo")} />
            </div>
            <p className="mt-1.5 text-xs leading-5 text-muted">{t("prof.photoHint")}</p>
          </div>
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
