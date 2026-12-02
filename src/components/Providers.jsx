"use client";

import { useEffect } from "react";
import { useStore } from "@/lib/store";

export default function Providers({ children }) {
  const hydrate = useStore((s) => s.hydrate);
  const initLang = useStore((s) => s.initLang);
  useEffect(() => {
    initLang();
    hydrate();
  }, [hydrate, initLang]);
  return children;
}
