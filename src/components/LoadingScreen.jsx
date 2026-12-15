"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useT } from "@/lib/i18n";
import Logo from "./Logo";

const TIP_KEYS = ["load.tip1", "load.tip2", "load.tip3", "load.tip4", "load.tip5", "load.tip6"];
const TIP_MS = 2800;

/** The amber-glass bottle mark from the game's spin stage. */
function BottleMark() {
  return (
    <svg width="44" height="122" viewBox="0 0 54 150" aria-hidden>
      <defs>
        <linearGradient id="loadBottleGlass" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#D98B0B" />
          <stop offset=".38" stopColor="#FFCB5C" />
          <stop offset=".62" stopColor="#F4B53F" />
          <stop offset="1" stopColor="#B5791A" />
        </linearGradient>
      </defs>
      <rect x="21" y="0" width="12" height="14" rx="2" fill="#8A5A10" />
      <path
        d="M21 14 h12 v16 c0 6 9 10 9 22 v82 a12 12 0 0 1 -12 12 h-6 a12 12 0 0 1 -12 -12 v-82 c0 -12 9 -16 9 -22 z"
        fill="url(#loadBottleGlass)"
        opacity="0.96"
      />
      <rect x="19" y="34" width="5" height="96" rx="2.5" fill="#FFF3D6" opacity="0.35" />
      <rect x="15" y="76" width="24" height="30" rx="4" fill="#241432" opacity="0.92" />
      <text x="27" y="97" textAnchor="middle" fontSize="15" fill="#F4EADB">★</text>
    </svg>
  );
}

/**
 * Branded loading experience (plum + amber, like the rest of the app).
 *
 * This replaces the old bare spinner shown while auth/room state resolves.
 * It is purely presentational: parents render it only while real work is
 * pending and it unmounts the moment the app is ready — the progress bar is
 * an ease-out "almost there" sweep, never a gate or an artificial delay.
 * While waiting it rotates short feature tips about the game.
 *
 * It renders as a full-viewport overlay (see .loading-screen in
 * globals.css): while it is up, no layout chrome shows through — no
 * navbar, no feature strip, no tab bar — just the bottle, the crown
 * logo, the progress bar and the rotating tip on the gradient.
 */
export default function LoadingScreen() {
  const t = useT();
  const [tip, setTip] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTip((i) => (i + 1) % TIP_KEYS.length), TIP_MS);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="loading-screen" role="status" aria-label="Loading">
      <motion.div
        animate={{ rotate: [-9, 9, -9] }}
        transition={{ repeat: Infinity, duration: 2.6, ease: "easeInOut" }}
        style={{ originY: 1 }}
      >
        <div className="loading-logo"><Logo size={240} /></div>
      </motion.div>
<div className="loading-wordmark">TRUTH <span>&amp;</span> DARE</div>
      <p className="mt-1.5 text-sm text-muted">{t("load.tagline")}</p>
      <div className="mt-6 h-1.5 w-52 max-w-[70vw] overflow-hidden rounded-full bg-white/10">
        <motion.div
          className="h-full rounded-full bg-gradient-to-r from-[#FFCB5C] to-[#F4B53F]"
          initial={{ width: "4%" }}
          animate={{ width: ["4%", "34%", "58%", "82%", "92%"] }}
          transition={{ duration: 7, times: [0, 0.3, 0.55, 0.8, 1], ease: "easeOut" }}
        />
      </div>
      <div className="mt-5 flex h-6 items-start justify-center">
        <AnimatePresence mode="wait">
          <motion.p
            key={tip}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35, ease: "easeOut" }}
            className="text-sm font-medium text-[#D8CFF2]"
          >
            {t(TIP_KEYS[tip])}
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
}
