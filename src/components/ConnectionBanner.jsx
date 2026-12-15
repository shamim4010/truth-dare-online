"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Slim banner while the device has no network: online rooms pause,
 *  but Offline Mode keeps working — link straight to it. */
export default function ConnectionBanner() {
  const [online, setOnline] = useState(true);
  const pathname = usePathname();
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
  const onOfflinePage = pathname?.startsWith("/offline");
  return (
    <div role="status" className="sticky top-0 z-[60] bg-accent px-4 py-2 text-center text-sm font-semibold text-white">
      {onOfflinePage ? (
        "Internet নেই — Offline Mode চলছে, খেলা চালিয়ে যাও।"
      ) : (
        <>
          Internet নেই। Online room চলবে না, কিন্তু{" "}
          <Link href="/offline" className="underline underline-offset-2">
            Offline Mode-এ খেলতে পারো
          </Link>
          ।
        </>
      )}
    </div>
  );
}
