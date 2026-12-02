"use client";

import { useEffect } from "react";
import { useStore } from "@/lib/store";

export default function Providers({ children }) {
  const hydrate = useStore((s) => s.hydrate);
  useEffect(() => {
    hydrate();
  }, [hydrate]);
  return children;
}
