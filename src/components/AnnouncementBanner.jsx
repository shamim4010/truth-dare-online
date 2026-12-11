"use client";

import { useEffect, useState } from "react";
import { api, getToken } from "@/lib/api";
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
  const [settings, setSettings] = useState(null);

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

  useEffect(() => {
    let alive = true;
    api("/api/settings/public", { timeoutMs: 8000 })
      .then((d) => { if (alive) setSettings(d.settings || null); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!settings) return null;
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
