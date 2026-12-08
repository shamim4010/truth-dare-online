"use client";

import { memo, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import Avatar, { displayNameOf } from "./Avatar";
import { useStore } from "@/lib/store";

/**
 * Seat block geometry (px). A seat is a vertical stack: a 44px avatar, a
 * 4px gap and a ~21px name chip (max 76px wide). The current player's
 * block scales to 1.1 and the dealer "?" badge overhangs the avatar by
 * ~6px, so these half-extents carry margin for both: a seat whose centre
 * sits `radius` from the stage centre reaches at most SEAT_HALF_W
 * sideways and SEAT_HALF_H vertically from that centre. The radius math
 * below keeps centre + half-extent inside the stage on BOTH axes for
 * every seat, so no avatar or chip can clip at any player count (2-12).
 */
const SEAT_HALF_W = 44;
const SEAT_HALF_H = 42;
const STAGE_PAD = 4;

/**
 * Spin-the-bottle stage. The server picks the target; clients animate the
 * bottle rotating to the target's seat. Players sit evenly around a circle.
 *
 * The stage is a fluid square (width 100%, aspect-ratio 1) that fills its
 * card; seat positions are computed from the stage's MEASURED size so the
 * ring scales with the stage instead of living in a fixed 300px box.
 */
function Bottle2D({ players, spinEvent, currentPlayerId, dealerId }) {
  const quality = useStore((s) => s.quality);
  const [rotation, setRotation] = useState(0);
  const [spinAnim, setSpinAnim] = useState(null);
  const [isSpinning, setIsSpinning] = useState(false);
  const rotationRef = useRef(0);
  const lastSpinRef = useRef(null);
  const stageRef = useRef(null);
  const [stageSize, setStageSize] = useState(340);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w > 0) setStageSize(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!spinEvent) return;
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
    const from = rotationRef.current;
    const base = from - (from % 360);
    // Randomised full turns (4-6): a fixed turn count lets watchers
    // count rotations and call the seat early.
    const turns = 4 + Math.floor(Math.random() * 3);
    let final = base + 360 * turns + target;
    if (final <= from) final += 360;
    rotationRef.current = final;
    setRotation(final);
    if (quality === "off") {
      setSpinAnim(null);
    } else {
      // Unreadable speed profile (user order 2026-12-08: the old single
      // ease-out decelerated monotonically, so the crawl telegraphed
      // the stopping seat). Now: fast launch -> slow crawl -> a feint
      // burst that speeds back up -> only the final settle decelerates,
      // landing exactly on the target. The segment fractions are
      // jittered per spin, and because the delta spans several full
      // turns the intermediate keyframes point at arbitrary seats.
      const delta = final - from;
      const j = (v, amt) => v + (Math.random() * 2 - 1) * amt;
      const f1 = j(0.44, 0.02);
      const f2 = f1 + j(0.22, 0.02);
      const f3 = f2 + j(0.22, 0.02);
      setSpinAnim({
        values: [from, from + f1 * delta, from + f2 * delta, from + f3 * delta, final],
        times: [0, j(0.3, 0.03), j(0.58, 0.03), j(0.78, 0.02), 1],
        eases: ["easeOut", "easeInOut", "easeInOut", "easeOut"],
        duration: 3,
      });
    }
    return () => clearTimeout(spinTimer);
  }, [spinEvent, players, quality]);

  const n = Math.max(players.length, 1);
  const per = 360 / n;

  // Seat radius: the largest ring radius whose seats ALL stay fully
  // inside the square stage. For each seat, its centre offset splits
  // into x = R·sin(angle), y = -R·cos(angle); the block stays inside
  // while |offset| + half-extent <= half-stage - pad on each axis.
  const halfStage = stageSize / 2;
  let radius = halfStage - STAGE_PAD - Math.min(SEAT_HALF_W, SEAT_HALF_H);
  for (let i = 0; i < n; i++) {
    const rad = ((i * per) * Math.PI) / 180;
    const s = Math.abs(Math.sin(rad));
    const c = Math.abs(Math.cos(rad));
    if (c > 0.001) radius = Math.min(radius, (halfStage - STAGE_PAD - SEAT_HALF_H) / c);
    if (s > 0.001) radius = Math.min(radius, (halfStage - STAGE_PAD - SEAT_HALF_W) / s);
  }
  radius = Math.max(radius, 0);
  // The bottle scales gently with the stage (its art is unchanged):
  // slightly smaller on phone-size stages so its cap clears the top
  // seat's avatar, growing to 1.3x on wide desktop stages.
  const bottleScale = Math.min(Math.max(stageSize / 340, 0.85), 1.3);

  return (
    <div ref={stageRef} data-bottle-stage className={`relative mx-auto aspect-square w-full ${isSpinning ? "is-spinning" : ""}`}>
      <div className="bottle-2d-disc absolute inset-0 rounded-full" />
      <div className="bottle-2d-ring-in absolute inset-6 rounded-full" aria-hidden />
      {players.map((p, i) => {
        const angle = i * per;
        const rad = (angle * Math.PI) / 180;
        const x = radius * Math.sin(rad);
        const y = -radius * Math.cos(rad);
        // REVEAL GATING: while the bottle is turning, NO seat wears the
        // answerer/dealer marks — the room state already carries the
        // target (the animation needs it), but painting the highlight
        // early telegraphed the winner before the spin ended. The marks
        // appear only once the spin has fully stopped.
        const isCurrent = p.userId === currentPlayerId && !isSpinning;
        // The seat the bottle's BACK selected: this player deals the card.
        const isDealer = Boolean(dealerId) && p.userId === dealerId && !isSpinning;
        // Top-half seats flip the stack: the name chip sits on the
        // OUTER side (away from the centre), so the side of the block
        // facing the bottle is just the avatar — the bottle's cap then
        // clears the seat instead of painting over its name chip.
        const flipChip = y < -1;
        return (
          <div
            key={p.userId}
            data-seat
            className="absolute"
            style={{ left: `calc(50% + ${x.toFixed(1)}px)`, top: `calc(50% + ${y.toFixed(1)}px)`, transform: "translate(-50%, -50%)" }}
          >
            <div
              className={`flex ${flipChip ? "flex-col-reverse" : "flex-col"} items-center gap-1 transition-transform duration-300 ease-out ${
                isCurrent ? "scale-110" : ""
              }`}
            >
              <div className={`relative rounded-full transition-shadow duration-300 ${isCurrent ? "ring-2 ring-[#ffd93b] ring-offset-2 ring-offset-bg shadow-[0_0_16px_rgba(255,217,59,0.55)]" : isDealer ? "ring-2 ring-cyan-300 shadow-[0_0_14px_rgba(34,211,238,0.6)]" : "ring-1 ring-purple-300/30"}`}>
                <Avatar user={p} size={44} />
                {isDealer && (
                  <span
                    title="Dealer — asks the question"
                    className="absolute -right-1.5 -top-1.5 z-10 grid h-5 w-5 place-items-center rounded-full bg-cyan-300 text-[11px] font-black leading-none text-[#06333d] shadow-[0_0_10px_rgba(34,211,238,0.85)]"
                  >
                    ?
                  </span>
                )}
              </div>
              <span className={`max-w-[76px] truncate rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors duration-200 ${
                isCurrent ? "bg-gradient-to-r from-[#ffe27a] to-[#ffb52e] text-[#2a1500] shadow-md" : isDealer ? "bg-cyan-400/25 text-cyan-100 border border-cyan-300/50" : "bg-[#1a0838]/85 text-zinc-200 border border-purple-400/25"
              }`}>
                {displayNameOf(p)}
              </span>
            </div>
          </div>
        );
      })}
      {/* Neon purple/blue glass bottle with gold crown emblem */}
      <motion.div
        className={`bottle-2d-wrap absolute left-1/2 top-1/2 ${isSpinning ? "is-spinning" : ""}`}
        style={{ x: "-50%", y: "-50%" }}
        animate={spinAnim ? { rotate: spinAnim.values } : { rotate: rotation }}
        transition={spinAnim
          ? { duration: spinAnim.duration, times: spinAnim.times, ease: spinAnim.eases }
          : { duration: quality === "off" ? 0.7 : 0.3, ease: "easeOut" }}
      >
        <svg width={Math.round(58 * bottleScale)} height={Math.round(156 * bottleScale)} viewBox="0 0 58 156" aria-label="Spinning bottle">
          <defs>
            <filter id="bottleNeonGlow" x="-90%" y="-30%" width="280%" height="170%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feColorMatrix in="blur" type="matrix" values="0.65 0 0 0 0.45  0 0.3 0 0 0.1  0 0 1 0 0.9  0 0 0 1 0" result="violetGlow" />
              <feMerge><feMergeNode in="violetGlow" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
            <linearGradient id="bottleNeonGlass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#38bdf8" />
              <stop offset=".35" stopColor="#7c3aed" />
              <stop offset=".75" stopColor="#4c1d95" />
              <stop offset="1" stopColor="#db2777" />
            </linearGradient>
            <linearGradient id="bottleCapGold" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff3b0" />
              <stop offset="0.5" stopColor="#ffb52e" />
              <stop offset="1" stopColor="#d97706" />
            </linearGradient>
          </defs>
          {/* energy wisps at neck */}
          <path d="M29 3 C20 -2 13 5 15 13" fill="none" stroke="#67e8f9" strokeWidth="2" strokeLinecap="round" opacity=".9" filter="url(#bottleNeonGlow)" />
          <path d="M29 3 C38 -2 45 5 43 13" fill="none" stroke="#f472b6" strokeWidth="2" strokeLinecap="round" opacity=".85" filter="url(#bottleNeonGlow)" />
          {/* cap */}
          <rect x="23" y="1" width="12" height="13" rx="3" fill="url(#bottleCapGold)" filter="url(#bottleNeonGlow)" />
          {/* body */}
          <path
            d="M23 14 h12 v16 c0 6 10 10 10 23 v85 a13 13 0 0 1 -13 13 h-6 a13 13 0 0 1 -13 -13 v-85 c0 -13 10 -17 10 -23 z"
            fill="url(#bottleNeonGlass)"
            stroke="rgba(216,180,254,0.75)"
            strokeWidth="1.5"
            opacity="0.96"
            filter="url(#bottleNeonGlow)"
          />
          {/* glass highlight */}
          <rect x="19" y="34" width="5" height="98" rx="2.5" fill="#e0f2fe" opacity="0.38" />
          {/* glowing crown emblem on bottle */}
          <path
            d="M20 96 L18 82 L24.5 88 L29 79 L33.5 88 L40 82 L38 96 Z"
            fill="url(#bottleCapGold)"
            stroke="#fff7d6"
            strokeWidth="0.7"
          />
          <rect x="20" y="97.5" width="18" height="3.2" rx="1.6" fill="url(#bottleCapGold)" />
        </svg>
      </motion.div>
      <div className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-purple-400/80 ring-4 ring-black/40 shadow-[0_0_12px_rgba(168,85,247,0.8)]" />
    </div>
  );
}

/**
 * The room page replaces its room state on every room:update (votes,
 * presence, ready toggles), which used to re-render the whole bottle
 * board each time. The board only reads a few fields per player, so
 * memoise on exactly those: a fresh players array whose rendered
 * fields are unchanged skips the render entirely.
 */
function bottlePropsEqual(prev, next) {
  if (prev.spinEvent !== next.spinEvent) return false;
  if (prev.currentPlayerId !== next.currentPlayerId) return false;
  if (prev.dealerId !== next.dealerId) return false;
  const a = prev.players || [];
  const b = next.players || [];
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = b[i];
    if (p.userId !== q.userId || p.username !== q.username
      || (p.displayName || "") !== (q.displayName || "")
      || p.avatarColor !== q.avatarColor || (p.avatarUrl || "") !== (q.avatarUrl || "")) {
      return false;
    }
  }
  return true;
}

export default memo(Bottle2D, bottlePropsEqual);
