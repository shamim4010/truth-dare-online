"use client";

import { FiFeather, FiSmile, FiTarget, FiZap } from "react-icons/fi";
import { useT } from "@/lib/i18n";

/**
 * Visual "Modes" grid in the reference app's style: big tappable icon
 * cards in a 2-column grid. Each card is an INTENSITY PRESET wired to the
 * existing room settings only — it sets the room's `mode` + `difficulty`
 * pair, nothing else. No new gameplay categories are introduced; the
 * classic mode/difficulty selects stay available below the grid, and a
 * preset reads as active exactly when the current pair matches it.
 */
export const MODE_PRESETS = [
  { id: "soft", icon: FiFeather, accent: "teal", mode: "classic", difficulty: "easy" },
  { id: "fun", icon: FiSmile, accent: "yellow", mode: "funny", difficulty: "mixed" },
  { id: "hard", icon: FiZap, accent: "pink", mode: "challenge", difficulty: "medium" },
  { id: "extreme", icon: FiTarget, accent: "magenta", mode: "challenge", difficulty: "hard" },
];

export default function ModeGrid({ mode, difficulty, onPick }) {
  const t = useT();
  return (
    <div className="col-span-full">
      <span className="label">{t("dash.modesTitle")}</span>
      <div className="mode-grid" role="group" aria-label={t("dash.modesTitle")}>
        {MODE_PRESETS.map((p) => {
          const active = mode === p.mode && difficulty === p.difficulty;
          const Icon = p.icon;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={active}
              onClick={() => onPick(p)}
              className={`mode-card ${active ? "is-active" : ""}`}
              data-accent={p.accent}
            >
              <span className="mode-ic" aria-hidden>
                <Icon size={26} />
              </span>
              <span className="min-w-0">
                <span className="mode-name">{t(`preset.${p.id}`)}</span>
                <span className="mode-desc">{t(`preset.${p.id}Desc`)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
