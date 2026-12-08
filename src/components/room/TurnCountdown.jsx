"use client";

import { useEffect, useState } from "react";
import { FiClock } from "react-icons/fi";

/**
 * Turn countdown chip. The 500ms tick lives HERE, in this tiny
 * component, instead of in RoomPage state: previously every tick
 * re-rendered the entire room page (bottle board, chat, voice panel)
 * twice a second for the whole duration of every timed turn.
 */
function TurnCountdown({ deadline }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  const secondsLeft = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <span className={`tnum rounded-md px-2 py-0.5 font-mono ${secondsLeft <= 10 ? "bg-red-500/25 text-red-200" : "bg-white/5"}`}>
      <FiClock size={12} className="inline align-[-2px]" /> {secondsLeft}s
    </span>
  );
}

export default TurnCountdown;
