"use client";

import { useEffect, useState } from "react";
import { FiMinus, FiPlus } from "react-icons/fi";

/**
 * Numeric form field with - / + steppers that never fights the user's keystrokes.
 *
 * Controlled inputs that clamp on EVERY change event snap a cleared field
 * back to the minimum and overwrite multi-digit numbers mid-edit. This
 * field keeps a local string while the user is typing and only parses +
 * clamps to [min, max] when the value is committed (blur / Enter / stepper).
 */
export default function NumberField({ value, min, max, step = 1, onCommit }) {
  const [text, setText] = useState(String(value));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(String(value));
  }, [value, editing]);

  const commit = (raw) => {
    const n = parseInt(raw, 10);
    if (Number.isNaN(n)) {
      setText(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, n));
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  const nudge = (dir) => {
    const cur = parseInt(text, 10);
    const base = Number.isNaN(cur) ? value : cur;
    const next = Math.max(min, Math.min(max, base + dir * step));
    setText(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <div className="stepper-wrap">
      <button
        type="button"
        onClick={() => nudge(-1)}
        disabled={value <= min}
        className="stepper-btn"
        aria-label="Decrease"
      >
        <FiMinus size={15} />
      </button>
      <input
        className="stepper-input tnum"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={step}
        value={text}
        onFocus={() => setEditing(true)}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => { setEditing(false); commit(e.target.value); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      />
      <button
        type="button"
        onClick={() => nudge(1)}
        disabled={value >= max}
        className="stepper-btn"
        aria-label="Increase"
      >
        <FiPlus size={15} />
      </button>
    </div>
  );
}
