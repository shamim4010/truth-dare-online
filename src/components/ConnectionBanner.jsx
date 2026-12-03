"use client";

import { useEffect, useState } from "react";

/** Slim banner shown while the device has no network connection. */
export default function ConnectionBanner() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  if (online) return null;
  return (
    <div role="status" className="sticky top-0 z-[60] bg-accent px-4 py-2 text-center text-sm font-semibold text-white">
      You are offline. Game actions resume when your connection returns.
    </div>
  );
}
