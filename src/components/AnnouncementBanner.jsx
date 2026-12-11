"use client";

import { useEffect } from "react";
import { getToken } from "@/lib/api";
import { useMaintenance, usePublicSettings } from "@/lib/publicSettings";
import { useT } from "@/lib/i18n";
import { getSocket } from "@/lib/socket";
import { useStore } from "@/lib/store";

/**
 * Admin announcement / maintenance banner (advanced settings).
 * Fetches the public settings subset once on load; renders nothing
 * unless the admin enabled an announcement or maintenance mode.
 * Maintenance wins when both are on. Failures are silent — a banner
 * must never break the app shell.
 */
export default function AnnouncementBanner() {
  const t = useT();
  const settings = usePublicSettings();
  const { locked } = useMaintenance();

  // Live admin broadcast (super admin): toast on every connected client.
  useEffect(() => {
    if (!getToken()) return undefined;
    const socket = getSocket();
    const onBroadcast = ({ message } = {}) => {
      if (message) useStore.getState().toast(`📣 ${message}`, "info");
    };
    socket.on("admin:broadcast", onBroadcast);
    return () => socket.off("admin:broadcast", onBroadcast);
  }, []);

  if (!settings) return null;
  // Locked viewers get the full-screen MaintenancePopup instead of
  // this strip (no double notices); admins keep the slim strip as
  // their always-visible indicator.
  if (settings.maintenanceMode && locked) return null;
  if (settings.maintenanceMode) {
    return (
      <div role="status" className="bg-amber-500/90 px-4 py-2 text-center text-sm font-semibold text-black">
        🛠 {settings.maintenanceMessage || t("banner.maintenance")}
      </div>
    );
  }
  if (settings.announcementEnabled && settings.announcementText) {
    return (
      <div role="status" className="bg-primary px-4 py-2 text-center text-sm font-semibold text-white">
        {settings.announcementText}
      </div>
    );
  }
  return null;
}
