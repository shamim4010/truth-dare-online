"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import Avatar, { displayNameOf } from "./Avatar";
import { useStore } from "@/lib/store";

/**
 * Spin-the-bottle stage. The server picks the target; clients animate the
 * bottle rotating to the target's seat. Players sit evenly around a circle.
 */
export default function Bottle2D({ players, spinEvent, currentPlayerId }) {
  const quality = useStore((s) => s.quality);
  const [rotation, setRotation] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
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
    setIsSpinning(true);
    const spinTimer = setTimeout(() => setIsSpinning(false), quality === "off" ? 850 : 3150);
    const idx = players.findIndex((p) => p.userId === spinEvent.targetId);
    if (idx < 0) {
      clearTimeout(spinTimer);
      setIsSpinning(false);
      return;
    }
    const per = 360 / players.length;
    const target = idx * per;
    setRotation((prev) => {
      const base = prev - (prev % 360);
      let next = base + 360 * 4 + target;
      if (next <= prev) next += 360;
      return next;
    });
    return () => clearTimeout(spinTimer);
  }, [spinEvent, players, quality]);

  const n = Math.max(players.length, 1);
  const per = 360 / n;

  return (
    <div className={`relative mx-auto h-[300px] w-[300px] sm:h-[340px] sm:w-[340px] ${isSpinning ? "is-spinning" : ""}`}>
      <div className="bottle-2d-disc absolute inset-0 rounded-full" />
      <div className="bottle-2d-ring-in absolute inset-6 rounded-full" aria-hidden />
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
                {displayNameOf(p)}
              </span>
            </div>
          </div>
        );
      })}
      {/* bottle */}
      <motion.div
        className={`bottle-2d-wrap absolute left-1/2 top-1/2 ${isSpinning ? "is-spinning" : ""}`}
        style={{ x: "-50%", y: "-50%" }}
        animate={{ rotate: rotation }}
        transition={{ duration: quality === "off" ? 0.7 : 3, ease: [0.15, 0.9, 0.25, 1] }}
      >
        <svg width="54" height="150" viewBox="0 0 54 150" aria-label="Spinning bottle">
          <defs>
            <filter id="bottleNeonGlow" x="-90%" y="-30%" width="280%" height="170%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feColorMatrix in="blur" type="matrix" values="0.7 0 0 0 0.35  0 0.35 0 0 0.05  0 0 1 0 0.8  0 0 0 1 0" result="violetGlow" />
              <feMerge><feMergeNode in="violetGlow" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
            <linearGradient id="bottleGlass" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#D98B0B" />
              <stop offset=".38" stopColor="#FFCB5C" />
              <stop offset=".62" stopColor="#F4B53F" />
              <stop offset="1" stopColor="#B5791A" />
            </linearGradient>
          </defs>
          <path d="M27 2 C18 -3 12 4 14 12" fill="none" stroke="#d8b4fe" strokeWidth="2" strokeLinecap="round" opacity=".9" filter="url(#bottleNeonGlow)" />
          <path d="M27 2 C36 -3 42 4 40 12" fill="none" stroke="#a855f7" strokeWidth="2" strokeLinecap="round" opacity=".8" filter="url(#bottleNeonGlow)" />
          <rect x="21" y="0" width="12" height="14" rx="2" fill="#8b5cf6" filter="url(#bottleNeonGlow)" />
          <path
            d="M21 14 h12 v16 c0 6 9 10 9 22 v82 a12 12 0 0 1 -12 12 h-6 a12 12 0 0 1 -12 -12 v-82 c0 -12 9 -16 9 -22 z"
            fill="url(#bottleGlass)"
            opacity="0.96"
            filter="url(#bottleNeonGlow)"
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
