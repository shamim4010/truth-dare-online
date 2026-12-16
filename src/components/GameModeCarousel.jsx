"use client";
import { useEffect, useRef, useState } from "react";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { MODES } from "@/lib/modes";
import { useT } from "@/lib/i18n";

/** Game Mode carousel: all modes as premium vibe-style cards,
    horizontal swipe + arrow buttons + dot indicator. */
export default function GameModeCarousel({ mode, onPick }) {
  const t = useT();
  const trackRef = useRef(null);
  const [page, setPage] = useState(0);
  const pages = Math.ceil(MODES.length / 4);

  const scrollToIdx = (idx, smooth = true) => {
    const el = trackRef.current; if (!el) return;
    const card = el.children[Math.min(idx, MODES.length - 1)];
    if (card) el.scrollTo({ left: card.offsetLeft - 4, behavior: smooth ? "smooth" : "auto" });
  };
  useEffect(() => { // bring selected mode into view on open / preset
    const i = MODES.findIndex((m) => m.value === mode);
    if (i > 1) requestAnimationFrame(() => scrollToIdx(i - 1, false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onScroll = () => {
    const el = trackRef.current; if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setPage(max > 0 ? Math.round((el.scrollLeft / max) * (pages - 1)) : 0);
  };
  const step = (dir) => {
    const el = trackRef.current; if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };
  return (
    <div className="gm-wrap col-span-full min-w-0 max-w-full overflow-hidden">
      <div className="flex items-center justify-between gap-2">
        <span className="label !mb-0">{t("dash.gameModeTitle")}</span>
        <span className="flex gap-2">
          <button type="button" className="gm-arrow" aria-label="Previous modes" onClick={() => step(-1)}><FiChevronLeft size={20} /></button>
          <button type="button" className="gm-arrow" aria-label="Next modes" onClick={() => step(1)}><FiChevronRight size={20} /></button>
        </span>
      </div>
      <div ref={trackRef} onScroll={onScroll} className="gm-track" role="group" aria-label={t("dash.gameModeTitle")}>
        {MODES.map((m) => {
          const Icon = m.icon; const active = mode === m.value;
          return (
            <button key={m.value} type="button" aria-pressed={active}
              onClick={() => onPick(m.value)}
              className={`mode-card gm-card ${active ? "is-active" : ""}`} data-accent={m.accent}>
              <span className="mode-ic gm-ic" aria-hidden><Icon size={30} /></span>
              <span className="mode-name">{t(m.labelKey)}{m.value === "adult" && <span className="badge-18 ml-1.5">18+</span>}</span>
            </button>
          );
        })}
      </div>
      <div className="gm-dots" aria-hidden>
        {Array.from({ length: pages }).map((_, i) => (
          <span key={i} className={`gm-dot ${i === page ? "is-on" : ""}`} />
        ))}
      </div>
    </div>
  );
}
