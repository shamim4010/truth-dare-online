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
  }, [hydrate, initLang]);
  return children;
}
