"use client";

import { FiTool } from "react-icons/fi";
import { useT } from "@/lib/i18n";
import { useMaintenance } from "@/lib/publicSettings";

/**
 * Admin-only maintenance indicator. Locked viewers get NO inline
 * notice anywhere — home stays exactly as before, and the
 * MaintenancePopup appears when they click a blocked action such
 * as Register (user correction 2026-12-11 22:31). Admins are exempt
 * from the popup, so this compact note (plus the slim strip in
 * AnnouncementBanner) keeps them from forgetting it is on.
 */
export default function MaintenanceNotice() {
  const t = useT();
  const { on, locked, message } = useMaintenance();
  if (!on || locked) return null;

  return (
    <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-200">
      <FiTool aria-hidden className="shrink-0" />
      <span>{t("maint.adminNote")}{message ? ` — ${message}` : ""}</span>
    </div>
  );
}
