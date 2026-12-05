"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import Avatar from "./Avatar";
import { useStore } from "@/lib/store";

/**
 * Spin-the-bottle stage. The server picks the target; clients animate the
 * bottle rotating to the target's seat. Players sit evenly around a circle.
 */
export default function Bottle2D({ players, spinEvent, currentPlayerId }) {
  const quality = useStore((s) => s.quality);
  const [rotation, setRotation] = useState(0);
  const lastSpinRef = useRef(null);

  useEffect(() => {
    if (!spinEvent) return;
    // Key spins by the server's monotonic spinId so every spin animates
    // exactly once — even one that arrived before this component mounted
    // (the ref deliberately starts null; see BottleStage for the bug this
    // pattern avoids).
    const key = spinEvent.spinId != null ? spinEvent.spinId : spinEvent;
    if (key === lastSpinRef.current) return;
    lastSpinRef.current = key;
    const idx = players.findIndex((p) => p.userId === spinEvent.targetId);
    if (idx < 0) return;
    const per = 360 / players.length;
    const target = idx * per;
    setRotation((prev) => {
      const base = prev - (prev % 360);
      let next = base + 360 * 4 + target;
      if (next <= prev) next += 360;
      return next;
    });
  }, [spinEvent, players]);

  const n = Math.max(players.length, 1);
  const per = 360 / n;

  return (
    <div className="relative mx-auto h-[300px] w-[300px] sm:h-[340px] sm:w-[340px]">
      <div className="absolute inset-0 rounded-full border border-dashed border-primary/25 bg-white/[0.02]" />
      <div className="absolute inset-6 rounded-full border border-white/[0.05]" aria-hidden />
      {players.map((p, i) => {
        const angle = i * per;
        const isCurrent = p.userId === currentPlayerId;
        return (
          <div
            key={p.userId}
            className="absolute left-1/2 top-1/2"
            style={{ transform: `rotate(${angle}deg) translateY(-128px) rotate(${-angle}deg) translate(-50%, -50%)` }}
          >
            <div
              className={`flex -translate-x-1/2 flex-col items-center gap-1 transition-transform duration-300 ease-out ${
                isCurrent ? "scale-110" : ""
              }`}
              style={{ transform: "translateX(-50%)" }}
            >
              <div className={`rounded-full transition-shadow duration-300 ${isCurrent ? "ring-2 ring-secondary ring-offset-2 ring-offset-bg" : ""}`}>
                <Avatar user={p} size={44} />
              </div>
              <span className={`max-w-[76px] truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors duration-200 ${
                isCurrent ? "bg-secondary font-bold text-[#06202E]" : "bg-black/50 text-zinc-200"
              }`}>
                {p.username}
              </span>
            </div>
          </div>
        );
      })}
      {/* bottle */}
      <motion.div
        className="absolute left-1/2 top-1/2"
        style={{ x: "-50%", y: "-50%" }}
        animate={{ rotate: rotation }}
        transition={{ duration: quality === "off" ? 0.7 : 3, ease: [0.15, 0.9, 0.25, 1] }}
      >
        <svg width="54" height="150" viewBox="0 0 54 150" aria-label="Spinning bottle">
          <defs>
            <linearGradient id="bottleGlass" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#D98B0B" />
              <stop offset=".38" stopColor="#FFCB5C" />
              <stop offset=".62" stopColor="#F4B53F" />
              <stop offset="1" stopColor="#B5791A" />
            </linearGradient>
          </defs>
          <rect x="21" y="0" width="12" height="14" rx="2" fill="#8A5A10" />
          <path
            d="M21 14 h12 v16 c0 6 9 10 9 22 v82 a12 12 0 0 1 -12 12 h-6 a12 12 0 0 1 -12 -12 v-82 c0 -12 9 -16 9 -22 z"
            fill="url(#bottleGlass)"
            opacity="0.96"
          />
          <rect x="19" y="34" width="5" height="96" rx="2.5" fill="#FFF3D6" opacity="0.35" />
          <rect x="15" y="76" width="24" height="30" rx="4" fill="#241432" opacity="0.92" />
          <text x="27" y="97" textAnchor="middle" fontSize="15" fill="#F4EADB">★</text>
        </svg>
      </motion.div>
      <div className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/70 ring-4 ring-black/30" />
    </div>
  );
}
