"use client";

import { useT } from "@/lib/i18n";

const MEDIUM_OPTIONS = ["text", "photo", "video", "voice", "any"];
// Truth answers are TEXT ONLY — its format picker offers nothing else.
const TRUTH_MEDIUM_OPTIONS = ["text"];

/**
 * Pill selector for an answer medium (text / photo / video / voice / any).
 * Pass options={TRUTH_MEDIUM_OPTIONS} for Truth contexts.
 */
function MediumSelector({ value, onChange, options = MEDIUM_OPTIONS }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      {options.map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={`rounded-full px-3.5 py-2 text-xs font-semibold transition-all duration-200 ease-out active:scale-95 ${
            value === m ? "bg-primary font-bold text-[#2A1500] shadow-pop" : "bg-white/5 text-muted hover:bg-white/10 hover:text-white"
          }`}
        >
          {t(`medium.${m}`)}
        </button>
      ))}
    </div>
  );
}

export default MediumSelector;
export { MEDIUM_OPTIONS, TRUTH_MEDIUM_OPTIONS };
