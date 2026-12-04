"use client";

import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { playFx } from "@/lib/fx";
import AnimatedNumber from "./AnimatedNumber";

/**
 * Round-end points breakdown. Rows reveal one by one, then the total counts
 * up. Everything comes from the server's `lastAward`; the client computes
 * nothing.
 */
export default function AwardPanel({ award }) {
  const t = useT();
  const sound = useStore((s) => s.sound);
  const haptics = useStore((s) => s.haptics);
  const playedFor = useRef(null);
  const turn = award ? award.turnNumber : null;

  useEffect(() => {
    if (!award || playedFor.current === turn) return;
    playedFor.current = turn;
    if (award.outcome === "completed") {
      playFx("points", { sound, haptics });
      if ((award.streak || 0) >= 2) setTimeout(() => playFx("streak", { sound, haptics }), 500);
    } else if (award.points < 0) {
      playFx("penalty", { sound, haptics });
    }
  }, [award, turn]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!award) return null;

  if (award.outcome === "timeout") {
    return (
      <div className="award-panel mt-4 text-center">
        <p className="text-sm text-muted">{award.username}</p>
        <p className="mt-1 font-semibold">{t("pts.timeout")}</p>
      </div>
    );
  }

  const rows = award.breakdown || [];
  const positive = award.points >= 0;
  return (
    <motion.div
      className="award-panel mt-4"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="flex items-baseline justify-between">
        <p className="eyebrow">{t("pts.title")}</p>
        <p className="text-sm text-muted">{award.username}</p>
      </div>
      <ul className="mt-3 space-y-1.5">
        {rows.map((r, i) => (
          <motion.li
            key={`${r.key}-${i}`}
            className="flex items-center justify-between text-sm"
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.12 + i * 0.14, duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="text-paper/85">
              {t(`pts.${r.key}`)}
              {r.key === "streak" && award.streak ? <span className="text-muted"> · {t("pts.streakN", { n: award.streak })}</span> : null}
            </span>
            <span className={r.points >= 0 ? "font-semibold text-primary" : "font-semibold text-accent"}>
              {r.points > 0 ? "+" : ""}{r.points}
            </span>
          </motion.li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
        <span className="font-semibold">{t("pts.total")}</span>
        <motion.span
          className={`text-2xl font-extrabold ${positive ? "text-gradient" : "text-accent"}`}
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.2 + rows.length * 0.14, type: "spring", stiffness: 260, damping: 18 }}
        >
          {award.points > 0 ? "+" : ""}<AnimatedNumber value={award.points} />
        </motion.span>
      </div>
    </motion.div>
  );
}
