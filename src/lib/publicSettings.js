"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

/**
 * Shared public-settings state (announcement / maintenance / gates).
 * One module-level cache + subscriber set so the banner, home page,
 * auth pages etc. all read the same copy. Refetched on mount, every
 * 30s, and when the tab becomes visible again — so flipping
 * maintenance off in the admin panel restores the UI without a reload.
 * Failures are silent and keep the last known copy: settings must
 * never break the app shell.
 */
let cache = null;
let inflight = null;
const listeners = new Set();

function publish(next) {
  cache = next;
  for (const fn of listeners) fn(next);
}

export function refreshPublicSettings() {
  if (inflight) return inflight;
  inflight = api("/api/settings/public", { timeoutMs: 8000 })
    .then((d) => { if (d && d.settings) publish(d.settings); })
    .catch(() => {})
    .finally(() => { inflight = null; });
  return inflight;
}

/** Event the MaintenancePopup listens for: blocked-action clicks
 *  (register, guest, create/join room, ...) dispatch this instead of
 *  navigating or silently doing nothing (user correction 2026-12-11
 *  22:31: home stays as before; clicking Register shows the popup). */
export const MAINT_POPUP_EVENT = "td:maintenance-popup";
export function showMaintenancePopup() {
  try { window.dispatchEvent(new Event(MAINT_POPUP_EVENT)); } catch { /* SSR */ }
}

export function usePublicSettings() {
  const [settings, setSettings] = useState(cache);
  useEffect(() => {
    listeners.add(setSettings);
    if (cache) setSettings(cache);
    refreshPublicSettings();
    const timer = setInterval(refreshPublicSettings, 30000);
    const onVisible = () => { if (document.visibilityState === "visible") refreshPublicSettings(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      listeners.delete(setSettings);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return settings;
}

/**
 * Maintenance state for the current viewer.
 * - on: maintenance mode is switched on in the admin panel.
 * - locked: on AND this viewer is not an admin — they may only log
 *   in/out; every action UI should disable itself (the server also
 *   enforces this, see server/src/middleware/maintenance.js).
 * - message: admin-set text (may be empty; callers fall back to i18n).
 */
export function useMaintenance() {
  const settings = usePublicSettings();
  const user = useStore((s) => s.user);
  const on = Boolean(settings && settings.maintenanceMode);
  const isAdmin = Boolean(user && user.isAdmin);
  return {
    settings,
    on,
    isAdmin,
    locked: on && !isAdmin,
    message: (settings && settings.maintenanceMessage) || "",
  };
}
