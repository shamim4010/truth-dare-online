"use client";

import { useEffect } from "react";
import { useStore } from "@/lib/store";
import { API_URL } from "@/lib/api";

export default function Providers({ children }) {
  const hydrate = useStore((s) => s.hydrate);
  const initLang = useStore((s) => s.initLang);
  useEffect(() => {
    initLang();
    // Warm-up ping: start waking the API (free-tier cold starts can take
    // a while) in parallel with auth hydration and page data fetches,
    // instead of letting the first real request pay the full cold start.
    fetch(`${API_URL}/api/health`).catch(() => {});
    hydrate();

    // Service worker (2026-12-15): caches the app shell + /offline so
    // the app opens and Offline Mode plays with no internet after one
    // online load. Production only — a dev SW would serve stale code.
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then(async (registration) => {
          registration.update().catch(() => {});
          const ready = await navigator.serviceWorker.ready;
          // Hand the worker every same-origin resource this page loaded
          // (JS/CSS chunks, fonts) so first-visit caching is complete.
          const urls = performance
            .getEntriesByType("resource")
            .map((e) => e.name)
            .filter((u) => u.startsWith(window.location.origin));
          (ready.active || registration.active)?.postMessage({
            type: "TD_CACHE_URLS",
            urls: [...new Set([window.location.href, ...urls])],
          });
        })
        .catch(() => { /* offline support is progressive enhancement */ });
    }
  }, [hydrate, initLang]);
  return children;
}
