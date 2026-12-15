"use client";

import { useEffect } from "react";
import { motion } from "framer-motion";
import { useStore } from "@/lib/store";
import { playFx } from "@/lib/fx";
import { BottleMark } from "./Logo";

/**
 * A dealt Truth/Dare card. It flips face-up in 3D when dealt and tilts toward
 * the pointer on desktop. Reduced-motion users get a plain fade.
 */
export default function PlayingCard({ type, children }) {
  const sound = useStore((s) => s.sound);
  const haptics = useStore((s) => s.haptics);
  const quality = useStore((s) => s.quality);
  const flat = quality === "off";

  useEffect(() => { playFx("card", { sound, haptics }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onMove = (e) => {
    if (flat || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    e.currentTarget.style.transform = `rotateY(${x * 7}deg) rotateX(${-y * 5}deg)`;
  };
  const onLeave = (e) => { e.currentTarget.style.transform = ""; };

  return (
    <div style={{ perspective: 1100 }}>
      <motion.div
        initial={flat ? { opacity: 0 } : { rotateY: 180, y: 30, opacity: 0, scale: 0.9 }}
        animate={flat ? { opacity: 1 } : { rotateY: 0, y: 0, opacity: 1, scale: 1 }}
        transition={{ type: "spring", stiffness: 170, damping: 21 }}
        style={{ transformStyle: "preserve-3d" }}
      >
        <div
          onPointerMove={onMove}
          onPointerLeave={onLeave}
          className={`playing-card ${type === "truth" ? "is-truth" : "is-dare"}`}
          style={{ transition: "transform .18s ease-out" }}
        >
          <span className="playing-card-corner" aria-hidden>{type === "truth" ? "T" : "D"}</span>
          <div className="playing-card-crown" aria-hidden>
            <BottleMark size={40} />
          </div>
          {children}
        </div>
      </motion.div>
    </div>
  );
}
