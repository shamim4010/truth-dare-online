"use client";

import "../profile-cover.css"; // --profile-cover background: used only by this page's cover/about art
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  FiArrowLeft, FiCamera, FiChevronRight, FiClock, FiEdit2,
  FiMessageCircle, FiSettings, FiShare2, FiSkipForward, FiStar,
  FiTrash2, FiUsers, FiZap,
} from "react-icons/fi";
import { FaCrown, FaFire, FaGamepad, FaGem, FaRocket, FaTrophy } from "react-icons/fa";
import { MdVerified } from "react-icons/md";
import AuthGuard from "@/components/AuthGuard";
import Avatar, { displayNameOf } from "@/components/Avatar";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import MaintenanceNotice from "@/components/MaintenanceNotice";
import { useMaintenance } from "@/lib/publicSettings";

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const BIO_MAX = 160;

function ProfileView() {
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const t = useT();
  const fileRef = useRef(null);
  const editorRef = useRef(null);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [friendsCount, setFriendsCount] = useState(0);
  const [bio, setBio] = useState("");
  const [color, setColor] = useState("#8B5CF6");
  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [selAch, setSelAch] = useState(null);
  const { locked } = useMaintenance();

  const loadProfile = useCallback(() => {
    api("/api/users/me/profile")
      .then((d) => {
        setData(d);
        setLoadError("");
        setBio((d.profile && d.profile.bio) || d.user.bio || "");
        setColor(d.user.avatarColor || "#8B5CF6");
        setDisplayName(d.profile?.displayName || d.user.displayName || "");
        setAvatarUrl(d.user.avatarUrl || "");
      })
      // Keep the message for the error state below: with only a toast,
      // a failed load left this page on "Loading profile…" forever.
      .catch((e) => { setLoadError(e.message); toast(e.message, "error"); });
    api("/api/users/friends")
      .then((d) => setFriendsCount((d.friends || []).length))
      .catch(() => { /* achievements fall back to 0 friends */ });
  }, [toast]);

  useEffect(() => { loadProfile(); }, [loadProfile]);

  const openEditor = () => {
    if (locked) return;
    setEditOpen(true);
    requestAnimationFrame(() => {
      editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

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
      setEditOpen(true);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast(t("prof.errImageLoad"), "error");
    };
    img.src = url;
  };

  const shareProfile = async () => {
    const url = window.location.origin;
    const shareData = { title: "Truth & Dare", text: `${displayNameOf(user)} on Truth & Dare`, url };
    if (navigator.share) {
      try { await navigator.share(shareData); } catch { /* user dismissed */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(t("prof.linkCopied"), "success");
    } catch {
      toast(url, "success");
    }
  };

  if (!data && loadError) {
    return (
      <div className="rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm">
        <p className="text-rose-200">{loadError}</p>
        <button onClick={loadProfile} className="mt-3 text-xs font-bold text-primary hover:text-white">Try again</button>
      </div>
    );
  }
  if (!data) return <p className="text-muted">Loading profile…</p>;
  const stats = user.stats || {};
  const games = stats.gamesPlayed || 0;
  const truths = stats.truthsAnswered || 0;
  const dares = stats.daresCompleted || 0;
  const skips = stats.skipsUsed || 0;
  const shownBio = (data.profile?.bio || user.bio || "").trim();

  const statTiles = [
    { icon: FaGamepad, label: t("prof.statGames"), value: games, accent: "violet" },
    { icon: FiMessageCircle, label: t("prof.statTruths"), value: truths, accent: "pink" },
    { icon: FiZap, label: t("prof.statDares"), value: dares, accent: "violet" },
    { icon: FiSkipForward, label: t("prof.statSkips"), value: skips, accent: "pink" },
  ];

  // Achievements are computed from the real counters above — no stored or
  // invented progress. Locked badges stay dimmed; the count is the number
  // whose rule currently passes.
  const achievements = [
    { key: "firstGame", icon: FiStar, have: games, need: 1, unlocked: games >= 1 },
    { key: "truthSeeker", icon: FaGamepad, have: truths, need: 10, unlocked: truths >= 10 },
    { key: "dareDevil", icon: FaFire, have: dares, need: 10, unlocked: dares >= 10 },
    { key: "noFear", icon: FaCrown, have: games, need: 5, unlocked: games >= 5 && skips === 0 },
    { key: "socialStar", icon: FaGem, have: friendsCount, need: 5, unlocked: friendsCount >= 5 },
    { key: "veteran", icon: FaRocket, have: games, need: 25, unlocked: games >= 25 },
  ];
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const sel = selAch !== null ? achievements[selAch] : null;

  const save = async () => {
    setSaving(true);
    try {
      const res = await api("/api/users/me/profile", {
        method: "PATCH",
        body: {
          bio: bio.trim(),
          avatarColor: color,
          displayName: displayName.trim() || user.username,
          avatarUrl,
        },
      });
      useStore.setState({ user: res.user });
      if (res.profile) setData((d) => ({ ...d, profile: res.profile }));
      setDisplayName(res.user.displayName || "");
      toast(t("prof.updated"), "success");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const menuRows = [
    { href: "/history", icon: FiClock, accent: "violet", title: t("nav.history"), sub: t("prof.menuHistorySub") },
    { href: "/friends", icon: FiUsers, accent: "cyan", title: t("nav.friends"), sub: t("prof.menuFriendsSub") },
    { href: "/settings", icon: FiSettings, accent: "gold", title: t("nav.settings"), sub: t("prof.menuSettingsSub") },
  ];

  return (
    <div className="space-y-4">
      <MaintenanceNotice />
      {/* ── Cover banner with overlaid actions ─────────────────────── */}
      <div className="pf-cover">
        <div className="pf-cover-actions">
          <Link href="/" className="pf-cover-btn" aria-label={t("nav.dashboard")}>
            <FiArrowLeft size={19} />
          </Link>
          <span className="flex gap-2">
            <button type="button" onClick={shareProfile} className="pf-cover-btn" aria-label={t("prof.share")}>
              <FiShare2 size={18} />
            </button>
            <Link href="/settings" className="pf-cover-btn" aria-label={t("nav.settings")}>
              <FiSettings size={18} />
            </Link>
          </span>
        </div>
      </div>

      {/* ── Avatar overlapping the cover, name, handle, tagline ────── */}
      <div className="flex flex-col items-center px-2 text-center">
        <div className="pf-avatar-wrap">
          <span className="pf-avatar-crown" aria-hidden><FaCrown size={22} /></span>
          <span className="pf-avatar-ring">
            <Avatar user={{ ...user, avatarColor: color, avatarUrl }} size={100} />
          </span>
          <button
            type="button"
            disabled={locked}
            onClick={() => fileRef.current?.click()}
            className="pf-avatar-cam disabled:cursor-not-allowed disabled:opacity-50"
            aria-label={t("prof.photo")}
          >
            <FiCamera size={15} />
          </button>
        </div>
        <h1 className="mt-3 flex items-center gap-1.5 text-[26px] font-extrabold leading-tight text-white">
          {displayNameOf({ ...user, displayName })}
          {user.isAdmin && <MdVerified className="pf-verified" size={22} aria-label="Admin" />}
          {user.isGuest && <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-muted">GUEST</span>}
        </h1>
        <p className="mt-0.5 text-sm font-medium text-[#c9a7ff]">@{user.username}</p>
        <p className="pf-tagline">{t("prof.tagline")}</p>
      </div>

      {/* ── Stats row ──────────────────────────────────────────────── */}
      <div className="grid grid-cols-4 gap-2 sm:gap-2.5">
        {statTiles.map(({ icon: Icon, label, value, accent }) => (
          <div key={label} className="pf-stat" data-accent={accent}>
            <span className="pf-stat-ic" aria-hidden><Icon size={19} /></span>
            <span className="pf-stat-label">{label}</span>
            <span className="pf-stat-value tnum">{value}</span>
          </div>
        ))}
      </div>

      {/* ── About Me ───────────────────────────────────────────────── */}
      <div className="pf-about">
        <div className="flex items-start justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[17px] font-extrabold text-white">
            <FiUsers className="text-[#d8b4fe]" size={19} /> {t("prof.about")}
          </h2>
          <button type="button" disabled={locked} onClick={openEditor} className="pf-about-edit disabled:cursor-not-allowed disabled:opacity-50" aria-label={t("prof.editProfile")}>
            <FiEdit2 size={15} />
          </button>
        </div>
        {shownBio ? (
          <p className="mt-2 whitespace-pre-line text-[15px] leading-6 text-[#efe7ff]">{shownBio}</p>
        ) : (
          <>
            <p className="mt-2 text-[15px] font-semibold text-[#efe7ff]">{t("prof.noBio")}</p>
            <p className="text-sm text-[#cdbcf5]">{t("prof.noBioHint")}</p>
          </>
        )}
      </div>

      {/* ── Achievements ───────────────────────────────────────────── */}
      <div className="card pf-ach-card p-5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-extrabold text-white">
            <FaTrophy className="text-[#ffb52e]" size={18} /> {t("prof.achievements")}
          </h2>
          <span className="text-[13px] font-bold text-[#d8b4fe]">
            {t("prof.unlockedCount", { n: unlockedCount })}
          </span>
        </div>
        <div className="mt-4 grid grid-cols-6 gap-1.5 sm:gap-2.5">
          {achievements.map((a, i) => {
            const Icon = a.icon;
            return (
              <button
                key={a.key}
                type="button"
                onClick={() => setSelAch(selAch === i ? null : i)}
                className={`pf-hex${a.unlocked ? " is-on" : ""}${selAch === i ? " is-sel" : ""}`}
                aria-label={t(`ach.${a.key}`)}
                aria-pressed={selAch === i}
              >
                <Icon size={21} />
              </button>
            );
          })}
        </div>
        {sel && (
          <p className="pf-ach-detail">
            <span className="font-bold text-white">{t(`ach.${sel.key}`)}</span>
            {" · "}{t(`ach.${sel.key}Req`)}
            {" · "}<span className="tnum">{t("prof.achProgress", { have: Math.min(sel.have, sel.need), need: sel.need })}</span>
          </p>
        )}
      </div>

      {/* ── Menu rows ──────────────────────────────────────────────── */}
      <div className="space-y-2.5">
        {menuRows.map(({ href, icon: Icon, accent, title, sub }) => (
          <Link key={href} href={href} className="pf-menu-row">
            <span className="profile-menu-ic" data-accent={accent === "violet" ? "pink" : accent}>
              <Icon size={18} />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-bold text-white">{title}</span>
              <span className="block truncate text-[13px] text-muted">{sub}</span>
            </span>
            <FiChevronRight className="ml-auto shrink-0 text-[#b794f6]" size={19} />
          </Link>
        ))}
        <button type="button" disabled={locked} onClick={openEditor} className="pf-menu-row w-full text-left disabled:cursor-not-allowed disabled:opacity-50">
          <span className="profile-menu-ic" data-accent="violet">
            <FiEdit2 size={18} />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-bold text-white">{t("prof.editProfile")}</span>
            <span className="block truncate text-[13px] text-muted">{t("prof.editProfileSub")}</span>
          </span>
          <FiChevronRight className="ml-auto shrink-0 text-[#b794f6]" size={19} />
        </button>
      </div>

      {/* ── Join Tournaments banner ────────────────────────────────── */}
      <Link href="/tournaments" className="pf-tourney">
        <span className="pf-tourney-crown" aria-hidden><FaCrown size={30} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-extrabold leading-snug text-white">{t("prof.tourneyTitle")}</span>
          <span className="block truncate text-[13px] text-[#d9c8ff]">{t("prof.tourneySub")}</span>
        </span>
        <span className="pf-tourney-btn">{t("prof.explore")} →</span>
      </Link>

      {/* ── Editor (opened from the pencil / Edit Profile row) ─────── */}
      {editOpen && (
        <div ref={editorRef} className="card scroll-mt-24 p-6">
          <h2 className="font-bold text-white">{t("prof.editProfile")}</h2>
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
              </div>
              <p className="mt-1.5 text-xs leading-5 text-muted">{t("prof.photoHint")}</p>
            </div>
            <div>
              <label className="label" htmlFor="bio">{t("prof.bio")}</label>
              <textarea id="bio" className="input" rows={3} maxLength={BIO_MAX} value={bio} onChange={(e) => setBio(e.target.value)} placeholder={t("prof.bioPh")} />
              <p className="mt-1.5 text-right text-xs text-muted"><span className="tnum">{bio.length}</span>/{BIO_MAX}</p>
            </div>
            <div>
              <label className="label" htmlFor="color">{t("prof.avatarColor")}</label>
              <div className="flex items-center gap-3">
                <input id="color" type="color" value={color} onChange={(e) => setColor(e.target.value)}
                  className="h-11 w-16 cursor-pointer rounded-lg border border-white/10 bg-white/5" />
                <span className="text-sm text-muted">{color}</span>
              </div>
            </div>
          </div>
          <button onClick={save} disabled={saving || locked} className="btn-primary mt-4 disabled:cursor-not-allowed disabled:opacity-50">{saving ? t("prof.saving") : t("prof.saveChanges")}</button>
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPhotoFile} aria-label={t("prof.photo")} />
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
