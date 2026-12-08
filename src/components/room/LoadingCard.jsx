"use client";

import { motion } from "framer-motion";
import { FiMessageCircle, FiZap } from "react-icons/fi";
import { useT } from "@/lib/i18n";

function LoadingCard({ type }) {
  const t = useT();
  return (
    <motion.div
      initial={{ rotateY: 90, opacity: 0 }}
      animate={{ rotateY: 0, opacity: 1 }}
      className="mx-auto w-full max-w-sm"
      style={{ perspective: 800 }}
    >
      <div className="challenge-card relative overflow-hidden p-7 text-center sm:p-9">
        <motion.div
          animate={{ rotateY: [0, 180, 360] }}
          transition={{ repeat: Infinity, duration: 2.2, ease: "easeInOut" }}
          className={`flex justify-center ${type === "truth" ? "text-secondary" : "text-accent"}`}
        >
          {type === "truth" ? <FiMessageCircle size={44} /> : <FiZap size={44} />}
        </motion.div>
        <p className="mt-4 font-semibold">
          {type === "truth" ? t("room.loadingTruth") : t("room.loadingDare")}
        </p>
        <p className="mt-1 text-sm text-muted">{t("room.preparingCard")}</p>
        <div className="mt-5 flex justify-center gap-1.5">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="h-2 w-2 rounded-full bg-white/70"
              animate={{ y: [0, -6, 0] }}
              transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }}
            />
          ))}
        </div>
      </div>
    </motion.div>
  );
}

export default LoadingCard;
