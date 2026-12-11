"use client";

import { FiTool } from "react-icons/fi";
import { useT } from "@/lib/i18n";
import { useMaintenance } from "@/lib/publicSettings";

/**
 * BIG maintenance notice (user order 2026-12-11 21:59: home page must
 * show a large notice banner while maintenance is on; users can do
 * nothing except log in/out, and cannot register).
 *
 * Renders only while maintenance mode is on:
 * - locked viewers (non-admins, logged in or out): the big hero-area
 *   notice with the admin's message (or the i18n fallback) and the
 *   login-only explanation.
 * - admins: a compact indicator instead, since they are exempt and
 *   keep the normal UI — but they should never forget it is on.
 * The slim app-wide strip lives in AnnouncementBanner.
 */
export default function MaintenanceNotice() {
  const t = useT();
  const { on, locked, message } = useMaintenance();
  if (!on) return null;

  if (!locked) {
    return (
      <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-200">
        <FiTool aria-hidden className="shrink-0" />
        <span>{t("maint.adminNote")}{message ? ` — ${message}` : ""}</span>
      </div>
    );
  }

  return (
    <section
      role="alert"
      aria-label={t("maint.title")}
      className="mb-5 overflow-hidden rounded-3xl border border-amber-400/50 bg-gradient-to-br from-amber-500/25 via-amber-600/15 to-transparent px-5 py-7 text-center shadow-[0_0_40px_rgba(245,158,11,0.18)] sm:px-8 sm:py-9"
    >
      <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-amber-500/25 text-3xl text-amber-300 ring-1 ring-amber-400/50">
        <FiTool aria-hidden />
      </div>
      <h2 className="text-2xl font-extrabold text-amber-100 sm:text-3xl">{t("maint.title")}</h2>
      <p className="mx-auto mt-2 max-w-xl text-base leading-7 text-amber-50/90">
        {message || t("maint.body")}
      </p>
      <p className="mx-auto mt-3 max-w-xl text-sm font-semibold text-amber-200/90">
        {t("maint.loginOnly")}
      </p>
    </section>
  );
}
