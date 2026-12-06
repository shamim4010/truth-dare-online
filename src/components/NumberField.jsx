"use client";

import { useEffect, useState } from "react";

/**
 * Numeric form field that never fights the user's keystrokes.
 *
 * Controlled inputs that clamp on EVERY change event snap a cleared field
 * back to the minimum and overwrite multi-digit numbers mid-edit. This
 * field keeps a local string while the user is typing and only parses +
 * clamps to [min, max] when the value is committed (blur / Enter / form
 * submit reads the last committed number, and clicking a submit button
 * blurs first).
 */
export default function NumberField({ value, min, max, step, onCommit }) {
  const [text, setText] = useState(String(value));
  const [editing, setEditing] = useState(false);
  // Keep the visible text in sync with the committed value whenever the
  // user is not actively editing (e.g. defaults restored, stepper commit).
  useEffect(() => {
    if (!editing) setText(String(value));
  }, [value, editing]);
  const commit = (raw) => {
    const n = parseInt(raw, 10);
    if (Number.isNaN(n)) {
      setText(String(value)); // empty / invalid input reverts to the last good value
      return;
    }
    const clamped = Math.max(min, Math.min(max, n));
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };
  return (
    <input
      className="input"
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
  );
}
