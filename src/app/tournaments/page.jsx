"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FiAward } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import AnimeBanner from "@/components/AnimeBanner";
import "../banner-trophy.css"; // --banner-trophy art: Midnight banner on this page only

/**
 * Tournaments — presented as Upcoming (Phase 2). The backend module and any
 * tournaments already created stay untouched; this page is read-only:
 * no create form and no register / leave / start actions until launch.
 */
function TournamentsView() {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const [items, setItems] = useState(null);

  const load = useCallback(async () => {
    try {
      const d = await api("/api/tournaments");
      setItems(d.tournaments || []);
    } catch (e) { toast(e.message, "error"); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <AnimeBanner variant="trophy" />
      <section className="card p-6 text-center sm:p-10">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-white/10 bg-white/[.04] text-primary">
          <FiAward size={26} />
        </div>
        <p className="mt-5">
          <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            {t("tour.badge")}
          </span>
        </p>
        <p className="mx-auto mt-4 max-w-md text-sm leading-6 text-muted">{t("tour.teaser")}</p>
        <p className="mt-3 text-xs text-muted">{t("tour.opensLater")}</p>
      </section>

      {items && items.length > 0 && (
        <>
          <h2 className="pt-2 font-bold">{t("tour.existing")}</h2>
          {items.map((tournament) => (
            <div key={tournament.id} className="card p-5">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <h3 className="font-bold">{tournament.name}</h3>
                  <p className="text-xs text-muted">
                    {t("tour.host", { name: tournament.hostName })} · {tournament.mode} ·{" "}
                    {t("tour.players", { n: tournament.players.length, max: tournament.maxPlayers })} ·{" "}
                    <span className="capitalize">{tournament.status}</span>
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {tournament.players.map(({ participant, user: u }) => (
                  <span key={participant.id} className="flex items-center gap-1.5 rounded-full bg-white/5 py-1 pl-1 pr-3 text-xs">
                    <Avatar user={u} size={22} /> #{participant.seed} {u.username}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
      <p className="text-center text-xs text-muted">
        Looking for a regular game? <Link href="/" className="text-primary hover:underline">Back to dashboard</Link>
      </p>
    </div>
  );
}

export default function TournamentsPage() {
  const t = useT();
  return (
    <AuthGuard>
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-1 text-2xl font-extrabold">{t("nav.tournaments")}</h1>
        <p className="mb-5 text-sm text-muted">{t("tour.subtitle")}</p>
        <TournamentsView />
      </div>
    </AuthGuard>
  );
}
