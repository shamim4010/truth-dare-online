"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FiArrowLeft, FiAward, FiSettings, FiStar } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import Avatar, { displayNameOf } from "@/components/Avatar";
import PageBanner from "@/components/PageBanner";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";

/** Trophy in the reference style: a glowing cup over the champion card. */
export function TrophyIcon({ size = 44 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </svg>
  );
}

/** Crown for the "Your Rank" card, echoing the reference leaderboard. */
function CrownIcon({ size = 30 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.735H5.81a1 1 0 0 1-.957-.735L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" />
      <path d="M5 21h14" />
    </svg>
  );
}

function PlayerMeta({ row, t }) {
  return (
    <p className="text-xs text-muted">
      {t("lb.level")} {row.user.stats?.level || 1} · {row.user.stats?.gamesWon || 0} {t("lb.wins")} / {row.user.stats?.gamesPlayed || 0} {t("lb.games")}
    </p>
  );
}

function Board() {
  const me = useStore((s) => s.user);
  const t = useT();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("global");

  useEffect(() => {
    api("/api/users/leaderboard")
      .then((d) => setRows(d.leaderboard || []))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="text-red-400">{error}</p>;
  if (!rows) return <p className="text-muted">{t("lb.loading")}</p>;
  if (rows.length === 0) {
    return (
      <div className="card p-10 text-center text-muted">
        <FiAward className="mx-auto text-4xl text-primary" />
        <p className="mt-3">{t("lb.empty")}</p>
      </div>
    );
  }

  const filtered = tab === "online" ? rows.filter((r) => r.online || r.user.id === me.id) : rows;
  const top = filtered.slice(0, 3);
  const rest = filtered.slice(3);
  const [first, second, third] = top;
  const myRow = rows.find((r) => r.user.id === me.id);

  const podiumCard = (row, tone) => (
    <div key={row.user.id} className={`lb-podium lb-podium--${tone} ${row.user.id === me.id ? "is-me" : ""}`}>
      {tone === "first" && (
        <span className="lb-podium-crown" style={{ color: "#ffb52e" }} aria-hidden>
          <CrownIcon size={32} />
        </span>
      )}
      <span className="lb-medal">{row.rank}</span>
      <span className={`lb-avatar-ring lb-avatar-ring--${tone}`}>
        <Avatar user={row.user} size={tone === "first" ? 58 : 46} />
      </span>
      <p className="mt-2.5 max-w-full truncate font-bold text-white">
        {displayNameOf(row.user)}
        {row.user.id === me.id && <span className="text-muted"> {t("lb.you")}</span>}
        {row.online && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-emerald-400" />}
      </p>
      <PlayerMeta row={row} t={t} />
      <p className="lb-points tnum">
        <FiStar size={13} aria-hidden /> {(row.user.stats?.totalScore || 0).toLocaleString()} {t("lb.pts")}
      </p>
    </div>
  );

  return (
    <div>
      <div className="pill-group pill-group--seg mx-auto mb-5 max-w-xs" role="tablist" aria-label="Leaderboard filter">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "global"}
          onClick={() => setTab("global")}
          className={`pill-opt ${tab === "global" ? "is-active" : ""}`}
        >
          Global
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "online"}
          onClick={() => setTab("online")}
          className={`pill-opt ${tab === "online" ? "is-active" : ""}`}
        >
          Online
        </button>
      </div>

      {top.length >= 3 ? (
        <div className="lb-podium-row">
          {podiumCard(second, "second")}
          {podiumCard(first, "first")}
          {podiumCard(third, "third")}
        </div>
      ) : (
        <>
          {first && (
            <div className="lb-champion-wrap">
              {podiumCard(first, "first")}
              <p className="lb-champion-label">{t("lb.champion")}</p>
            </div>
          )}
          {(second || third) && (
            <div className="mb-4 grid grid-cols-2 gap-3">
              {second ? podiumCard(second, "second") : <span />}
              {third ? podiumCard(third, "third") : <span />}
            </div>
          )}
        </>
      )}

      {rest.length > 0 && (
        <div className="card overflow-hidden mb-4">
          {rest.map((row) => (
            <div
              key={row.user.id}
              className={`flex items-center gap-3 border-b border-white/5 px-4 py-3 last:border-0 ${
                row.user.id === me.id ? "bg-primary/10" : ""
              }`}
            >
              <span className="lb-rank-chip tnum">{row.rank}</span>
              <Avatar user={row.user} size={38} />
              <div className="min-w-0">
                <p className="truncate font-semibold text-white">
                  {displayNameOf(row.user)}
                  {row.user.id === me.id && <span className="text-muted"> {t("lb.you")}</span>}
                  {row.online && <span className="ml-2 inline-block h-2 w-2 rounded-full bg-emerald-400" />}
                </p>
                <PlayerMeta row={row} t={t} />
              </div>
              <span className="lb-points ml-auto shrink-0 tnum">
                <FiStar size={13} aria-hidden /> {(row.user.stats?.totalScore || 0).toLocaleString()} {t("lb.pts")}
              </span>
            </div>
          ))}
        </div>
      )}

      {myRow && (
        <div className="your-rank">
          <span className="crown-badge" aria-hidden>
            <CrownIcon size={26} />
          </span>
          <div className="min-w-0 text-left">
            <p className="text-xs font-bold uppercase tracking-[.14em] text-muted">{t("lb.yourRank")}</p>
            <p className="truncate text-lg font-extrabold text-white tnum">
              #{myRow.rank} · {(myRow.user.stats?.totalScore || 0).toLocaleString()} {t("lb.pts")}
            </p>
          </div>
          <p className="your-rank-cta">{t("lb.keepPlaying")}</p>
        </div>
      )}
    </div>
  );
}

export default function LeaderboardPage() {
  const t = useT();
  return (
    <AuthGuard>
      <div className="mx-auto max-w-3xl">
        <PageBanner art="leaderboard" />
        <div className="mb-4 flex items-center justify-between">
          <Link href="/" className="btn-ghost hit-44 rounded-full px-0" aria-label={t("nav.dashboard")}>
            <FiArrowLeft size={18} />
          </Link>
          <span className="text-xs font-bold uppercase tracking-[.16em] text-muted">{t("nav.leaderboard")}</span>
          <Link href="/settings" className="btn-ghost hit-44 rounded-full px-0" aria-label={t("nav.settings")}>
            <FiSettings size={17} />
          </Link>
        </div>
        <div className="mb-6 text-center">
          <div className="lb-trophy lb-trophy--head" aria-hidden>
            <TrophyIcon size={38} />
          </div>
          <h1 className="mt-3 text-2xl font-extrabold sm:text-3xl">{t("lb.title")}</h1>
          <p className="mt-1 text-sm text-muted">{t("lb.sub")}</p>
        </div>
        <Board />
      </div>
    </AuthGuard>
  );
}
