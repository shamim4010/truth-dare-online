"use client";

import { useEffect, useRef, useState } from "react";
import { animate } from "framer-motion";

/** Counts smoothly from the previous value to the new one. */
export default function AnimatedNumber({ value, duration = 0.7 }) {
  const [shown, setShown] = useState(value);
  const prev = useRef(value);

  useEffect(() => {
    const from = prev.current;
    prev.current = value;
    if (from === value) return undefined;
    const controls = animate(from, value, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setShown(Math.round(v)),
    });
    return () => controls.stop();
  }, [value, duration]);

  return <span className="tabular-nums">{shown}</span>;
}
