"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useStore } from "@/lib/store";

export default function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="app-toasts pointer-events-none fixed bottom-4 right-4 z-[100] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, x: 40, scale: 0.97 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, transition: { duration: 0.18, ease: "easeOut" } }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className={`pointer-events-auto rounded-xl px-4 py-3 text-sm shadow-card border ${
              t.kind === "error"
                ? "bg-red-950/90 border-red-500/40 text-red-100"
                : t.kind === "success"
                  ? "bg-emerald-950/90 border-emerald-500/40 text-emerald-100"
                  : "bg-surface2/95 border-white/10 text-white"
            }`}
          >
            {t.message}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
