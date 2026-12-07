"use client";

import { FiShuffle } from "react-icons/fi";
import { useT } from "@/lib/i18n";
import { POINTS_ENABLED } from "@/lib/features";

const LEVEL_DOTS = { easy: 1, medium: 2, hard: 3 };

/** Small pills under a card: difficulty dots, twist badge and category. */
export default function CardMeta({ card, className = "" }) {
  const t = useT();
  if (!card) return null;
  const dots = LEVEL_DOTS[card.difficulty] || 0;
  return (
    <div className={`flex flex-wrap items-center justify-center gap-2 ${className}`}>
      {dots > 0 && (
        <span className="meta-pill" title={t(`card.diff.${card.difficulty}`)}>
          <span className="flex gap-0.5" aria-hidden>
            {[1, 2, 3].map((i) => (
              <span key={i} className={`h-1.5 w-1.5 rounded-full ${i <= dots ? "bg-current" : "bg-current opacity-20"}`} />
            ))}
          </span>
          {t(`card.diff.${card.difficulty}`)}
        </span>
      )}
      {card.twist && <span className="meta-pill meta-pill-twist"><FiShuffle size={11} /> {POINTS_ENABLED ? t("card.twist", { n: card.twistBonus || 2 }) : t("card.twistPlain")}</span>}
    </div>
  );
}
